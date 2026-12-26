import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, describe, expect, it } from 'vitest';
import { CORE_MIGRATIONS_TABLE, runMigrations } from '../database/migrator';
import {
    chat,
    message,
    persona,
    task,
    workspace,
    workspaceMemoryEntry,
    workspaceMemoryState,
} from '../database/schema/schema';
import { createTestDb } from '../test-utils/testDb';
import { WORKSPACE_MEMORY_PREVIEW_ENABLED } from '../types/workspace-memory';

const MIGRATIONS_DIR = path.resolve(__dirname, '../migrations');

interface MigrationJournal {
    entries: Array<{ idx: number; version: string; when: number; tag: string; breakpoints: boolean }>;
}

/**
 * Copies migrations through a target index so tests can populate legacy databases before upgrading.
 */
function createPartialMigrationsDir(rootDir: string, maxIdx: number): string {
    const partialDir = path.join(rootDir, `migrations-up-to-${maxIdx}`);
    const partialMeta = path.join(partialDir, 'meta');
    fs.mkdirSync(partialMeta, { recursive: true });

    const journal = JSON.parse(
        fs.readFileSync(path.join(MIGRATIONS_DIR, 'meta', '_journal.json'), 'utf8'),
    ) as MigrationJournal;
    const subset = journal.entries.filter((entry) => {
        return entry.idx <= maxIdx;
    });

    for (const entry of subset) {
        fs.copyFileSync(path.join(MIGRATIONS_DIR, `${entry.tag}.sql`), path.join(partialDir, `${entry.tag}.sql`));
    }
    fs.writeFileSync(path.join(partialMeta, '_journal.json'), JSON.stringify({ ...journal, entries: subset }, null, 2));
    return partialDir;
}

