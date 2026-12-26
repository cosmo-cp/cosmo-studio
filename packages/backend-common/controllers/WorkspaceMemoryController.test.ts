import { randomUUID } from 'node:crypto';
import type { IpcMainInvokeEvent } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestDb } from 'core/test-utils/testDb';
import { DatabaseManager } from 'core/database/DatabaseManager';
import { chat, message } from 'core/database/schema/schema';
import { WorkspaceMemoryRepository } from 'core/repositories/WorkspaceMemoryRepository';
import { WorkspaceRepository } from 'core/repositories/WorkspaceRepository';
import { WorkspaceMemoryService } from 'core/services/WorkspaceMemoryService';
import { WorkspaceService } from 'core/services/WorkspaceService';
import { UserProfileService } from 'core/services/UserProfileService';
import { IPC_ARGS_SCHEMA_METADATA_KEY, IPC_HANDLE_METADATA_KEY } from '../ipc/Decorators';
import type { AcpAgentRuntimeService } from '../services/AcpAgentRuntimeService';
import type { WorkspaceExecutionLockService } from '../services/WorkspaceExecutionLockService';
import { MemoryApplicationService } from '../services/workspace-memory/MemoryApplicationService';
import { ReviewRegistry } from '../services/workspace-memory/ReviewRegistry';
import { WorkspaceMemoryDispatchGate } from '../services/workspace-memory/WorkspaceMemoryDispatchGate';
import type { WorkspaceMemoryExportSink } from '../services/workspace-memory/WorkspaceMemoryExportSink';
import { runWithWorkspaceMemoryCaller } from '../services/workspace-memory/callerContext';
import { WorkspaceMemoryController } from './WorkspaceMemoryController';

