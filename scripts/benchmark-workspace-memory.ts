import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import type { DatabaseManager } from '../packages/core/database/DatabaseManager';
import { workspace, workspaceMemoryEntry, workspaceMemoryState } from '../packages/core/database/schema/schema';
import { WorkspaceMemoryRepository } from '../packages/core/repositories/WorkspaceMemoryRepository';
import { WorkspaceMemoryService } from '../packages/core/services/WorkspaceMemoryService';
import { createTestDb } from '../packages/core/test-utils/testDb';

interface LatencyStats {
    p50Ms: number;
    p95Ms: number;
    maxMs: number;
}

interface BenchmarkRow {
    entries: number;
    concurrency: number;
    search: LatencyStats;
    overview: LatencyStats;
    rssDeltaMb: number;
    heapDeltaMb: number;
    cpuMs: number;
}

function percentile(sorted: number[], p: number): number {
    if (sorted.length === 0) return 0;
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
    return Number(sorted[index].toFixed(2));
}

function summarize(samples: number[]): LatencyStats {
    const sorted = [...samples].sort((a, b) => {
        return a - b;
    });
    return {
        p50Ms: percentile(sorted, 50),
        p95Ms: percentile(sorted, 95),
        maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
    };
}

async function seedEntries(
    db: Awaited<ReturnType<typeof createTestDb>>['db'],
    workspaceId: string,
    epoch: string,
    targetCount: number,
    existingCount: number,
): Promise<number> {
    if (targetCount <= existingCount) return existingCount;
    const batchSize = 250;
    const now = new Date();
    let seq = existingCount;
    while (seq < targetCount) {
        const size = Math.min(batchSize, targetCount - seq);
        const rows = [];
        for (let i = 0; i < size; i += 1) {
            seq += 1;
            const kind: 'brief' | 'handover' | 'decision' | 'knowledge' =
                seq === 1 ? 'brief' : seq % 20 === 0 ? 'handover' : seq % 3 === 0 ? 'decision' : 'knowledge';
            const body =
                kind === 'brief'
                    ? { overview: 'Benchmark workspace overview with architecture notes and constraints.' }
                    : kind === 'handover'
                      ? { completed: `Completed milestone ${seq}`, nextStep: `Verify step ${seq + 1}` }
                      : kind === 'decision'
                        ? { statement: `Decision ${seq}: keep deterministic token-bucketed selection.` }
                        : { text: `Knowledge note ${seq}: benchmark literal marker needle_${seq % 50} for search.` };
            rows.push({
                id: randomUUID(),
                workspaceId: workspaceId,
                kind: kind,
                status: 'active' as const,
                title: `Entry ${seq} ${kind} benchmark needle_${seq % 50}`,
                body: body,
                searchText: `entry ${seq} ${kind} benchmark needle_${seq % 50} deterministic selection`,
                origin: 'manual' as const,
                version: 1,
                sequence: seq,
                createdAt: now,
                updatedAt: now,
            });
        }
        await db.insert(workspaceMemoryEntry).values(rows);
    }
    return seq;
}

async function runScenario(
    service: WorkspaceMemoryService,
    workspaceId: string,
    entries: number,
    concurrency: number,
    iterations: number,
): Promise<BenchmarkRow> {
    const startMem = process.memoryUsage();
    const startCpu = process.cpuUsage();
    const searchSamples: number[] = [];
    const overviewSamples: number[] = [];

    for (let i = 0; i < iterations; i += 1) {
        const searchStart = performance.now();
        await Promise.all(
            Array.from({ length: concurrency }, (_, worker) => {
                return service.list({
                    workspaceId: workspaceId,
                    status: 'active',
                    query: `needle_${(i + worker) % 50}`,
                    limit: 25,
                });
            }),
        );
        searchSamples.push(performance.now() - searchStart);

        const overviewStart = performance.now();
        await Promise.all(
            Array.from({ length: concurrency }, () => {
                return service.getOverview(workspaceId);
            }),
        );
        overviewSamples.push(performance.now() - overviewStart);
    }

    const cpuDiff = process.cpuUsage(startCpu);
    const endMem = process.memoryUsage();

    return {
        entries: entries,
        concurrency: concurrency,
        search: summarize(searchSamples),
        overview: summarize(overviewSamples),
        rssDeltaMb: Number(((endMem.rss - startMem.rss) / (1024 * 1024)).toFixed(2)),
        heapDeltaMb: Number(((endMem.heapUsed - startMem.heapUsed) / (1024 * 1024)).toFixed(2)),
        cpuMs: Number(((cpuDiff.user + cpuDiff.system) / 1000).toFixed(2)),
    };
}

async function main(): Promise<void> {
    const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cosmo-wm-bench-'));
    const testDb = await createTestDb();
    try {
        const databaseManager = {
            getInstance: () => {
                return testDb.db;
            },
        } as unknown as DatabaseManager;
        const repo = new WorkspaceMemoryRepository(databaseManager);
        const service = new WorkspaceMemoryService(repo);

        const workspaceId = randomUUID();
        const epoch = randomUUID();
        await testDb.db.insert(workspace).values({
            id: workspaceId,
            name: 'Benchmark Workspace',
            canonicalPath: tempDir,
            rawPath: tempDir,
        });
        await testDb.db.insert(workspaceMemoryState).values({
            workspaceId: workspaceId,
            epoch: epoch,
            revision: 1,
            nextSequence: 1,
        });

        const scales = [0, 1000, 10000];
        const concurrencies = [1, 4];
        const results: BenchmarkRow[] = [];
        let seeded = 0;

        for (const scale of scales) {
            seeded = await seedEntries(testDb.db, workspaceId, epoch, scale, seeded);
            for (const concurrency of concurrencies) {
                const row = await runScenario(service, workspaceId, scale, concurrency, 20);
                results.push(row);
            }
        }

        console.log(
            JSON.stringify(
                {
                    platform: process.platform,
                    arch: process.arch,
                    node: process.version,
                    measuredAt: new Date().toISOString(),
                    thresholdsAt1000: { searchP95Ms: 300, overviewP95Ms: 500 },
                    results: results,
                },
                null,
                2,
            ),
        );
    } finally {
        await testDb.close();
        await fs.promises.rm(tempDir, { recursive: true, force: true });
    }
}

void main();