describe('Workspace Memory migrations and upgrade fixtures (WM-01, WM-12)', () => {
    const tempDirs: string[] = [];

    afterEach(() => {
        while (tempDirs.length > 0) {
            const dir = tempDirs.pop();
            if (dir) {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        }
    });

    it('creates all workspace memory tables and constraints on a fresh database while keeping preview off', async () => {
        expect(WORKSPACE_MEMORY_PREVIEW_ENABLED).toBe(false);
        const testDb = await createTestDb();
        try {
            const tables = await testDb.db.execute<{ tablename: string }>(sql`
                SELECT tablename
                FROM pg_tables
                WHERE schemaname = 'public' AND tablename LIKE 'WorkspaceMemory%'
                ORDER BY tablename
            `);
            expect(
                tables.rows.map((row) => {
                    return row.tablename;
                }),
            ).toEqual([
                'WorkspaceMemoryEntry',
                'WorkspaceMemoryReceipt',
                'WorkspaceMemorySource',
                'WorkspaceMemoryState',
            ]);
        } finally {
            await testDb.close();
        }
    }, 15000);

    it('preserves populated migration-0054 data across interrupted migration, upgrade, and repeated startup', async () => {
        const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cosmo-wm-mig-0054-'));
        tempDirs.push(tempRoot);
        const dbPath = path.join(tempRoot, 'pglite');
        const partial0054 = createPartialMigrationsDir(tempRoot, 54);

        const personaId = '11111111-1111-4111-8111-111111110054';
        const workspaceId = '22222222-2222-4222-8222-222222220054';
        const chatId = '33333333-3333-4333-8333-333333330054';
        const messageId = '44444444-4444-4444-8444-444444440054';
        const legacyPath = path.resolve(tempRoot, 'legacy-project');
        const agentModel = { id: 'model', value: 'sonnet-4' };
        const agentThoughtLevel = { id: 'thought', value: 'high' };

        // 1. Create and populate database through migration 0054.
        const conn1 = await PGlite.create(dbPath);
        try {
            const db1 = drizzle(conn1);
            await migrate(db1, {
                migrationsFolder: partial0054,
                migrationsTable: CORE_MIGRATIONS_TABLE,
            });
            await db1.execute(sql`
                INSERT INTO "Persona" ("id", "name", "details", "agent_model", "agent_thought_level")
                VALUES (${personaId}, 'Agent Persona', 'Uses both agent settings', ${JSON.stringify(agentModel)}::jsonb, ${JSON.stringify(agentThoughtLevel)}::jsonb)
            `);
            await db1.execute(sql`
                INSERT INTO "Workspace" ("id", "name", "canonicalPath", "rawPath")
                VALUES (${workspaceId}, 'Legacy Workspace', ${legacyPath}, ${legacyPath})
            `);
            await db1.execute(sql`
                INSERT INTO "Chat" ("id", "title", "workspaceId")
                VALUES (${chatId}, 'Legacy Chat', ${workspaceId})
            `);
            await db1.execute(sql`
                INSERT INTO "Message" ("id", "chatId", "role", "text", "workspaceSnapshot")
                VALUES (${messageId}, ${chatId}, 'user', 'Path only snapshot', ${JSON.stringify({ path: legacyPath })}::jsonb)
            `);

            // 2. Simulate an interrupted migration transaction and verify full rollback.
            const migration0056Sql = fs.readFileSync(path.join(MIGRATIONS_DIR, '0056_sweet_marvel_boy.sql'), 'utf8');
            const firstStatement = migration0056Sql.split('--> statement-breakpoint')[0];
            await expect(
                conn1.transaction(async (tx) => {
                    await tx.exec(firstStatement);
                    throw new Error('simulated power loss mid-migration');
                }),
            ).rejects.toThrow('simulated power loss mid-migration');

            const afterInterrupt = await db1.execute<{ count: number }>(sql`
                SELECT count(*)::int AS count FROM pg_tables
                WHERE schemaname = 'public' AND tablename = 'WorkspaceMemoryState'
            `);
            expect(afterInterrupt.rows[0].count).toBe(0);
            const interruptType = await db1.execute<{ count: number }>(sql`
                SELECT count(*)::int AS count FROM pg_type WHERE typname = 'workspace_memory_kind'
            `);
            expect(interruptType.rows[0].count).toBe(0);
        } finally {
            await conn1.close();
        }

        // 3. Reopen the same DB, upgrade 0054 -> 0055 -> 0056, and compare every row.
        const verifySnapshot = async () => {
            const conn = await PGlite.create(dbPath);
            try {
                const db = drizzle(conn, { schema: await import('../database/schema/schema') });
                await runMigrations(db);

                const [savedPersona] = await db.select().from(persona).where(eq(persona.id, personaId));
                expect(savedPersona.name).toBe('Agent Persona');
                expect(savedPersona.agentModel).toEqual(agentModel);
                expect(savedPersona.agentThoughtLevel).toEqual(agentThoughtLevel);

                const [savedWorkspace] = await db.select().from(workspace).where(eq(workspace.id, workspaceId));
                expect(savedWorkspace.canonicalPath).toBe(legacyPath);

                const [savedChat] = await db.select().from(chat).where(eq(chat.id, chatId));
                expect(savedChat.workspaceId).toBe(workspaceId);
                expect(savedChat.title).toBe('Legacy Chat');

                const [savedMessage] = await db.select().from(message).where(eq(message.id, messageId));
                expect(savedMessage.text).toBe('Path only snapshot');
                expect(savedMessage.workspaceSnapshot).toEqual({ path: legacyPath });
                expect('registrationId' in (savedMessage.workspaceSnapshot ?? {})).toBe(false);

                const states = await db.select().from(workspaceMemoryState);
                const entries = await db.select().from(workspaceMemoryEntry);
                expect(states).toHaveLength(0);
                expect(entries).toHaveLength(0);
            } finally {
                await conn.close();
            }
        };

        await verifySnapshot();
        // 4. Close and reopen the same database for a second startup check (idempotent migrations).
        await verifySnapshot();
    }, 30000);

    it('preserves populated migration-0055 scheduled tasks when upgrading to 0056', async () => {
        const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cosmo-wm-mig-0055-'));
        tempDirs.push(tempRoot);
        const dbPath = path.join(tempRoot, 'pglite');
        const partial0055 = createPartialMigrationsDir(tempRoot, 55);
        const taskId = '55555555-5555-4555-8555-555555550055';
        const workspacePath = path.resolve(tempRoot, 'scheduled-ws');
        const schedule = { kind: 'daily', time: '09:30' };

        const conn1 = await PGlite.create(dbPath);
        try {
            const db1 = drizzle(conn1);
            await migrate(db1, {
                migrationsFolder: partial0055,
                migrationsTable: CORE_MIGRATIONS_TABLE,
            });
            await db1.execute(sql`
                INSERT INTO "Task" ("id", "title", "description", "workspacePath", "schedule")
                VALUES (${taskId}, 'Scheduled Task', 'Keep me intact', ${workspacePath}, ${JSON.stringify(schedule)}::jsonb)
            `);
        } finally {
            await conn1.close();
        }

        const conn2 = await PGlite.create(dbPath);
        try {
            const db2 = drizzle(conn2, { schema: await import('../database/schema/schema') });
            await runMigrations(db2);
            const [savedTask] = await db2.select().from(task).where(eq(task.id, taskId));
            expect(savedTask.title).toBe('Scheduled Task');
            expect(savedTask.schedule).toEqual(schedule);
            expect(savedTask.workspacePath).toBe(workspacePath);
        } finally {
            await conn2.close();
        }
    }, 30000);
});