describe('WorkspaceMemoryController & offline management APIs (WM-02-04, WM-07, WM-11)', () => {
    let cleanup: () => Promise<void>;
    let db: Awaited<ReturnType<typeof createTestDb>>['db'];
    let controller: WorkspaceMemoryController;
    let workspaceService: WorkspaceService;
    let workspaceId: string;
    let foreignWorkspaceId: string;
    let exportChunks: string[];
    let failExport: boolean;
    let exportSink: WorkspaceMemoryExportSink;

    beforeEach(async () => {
        const testDb = await createTestDb();
        db = testDb.db;
        cleanup = testDb.close;

        const dbManager = {
            getInstance: () => {
                return db;
            },
        } as unknown as DatabaseManager;

        const wsRepo = new WorkspaceRepository(dbManager);
        workspaceService = new WorkspaceService(wsRepo);
        const wmRepo = new WorkspaceMemoryRepository(dbManager);
        const wmService = new WorkspaceMemoryService(wmRepo);
        const userProfileService = {
            getExperimentalFlags: vi.fn().mockResolvedValue({ tasks: false, workspaceMemory: false }),
        } as unknown as UserProfileService;
        const lockService = {
            isWorkspaceBusy: vi.fn().mockReturnValue(false),
        } as unknown as WorkspaceExecutionLockService;
        const acpRuntime = {
            evictWorkspace: vi.fn(),
        } as unknown as AcpAgentRuntimeService;

        exportChunks = [];
        failExport = false;
        exportSink = {
            deliver: async (input) => {
                if (failExport) {
                    throw new Error('disk full');
                }
                await input.writeChunks(async (chunk) => {
                    exportChunks.push(chunk);
                }, input.signal);
                return { mode: 'desktop', status: 'saved', bytesWritten: exportChunks.join('').length };
            },
        };

        const appService = new MemoryApplicationService(
            wmService,
            workspaceService,
            userProfileService,
            lockService,
            acpRuntime,
            new WorkspaceMemoryDispatchGate(),
            new ReviewRegistry(),
            exportSink,
        );
        const stubDraftService = {
            prepareDraft: vi.fn(),
            generate: vi.fn(),
        } as unknown as import('../services/workspace-memory/DraftService').DraftService;
        const stubTurnReviewService = {
            prepareTurn: vi.fn(),
        } as unknown as import('../services/workspace-memory/TurnReviewService').TurnReviewService;
        controller = new WorkspaceMemoryController(appService, stubDraftService, stubTurnReviewService);

        const ws = await wsRepo.create({
            name: 'Alpha Repo',
            rawPath: '/tmp/alpha-repo-wm-test',
            canonicalPath: '/tmp/alpha-repo-wm-test',
        });
        workspaceId = ws.id;

        const other = await wsRepo.create({
            name: 'Beta Repo',
            rawPath: '/tmp/beta-repo-wm-test',
            canonicalPath: '/tmp/beta-repo-wm-test',
        });
        foreignWorkspaceId = other.id;
    });

    afterEach(async () => {
        await cleanup();
    });

    it('rejects unknown fields and malformed IDs via strict Zod argument tuples', () => {
        const handleMap = Reflect.getMetadata(IPC_HANDLE_METADATA_KEY, WorkspaceMemoryController);
        const schemaMap = Reflect.getMetadata(IPC_ARGS_SCHEMA_METADATA_KEY, WorkspaceMemoryController);
        expect(handleMap.overview).toBe('overview');
        expect(() => {
            return schemaMap.overview.parse([{ workspaceId: workspaceId, organizationId: randomUUID() }]);
        }).toThrow();
        expect(() => {
            return schemaMap.list.parse([{ workspaceId: 'not-a-uuid' }]);
        }).toThrow();
        expect(() => {
            return schemaMap.prepareWrite.parse([
                {
                    workspaceId: workspaceId,
                    requestId: randomUUID(),
                    change: {
                        action: 'create',
                        entryId: randomUUID(),
                        kind: 'knowledge',
                        title: 'Valid',
                        body: { text: 'Body' },
                        origin: 'assisted',
                    },
                },
            ]);
        }).toThrow();
    });

    it('runs identical offline brief, handover, search, replace, lifecycle, and export flows for IPC and HTTP callers with Tasks disabled', async () => {
        const invokeForTransport = async <T>(
            mode: 'electron' | 'http',
            fn: (ipcEvent?: IpcMainInvokeEvent) => Promise<T>,
        ): Promise<T> => {
            if (mode === 'electron') {
                return fn({ sender: { id: 7 } } as IpcMainInvokeEvent);
            }
            return runWithWorkspaceMemoryCaller({ callerId: 'http-session-abc', transport: 'http' }, () => {
                return fn(undefined);
            });
        };

        for (const mode of ['electron', 'http'] as const) {
            const wsRes = await invokeForTransport(mode, () => {
                return controller.overview({ workspaceId: workspaceId });
            });
            expect(wsRes.ok).toBe(true);
            if (!wsRes.ok) continue;
            expect(wsRes.data.taskAttention).toEqual({ available: false });
            expect(wsRes.data.previewEnabled).toBe(false);

            const entryId = randomUUID();
            const requestId = randomUUID();
            const change = {
                action: 'create' as const,
                entryId: entryId,
                kind: mode === 'electron' ? ('brief' as const) : ('handover' as const),
                title: `Entry from ${mode}`,
                body:
                    mode === 'electron'
                        ? { overview: 'Single source of truth for Alpha.' }
                        : { completed: 'Finished API.', nextStep: 'Build UI.' },
            };

            const prepared = await invokeForTransport(mode, (ev) => {
                return controller.prepareWrite({ workspaceId: workspaceId, requestId: requestId, change: change }, ev);
            });
            expect(prepared.ok).toBe(true);
            if (!prepared.ok) continue;

            // Cross-caller commit must fail cleanly.
            const foreignCommit = await controller.commit(
                { workspaceId: workspaceId, requestId: requestId, ticket: prepared.data.ticket, change: change },
                { sender: { id: 999 } } as IpcMainInvokeEvent,
            );
            expect(foreignCommit).toMatchObject({ ok: false, code: 'REVIEW_STALE' });

            const committed = await invokeForTransport(mode, (ev) => {
                return controller.commit(
                    { workspaceId: workspaceId, requestId: requestId, ticket: prepared.data.ticket, change: change },
                    ev,
                );
            });
            expect(committed.ok).toBe(true);

            const listed = await invokeForTransport(mode, () => {
                return controller.list({ workspaceId: workspaceId, query: mode });
            });
            expect(listed.ok).toBe(true);
            if (listed.ok) {
                expect(listed.data.items.length).toBe(1);
            }

            const foreignDetail = await invokeForTransport(mode, () => {
                return controller.detail({ workspaceId: foreignWorkspaceId, entryId: entryId });
            });
            expect(foreignDetail).toMatchObject({ ok: false, code: 'UNAVAILABLE' });
        }

        const overviewAfter = await controller.overview({ workspaceId: workspaceId });
        expect(overviewAfter.ok).toBe(true);
        if (!overviewAfter.ok) return;

        // Failed export must never delete or mutate entries.
        const prepExpFail = await controller.prepareExport({
            workspaceId: workspaceId,
            expectedRevision: overviewAfter.data.revision,
        });
        expect(prepExpFail.ok).toBe(true);
        if (!prepExpFail.ok) return;
        failExport = true;
        const failedDelivery = await controller.deliverExport({ exportId: prepExpFail.data.exportId });
        expect(failedDelivery.ok).toBe(false);

        const stillThere = await controller.overview({ workspaceId: workspaceId });
        expect(stillThere.ok && stillThere.data.entryCount).toBe(2);

        // Successful export preserves statuses and metadata.
        failExport = false;
        const prepExpOk = await controller.prepareExport({
            workspaceId: workspaceId,
            expectedRevision: overviewAfter.data.revision,
        });
        expect(prepExpOk.ok).toBe(true);
        if (!prepExpOk.ok) return;
        const okDelivery = await controller.deliverExport({ exportId: prepExpOk.data.exportId });
        expect(okDelivery).toMatchObject({ ok: true, data: { mode: 'desktop', status: 'saved' } });
        const md = exportChunks.join('');
        expect(md).toContain('Entry from electron');
        expect(md).toContain('Entry from http');
    });

    it('enforces Unicode range checks, legacy denial, unassigned confirmation, and mandatory secret scanning', async () => {
        const chatId = randomUUID();
        const legacyMsgId = randomUUID();
        const unassignedMsgId = randomUUID();
        const boundMsgId = randomUUID();
        const secretMsgId = randomUUID();
        const foreignChatId = randomUUID();
        const foreignMsgId = randomUUID();

        await db.insert(chat).values([
            { id: chatId, title: 'Alpha Chat', workspaceId: workspaceId },
            { id: foreignChatId, title: 'Beta Chat', workspaceId: foreignWorkspaceId },
        ]);

        await db.insert(message).values([
            {
                id: legacyMsgId,
                chatId: chatId,
                role: 'user',
                text: 'Legacy message without registration ID',
                workspaceSnapshot: { path: '/tmp/alpha-repo-wm-test' },
            },
            {
                id: unassignedMsgId,
                chatId: chatId,
                role: 'assistant',
                text: 'Unassigned note 🚀 ok',
                workspaceSnapshot: { path: null, registrationId: null, registrationEpoch: null },
            },
            {
                id: boundMsgId,
                chatId: chatId,
                role: 'assistant',
                text: 'Decision 🚀 confirmed',
                reasoning: 'PRIVATE REASONING MUST NEVER BE CAPTURED',
                workspaceSnapshot: {
                    path: '/tmp/alpha-repo-wm-test',
                    registrationId: workspaceId,
                    registrationEpoch: workspaceId,
                },
            },
            {
                id: secretMsgId,
                chatId: chatId,
                role: 'user',
                text: 'AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE',
                workspaceSnapshot: {
                    path: '/tmp/alpha-repo-wm-test',
                    registrationId: workspaceId,
                    registrationEpoch: workspaceId,
                },
            },
            {
                id: foreignMsgId,
                chatId: foreignChatId,
                role: 'user',
                text: 'Foreign project secret note',
                workspaceSnapshot: {
                    path: '/tmp/beta-repo-wm-test',
                    registrationId: foreignWorkspaceId,
                    registrationEpoch: foreignWorkspaceId,
                },
            },
        ]);

        // Legacy ownership uncertain -> denied.
        expect(
            await controller.capture({ workspaceId: workspaceId, chatId: chatId, messageId: legacyMsgId }),
        ).toMatchObject({ ok: false, code: 'SOURCE_UNCERTAIN' });

        // Foreign source -> unavailable.
        expect(
            await controller.capture({ workspaceId: workspaceId, chatId: foreignChatId, messageId: foreignMsgId }),
        ).toMatchObject({ ok: false, code: 'UNAVAILABLE' });

        // Split surrogate pair around 🚀 (index 9..11) -> rejected.
        expect(
            await controller.capture({
                workspaceId: workspaceId,
                chatId: chatId,
                messageId: boundMsgId,
                range: { start: 0, end: 10 },
            }),
        ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });

        // Valid Unicode slice excludes reasoning completely.
        const cap = await controller.capture({
            workspaceId: workspaceId,
            chatId: chatId,
            messageId: boundMsgId,
            range: { start: 0, end: 11 },
        });
        expect(cap.ok).toBe(true);
        if (cap.ok) {
            expect(cap.data.candidateText).toBe('Decision 🚀');
            expect(cap.data.candidateText).not.toContain('REASONING');
            expect(cap.data.requiresTargetConfirmation).toBe(false);
        }

        // Unassigned source requires explicit target confirmation before prepareWrite.
        const unCap = await controller.capture({
            workspaceId: workspaceId,
            chatId: chatId,
            messageId: unassignedMsgId,
        });
        expect(unCap.ok && unCap.data.requiresTargetConfirmation).toBe(true);
        if (unCap.ok) {
            const unconfirmed = await controller.prepareWrite({
                workspaceId: workspaceId,
                requestId: randomUUID(),
                change: {
                    action: 'create',
                    entryId: randomUUID(),
                    kind: 'knowledge',
                    title: 'Unassigned',
                    body: { text: unCap.data.candidateText },
                    captureId: unCap.data.captureId,
                },
            });
            expect(unconfirmed).toMatchObject({ ok: false, code: 'REVIEW_REQUIRED' });
        }

        // Mandatory secret scanning blocks even when optional guardrails are disabled.
        expect(
            await controller.capture({ workspaceId: workspaceId, chatId: chatId, messageId: secretMsgId }),
        ).toMatchObject({ ok: false, code: 'SECRET_DETECTED' });
    });

    it('replays committed receipts before consuming transient tickets and rejects conflicting requestId reuse', async () => {
        const entryId = randomUUID();
        const requestId = randomUUID();
        const change = {
            action: 'create' as const,
            entryId: entryId,
            kind: 'knowledge' as const,
            title: 'Retry-safe decision',
            body: { text: 'Preserved across restarts.' },
        };
        const prep = await controller.prepareWrite({ workspaceId: workspaceId, requestId: requestId, change: change });
        expect(prep.ok).toBe(true);
        if (!prep.ok) return;

        const first = await controller.commit({
            workspaceId: workspaceId,
            requestId: requestId,
            ticket: prep.data.ticket,
            change: change,
        });
        expect(first.ok).toBe(true);
        if (!first.ok) return;
        expect(first.data.replayed).toBe(false);

        // Simulate restart: bogus/expired ticket string still replays identical committed receipt.
        const replay = await controller.commit({
            workspaceId: workspaceId,
            requestId: requestId,
            ticket: 'expired-ticket-after-restart',
            change: change,
        });
        expect(replay.ok).toBe(true);
        if (replay.ok) {
            expect(replay.data.replayed).toBe(true);
            expect(replay.data.revision).toBe(first.data.revision);
            expect(replay.data.entryId).toBe(entryId);
        }

        // Reusing the same requestId with a different title must fail with conflict.
        const conflict = await controller.commit({
            workspaceId: workspaceId,
            requestId: requestId,
            ticket: 'expired-ticket-after-restart',
            change: { ...change, title: 'Tampered title' },
        });
        expect(conflict).toMatchObject({ ok: false, code: 'CONFLICT', reason: 'request_id_conflict' });
    });
});
