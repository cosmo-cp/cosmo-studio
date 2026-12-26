import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseManager } from '../database/DatabaseManager';
import {
    chat,
    message,
    task,
    workspace,
    workspaceMemoryEntry,
    workspaceMemoryReceipt,
    workspaceMemorySource,
    workspaceMemoryState,
} from '../database/schema/schema';
import { WorkspaceMemoryService } from '../services/WorkspaceMemoryService';
import { WorkspaceService } from '../services/WorkspaceService';
import { createTestDb, type TestDb } from '../test-utils/testDb';
import { MessageRepository } from './MessageRepository';
import { WorkspaceMemoryRepository } from './WorkspaceMemoryRepository';
import { WorkspaceRepository } from './WorkspaceRepository';

describe('WorkspaceMemoryRepository & WorkspaceMemoryService (WM-05)', () => {
    let testDb: TestDb;
    let memoryRepo: WorkspaceMemoryRepository;
    let memoryService: WorkspaceMemoryService;
    let workspaceRepo: WorkspaceRepository;
    let workspaceService: WorkspaceService;
    let messageRepo: MessageRepository;
    let tempRoot: string;
    let dirA: string;
    let dirB: string;

    beforeAll(async () => {
        testDb = await createTestDb();
        const databaseManager = {
            getInstance: () => {
                return testDb.db;
            },
        } as unknown as DatabaseManager;
        memoryRepo = new WorkspaceMemoryRepository(databaseManager);
        memoryService = new WorkspaceMemoryService(memoryRepo);
        workspaceRepo = new WorkspaceRepository(databaseManager);
        workspaceService = new WorkspaceService(workspaceRepo);
        messageRepo = new MessageRepository(databaseManager);

        tempRoot = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cosmo-wm-repo-'));
        dirA = await fs.promises.realpath(await fs.promises.mkdtemp(path.join(tempRoot, 'ws-a-')));
        dirB = await fs.promises.realpath(await fs.promises.mkdtemp(path.join(tempRoot, 'ws-b-')));
    }, 30000);

    afterAll(async () => {
        await testDb.close();
        await fs.promises.rm(tempRoot, { recursive: true, force: true });
    });

    beforeEach(async () => {
        await testDb.db.delete(task);
        await testDb.db.delete(message);
        await testDb.db.delete(chat);
        await testDb.db.delete(workspace);
    });

    async function createWorkspace(dir: string, name = 'Workspace A') {
        return workspaceService.create({ path: dir, name: name });
    }

    it('enforces database constraints for active brief uniqueness, successor links, sources, and receipts', async () => {
        const ws = await createWorkspace(dirA);
        const now = new Date();
        await testDb.db.insert(workspaceMemoryState).values({
            workspaceId: ws.id,
            revision: 0,
            nextSequence: 1,
            epoch: ws.id,
            createdAt: now,
            updatedAt: now,
        });

        const brief1 = randomUUID();
        const brief2 = randomUUID();
        const dec1 = randomUUID();
        await testDb.db.insert(workspaceMemoryEntry).values([
            {
                workspaceId: ws.id,
                id: brief1,
                kind: 'brief',
                status: 'active',
                title: 'Brief 1',
                body: { overview: 'First' },
                searchText: 'First',
                origin: 'manual',
                version: 1,
                sequence: 1,
            },
            {
                workspaceId: ws.id,
                id: dec1,
                kind: 'decision',
                status: 'active',
                title: 'Decision 1',
                body: { statement: 'Use SQL' },
                searchText: 'Use SQL',
                origin: 'manual',
                version: 1,
                sequence: 2,
            },
        ]);

        // Partial unique index: second active brief rejected at DB level.
        await expect(
            testDb.db.insert(workspaceMemoryEntry).values({
                workspaceId: ws.id,
                id: brief2,
                kind: 'brief',
                status: 'active',
                title: 'Brief 2',
                body: { overview: 'Second' },
                searchText: 'Second',
                origin: 'manual',
                version: 1,
                sequence: 3,
            }),
        ).rejects.toThrow();

        // Self-successor rejected.
        await expect(
            testDb.db
                .update(workspaceMemoryEntry)
                .set({ status: 'superseded', successorId: dec1 })
                .where(eq(workspaceMemoryEntry.id, dec1)),
        ).rejects.toThrow();

        // Non-decision superseded rejected.
        await expect(
            testDb.db
                .update(workspaceMemoryEntry)
                .set({ status: 'superseded' })
                .where(eq(workspaceMemoryEntry.id, brief1)),
        ).rejects.toThrow();

        // Invalid source identifier combo rejected.
        await expect(
            testDb.db.insert(workspaceMemorySource).values({
                workspaceId: ws.id,
                entryId: brief1,
                ordinal: 0,
                kind: 'chat_message',
                chatId: randomUUID(),
                messageId: null,
                taskId: null,
                registrationEpoch: ws.id,
            }),
        ).rejects.toThrow();

        // Invalid receipt digest length rejected.
        await expect(
            testDb.db.insert(workspaceMemoryReceipt).values({
                workspaceId: ws.id,
                epoch: ws.id,
                requestId: randomUUID(),
                operation: 'create',
                requestDigest: 'too-short',
                resultRevision: 1,
                expiresAt: new Date(Date.now() + 60000),
            }),
        ).rejects.toThrow();
    });

    it('guarantees one active brief under sequential, concurrent, and restore operations', async () => {
        const ws = await createWorkspace(dirA);
        const firstId = randomUUID();
        const secondId = randomUUID();

        const [res1, res2] = await Promise.allSettled([
            memoryService.create({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: firstId,
                kind: 'brief',
                title: 'Brief One',
                body: { overview: 'Overview one' },
            }),
            memoryService.create({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: secondId,
                kind: 'brief',
                title: 'Brief Two',
                body: { overview: 'Overview two' },
            }),
        ]);

        const successes = [res1, res2].filter((r) => {
            return r.status === 'fulfilled';
        });
        const failures = [res1, res2].filter((r) => {
            return r.status === 'rejected';
        });
        expect(successes).toHaveLength(1);
        expect(failures).toHaveLength(1);
        expect((failures[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'CONFLICT' });

        const winnerId = (successes[0] as PromiseFulfilledResult<{ entryId?: string }>).value.entryId as string;

        // Archive winner, create new active brief, then ensure archived brief cannot restore over it.
        await memoryService.archive({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: winnerId,
            expectedVersion: 1,
        });
        await memoryService.create({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: randomUUID(),
            kind: 'brief',
            title: 'Replacement Brief',
            body: { overview: 'New active brief' },
        });
        await expect(
            memoryService.restore({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: winnerId,
                expectedVersion: 2,
            }),
        ).rejects.toMatchObject({ code: 'CONFLICT', reason: 'active_brief_exists' });
    });

    it('orders handovers by confirmation sequence and preserves order on edit, archive, delete, and restore', async () => {
        const ws = await createWorkspace(dirA);
        const h1 = randomUUID();
        const h2 = randomUUID();

        await memoryService.create({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: h1,
            kind: 'handover',
            title: 'Friday Morning',
            body: { completed: 'Setup DB' },
        });
        await memoryService.create({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: h2,
            kind: 'handover',
            title: 'Friday Evening',
            body: { completed: 'Added tests', nextStep: 'Review PR' },
        });

        expect((await memoryService.getOverview(ws.id))?.latestHandover?.id).toBe(h2);

        // Editing the older handover must not promote it.
        await memoryService.edit({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: h1,
            expectedVersion: 1,
            title: 'Friday Morning (updated)',
            body: { completed: 'Setup DB and indexes' },
        });
        expect((await memoryService.getOverview(ws.id))?.latestHandover?.id).toBe(h2);

        // Archiving the latest reveals h1.
        await memoryService.archive({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: h2,
            expectedVersion: 1,
        });
        expect((await memoryService.getOverview(ws.id))?.latestHandover?.id).toBe(h1);

        // Restoring h2 restores it at its original sequence above h1.
        await memoryService.restore({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: h2,
            expectedVersion: 2,
        });
        const overviewAfterRestore = await memoryService.getOverview(ws.id);
        expect(overviewAfterRestore?.latestHandover?.id).toBe(h2);
        expect(overviewAfterRestore?.latestHandover?.sequence).toBe(2);

        // Deleting latest also reveals h1.
        await memoryService.delete({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: h2,
            expectedVersion: 3,
        });
        expect((await memoryService.getOverview(ws.id))?.latestHandover?.id).toBe(h1);
    });

    it('replaces decisions atomically, blocks concurrent replacement, and keeps predecessor superseded on successor delete', async () => {
        const ws = await createWorkspace(dirA);
        const wsOther = await createWorkspace(dirB, 'Workspace B');
        const oldId = randomUUID();
        const successorId = randomUUID();
        const otherSuccessorId = randomUUID();

        await memoryService.create({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: oldId,
            kind: 'decision',
            title: 'Storage choice',
            body: { statement: 'Use SQLite' },
        });

        // Self-replacement rejected.
        await expect(
            memoryService.replaceDecision({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: oldId,
                expectedVersion: 1,
                successorId: oldId,
                title: 'Self',
                body: { statement: 'Nope' },
            }),
        ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

        // Cross-workspace replacement rejected.
        await expect(
            memoryService.replaceDecision({
                workspaceId: wsOther.id,
                requestId: randomUUID(),
                entryId: oldId,
                expectedVersion: 1,
                successorId: randomUUID(),
                title: 'Foreign',
                body: { statement: 'Nope' },
            }),
        ).rejects.toMatchObject({ code: 'UNAVAILABLE' });

        // Concurrent replacement: exactly one succeeds.
        const [r1, r2] = await Promise.allSettled([
            memoryService.replaceDecision({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: oldId,
                expectedVersion: 1,
                successorId: successorId,
                title: 'Storage choice v2',
                body: { statement: 'Use PGlite', rationale: 'Matches Drizzle Postgres schema' },
            }),
            memoryService.replaceDecision({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: oldId,
                expectedVersion: 1,
                successorId: otherSuccessorId,
                title: 'Storage choice alt',
                body: { statement: 'Use DuckDB' },
            }),
        ]);
        const won = [r1, r2].find((r) => {
            return r.status === 'fulfilled';
        }) as PromiseFulfilledResult<{ entryId?: string }>;
        const lost = [r1, r2].find((r) => {
            return r.status === 'rejected';
        }) as PromiseRejectedResult;
        expect(won).toBeDefined();
        expect(lost.reason).toMatchObject({ code: 'CONFLICT' });

        const activeSuccessorId = won.value.entryId as string;

        const oldDetail = await memoryService.getDetail(ws.id, oldId);
        expect(oldDetail?.entry.status).toBe('superseded');
        expect(oldDetail?.entry.successorId).toBe(activeSuccessorId);

        // Superseded entries are read-only for edits and archiving.
        await expect(
            memoryService.edit({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: oldId,
                expectedVersion: 2,
                title: 'Edited',
                body: { statement: 'Blocked' },
            }),
        ).rejects.toMatchObject({ code: 'CONFLICT', reason: 'superseded' });

        // Direct DB delete of successor must fail because FK is ON DELETE RESTRICT.
        await expect(
            testDb.db.delete(workspaceMemoryEntry).where(eq(workspaceMemoryEntry.id, activeSuccessorId)),
        ).rejects.toThrow();

        // Deleting successor via service clears inbound link without reactivating predecessor.
        await memoryService.delete({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: activeSuccessorId,
            expectedVersion: 1,
        });
        const afterDelete = await memoryService.getDetail(ws.id, oldId);
        expect(afterDelete?.entry.status).toBe('superseded');
        expect(afterDelete?.entry.successorId).toBeUndefined();
    });

    it('handles optimistic conflicts, idempotent retries without plaintext receipts, and receipt expiry', async () => {
        const ws = await createWorkspace(dirA);
        const entryId = randomUUID();
        const requestId = randomUUID();

        const created = await memoryService.create({
            workspaceId: ws.id,
            requestId: requestId,
            entryId: entryId,
            kind: 'knowledge',
            title: 'Unique Secret Phrase',
            body: { text: 'Do not copy plaintext into receipt table' },
        });
        expect(created.replayed).toBe(false);

        // Verify receipt stores digest only, never plaintext title/body.
        const [receiptRow] = await testDb.db
            .select()
            .from(workspaceMemoryReceipt)
            .where(eq(workspaceMemoryReceipt.requestId, requestId));
        expect(receiptRow.requestDigest).toMatch(/^[0-9a-f]{64}$/);
        expect(JSON.stringify(receiptRow)).not.toContain('Do not copy plaintext');
        expect(JSON.stringify(receiptRow)).not.toContain('Unique Secret Phrase');

        // Exact retry replays original outcome.
        const replayed = await memoryService.create({
            workspaceId: ws.id,
            requestId: requestId,
            entryId: entryId,
            kind: 'knowledge',
            title: 'Unique Secret Phrase',
            body: { text: 'Do not copy plaintext into receipt table' },
        });
        expect(replayed).toEqual({ ...created, replayed: true });

        // Reusing requestId with a different payload conflicts.
        await expect(
            memoryService.create({
                workspaceId: ws.id,
                requestId: requestId,
                entryId: entryId,
                kind: 'knowledge',
                title: 'Different Title',
                body: { text: 'Different body' },
            }),
        ).rejects.toMatchObject({ code: 'CONFLICT', reason: 'request_id_conflict' });

        // Stale version conflict returns currentRevision.
        await memoryService.edit({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: entryId,
            expectedVersion: 1,
            title: 'Updated',
            body: { text: 'v2' },
        });
        await expect(
            memoryService.edit({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: entryId,
                expectedVersion: 1,
                title: 'Stale',
                body: { text: 'should fail' },
            }),
        ).rejects.toMatchObject({ code: 'CONFLICT', currentRevision: 2 });

        // Expired receipt rejects replay.
        await testDb.db
            .update(workspaceMemoryReceipt)
            .set({ expiresAt: new Date(Date.now() - 1000) })
            .where(eq(workspaceMemoryReceipt.requestId, requestId));
        await expect(
            memoryService.create({
                workspaceId: ws.id,
                requestId: requestId,
                entryId: entryId,
                kind: 'knowledge',
                title: 'Unique Secret Phrase',
                body: { text: 'Do not copy plaintext into receipt table' },
            }),
        ).rejects.toMatchObject({ code: 'CONFLICT', reason: 'receipt_expired' });

        // Next write prunes expired receipts for this workspace.
        await memoryService.create({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: randomUUID(),
            kind: 'knowledge',
            title: 'Triggers prune',
            body: { text: 'prune check' },
        });
        const remainingOld = await testDb.db
            .select()
            .from(workspaceMemoryReceipt)
            .where(eq(workspaceMemoryReceipt.requestId, requestId));
        expect(remainingOld).toHaveLength(0);
    });

    it('rejects ambiguous legacy sources, enforces unassigned confirmation, and handles chat deletion', async () => {
        const ws = await createWorkspace(dirA);
        const wsOther = await createWorkspace(dirB, 'Workspace B');
        const chatId = randomUUID();
        const otherChatId = randomUUID();
        await testDb.db.insert(chat).values([
            { id: chatId, title: 'Chat A', workspaceId: ws.id },
            { id: otherChatId, title: 'Chat Free', workspaceId: null },
        ]);

        const nullSnapMsg = await messageRepo.create({ chatId: chatId, role: 'user', text: 'Null snapshot' });
        const pathOnlyMsg = await messageRepo.create(
            { chatId: chatId, role: 'user', text: 'Path only' },
            { path: ws.canonicalPath },
        );
        const boundMsg = await messageRepo.create(
            { chatId: chatId, role: 'user', text: 'Bound message' },
            { path: ws.canonicalPath, registrationId: ws.id, registrationEpoch: ws.id },
        );
        const unassignedMsg = await messageRepo.create(
            { chatId: otherChatId, role: 'user', text: 'Unassigned message' },
            { path: null, registrationId: null, registrationEpoch: null },
        );

        // Legacy messages with null or path-only snapshot are rejected.
        for (const msg of [nullSnapMsg, pathOnlyMsg]) {
            await expect(
                memoryService.create({
                    workspaceId: ws.id,
                    requestId: randomUUID(),
                    entryId: randomUUID(),
                    kind: 'knowledge',
                    title: 'Legacy capture',
                    body: { text: 'Must fail' },
                    sources: [{ kind: 'chat_message', chatId: chatId, messageId: msg.id }],
                }),
            ).rejects.toMatchObject({ code: 'SOURCE_UNCERTAIN' });
        }

        // Foreign workspace cannot capture bound message.
        await expect(
            memoryService.create({
                workspaceId: wsOther.id,
                requestId: randomUUID(),
                entryId: randomUUID(),
                kind: 'knowledge',
                title: 'Foreign capture',
                body: { text: 'Must fail' },
                sources: [{ kind: 'chat_message', chatId: chatId, messageId: boundMsg.id }],
            }),
        ).rejects.toMatchObject({ code: 'UNAVAILABLE' });

        // Unassigned message requires explicit confirmation.
        await expect(
            memoryService.create({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: randomUUID(),
                kind: 'knowledge',
                title: 'Unassigned capture',
                body: { text: 'Needs confirm' },
                sources: [{ kind: 'chat_message', chatId: otherChatId, messageId: unassignedMsg.id }],
            }),
        ).rejects.toMatchObject({ code: 'REVIEW_REQUIRED', reason: 'unassigned_target' });

        const unassignedEntryId = randomUUID();
        await memoryService.create({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: unassignedEntryId,
            kind: 'knowledge',
            title: 'Confirmed unassigned',
            body: { text: 'Saved explicitly' },
            sources: [{ kind: 'chat_message', chatId: otherChatId, messageId: unassignedMsg.id }],
            confirmUnassignedSource: true,
        });
        // Reassigning the unassigned chat later makes its link unavailable.
        await testDb.db.update(chat).set({ workspaceId: wsOther.id }).where(eq(chat.id, otherChatId));
        expect((await memoryService.getDetail(ws.id, unassignedEntryId))?.entry.sources[0]).toMatchObject({
            availability: 'unavailable',
            unavailableReason: 'reassigned',
        });

        // Bound capture works, reverse lookup finds it, and deleting the chat preserves memory.
        const boundEntryId = randomUUID();
        await memoryService.create({
            workspaceId: ws.id,
            requestId: randomUUID(),
            entryId: boundEntryId,
            kind: 'knowledge',
            title: 'Bound fact',
            body: { text: 'Survives chat deletion' },
            sources: [{ kind: 'chat_message', chatId: chatId, messageId: boundMsg.id }],
        });

        expect(await memoryService.findSourceReferencesByChatId(chatId)).toHaveLength(1);
        expect(await memoryService.findSourceReferencesByMessageId(boundMsg.id)).toHaveLength(1);

        await testDb.db.delete(chat).where(eq(chat.id, chatId));

        const detailAfterDelete = await memoryService.getDetail(ws.id, boundEntryId);
        expect(detailAfterDelete?.entry.title).toBe('Bound fact');
        expect(detailAfterDelete?.entry.sources[0]).toMatchObject({
            availability: 'unavailable',
            unavailableReason: 'deleted',
        });
    });

    it('handles path reuse, re-registration, retain/clear relocation, and rename preservation', async () => {
        const wsA = await createWorkspace(dirA, 'Original A');
        const chatA = randomUUID();
        await testDb.db.insert(chat).values({ id: chatA, title: 'Chat A', workspaceId: wsA.id });
        const msgA = await messageRepo.create(
            { chatId: chatA, role: 'user', text: 'From registration A' },
            { path: wsA.canonicalPath, registrationId: wsA.id, registrationEpoch: wsA.id },
        );

        const entryId = randomUUID();
        await memoryService.create({
            workspaceId: wsA.id,
            requestId: randomUUID(),
            entryId: entryId,
            kind: 'knowledge',
            title: 'A knowledge',
            body: { text: 'Keep across rename' },
            sources: [{ kind: 'chat_message', chatId: chatA, messageId: msgA.id }],
        });

        // Rename preserves memory and epoch.
        await workspaceService.update(wsA.id, { name: 'Renamed A' });
        expect((await memoryService.getState(wsA.id))?.epoch).toBe(wsA.id);
        expect((await memoryService.getDetail(wsA.id, entryId))?.entry.sources[0].availability).toBe('available');

        // Relocation without explicit choice fails with REVIEW_REQUIRED.
        await expect(workspaceService.relocatePath(wsA.id, dirB)).rejects.toMatchObject({
            code: 'REVIEW_REQUIRED',
            currentRevision: 1,
        });

        // Retain relocation rotates epoch, keeps entry, invalidates old source links, and supports retry.
        const relocateReqId = randomUUID();
        const relocated = await workspaceService.relocatePath(wsA.id, dirB, {
            memoryRelocation: {
                choice: 'retain',
                expectedRevision: 1,
                expectedOldPath: dirA,
                expectedNewPath: dirB,
                requestId: relocateReqId,
            },
        });
        expect(relocated.canonicalPath).toBe(dirB);
        const retainedState = await memoryService.getState(wsA.id);
        expect(retainedState?.revision).toBe(2);
        expect(retainedState?.epoch).not.toBe(wsA.id);

        // Retry of relocate returns the relocated workspace idempotently.
        const relocatedRetry = await workspaceService.relocatePath(wsA.id, dirB, {
            memoryRelocation: {
                choice: 'retain',
                expectedRevision: 1,
                expectedOldPath: dirA,
                expectedNewPath: dirB,
                requestId: relocateReqId,
            },
        });
        expect(relocatedRetry.canonicalPath).toBe(dirB);

        expect((await memoryService.getDetail(wsA.id, entryId))?.entry.sources[0]).toMatchObject({
            availability: 'unavailable',
            unavailableReason: 'epoch_mismatch',
        });

        // Pre-relocation message cannot be captured after epoch rotation.
        await expect(
            memoryService.create({
                workspaceId: wsA.id,
                requestId: randomUUID(),
                entryId: randomUUID(),
                kind: 'knowledge',
                title: 'Old epoch msg',
                body: { text: 'Must fail' },
                sources: [{ kind: 'chat_message', chatId: chatA, messageId: msgA.id }],
            }),
        ).rejects.toMatchObject({ code: 'SOURCE_UNCERTAIN', reason: 'epoch_mismatch' });

        // Clear relocation wipes entries and receipts and rotates epoch again.
        await workspaceService.relocatePath(wsA.id, dirA, {
            memoryRelocation: {
                choice: 'clear',
                expectedRevision: 2,
                expectedOldPath: dirB,
                expectedNewPath: dirA,
            },
        });
        const clearedState = await memoryService.getState(wsA.id);
        expect(clearedState?.revision).toBe(3);
        expect(clearedState?.epoch).not.toBe(retainedState?.epoch);
        expect((await memoryService.getOverview(wsA.id))?.entryCount).toBe(0);

        // Unregister A and re-register B at the exact same path -> B starts empty and rejects A's message.
        expect(await workspaceService.delete(wsA.id)).toBe(true);
        const wsB = await createWorkspace(dirA, 'Re-registered B');
        expect(wsB.id).not.toBe(wsA.id);
        expect((await memoryService.getOverview(wsB.id))?.entryCount).toBe(0);
        await expect(
            memoryService.create({
                workspaceId: wsB.id,
                requestId: randomUUID(),
                entryId: randomUUID(),
                kind: 'knowledge',
                title: 'Cross-registration capture',
                body: { text: 'Must fail' },
                sources: [{ kind: 'chat_message', chatId: chatA, messageId: msgA.id }],
            }),
        ).rejects.toMatchObject({ code: 'UNAVAILABLE' });
    });

    it('rotates epoch when relocating an empty workspace so pre-relocation snapshots cannot be captured', async () => {
        const ws = await createWorkspace(dirA, 'Empty');
        const chatId = randomUUID();
        await testDb.db.insert(chat).values({ id: chatId, title: 'Chat', workspaceId: ws.id });
        const msg = await messageRepo.create(
            { chatId: chatId, role: 'user', text: 'Before empty relocate' },
            { path: dirA, registrationId: ws.id, registrationEpoch: ws.id },
        );

        await workspaceService.relocatePath(ws.id, dirB);
        const stateAfter = await memoryService.getState(ws.id);
        expect(stateAfter?.epoch).not.toBe(ws.id);

        await expect(
            memoryService.create({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: randomUUID(),
                kind: 'knowledge',
                title: 'Should reject stale snapshot',
                body: { text: 'No' },
                sources: [{ kind: 'chat_message', chatId: chatId, messageId: msg.id }],
            }),
        ).rejects.toMatchObject({ code: 'SOURCE_UNCERTAIN', reason: 'epoch_mismatch' });
    });

    it('clears a collection atomically, removes prior receipts, rotates epoch, and supports retry of clear', async () => {
        const ws = await createWorkspace(dirA);
        const createReq = randomUUID();
        await memoryService.create({
            workspaceId: ws.id,
            requestId: createReq,
            entryId: randomUUID(),
            kind: 'knowledge',
            title: 'Clear me',
            body: { text: 'Gone after clear' },
        });

        const clearReq = randomUUID();
        const cleared = await memoryService.clear({
            workspaceId: ws.id,
            requestId: clearReq,
            expectedRevision: 1,
        });
        expect(cleared.revision).toBe(2);
        expect(cleared.epoch).not.toBe(ws.id);
        expect((await memoryService.getOverview(ws.id))?.entryCount).toBe(0);

        const priorReceipts = await testDb.db
            .select()
            .from(workspaceMemoryReceipt)
            .where(eq(workspaceMemoryReceipt.requestId, createReq));
        expect(priorReceipts).toHaveLength(0);

        const clearRetry = await memoryService.clear({
            workspaceId: ws.id,
            requestId: clearReq,
            expectedRevision: 1,
        });
        expect(clearRetry).toEqual({ ...cleared, replayed: true });
    });

    it('serializes concurrent first save versus workspace removal in both commit orders', async () => {
        // Order A: first save commits first -> removal without confirmation fails with REVIEW_REQUIRED.
        const wsOrderA = await createWorkspace(dirA, 'Order A');
        await memoryService.create({
            workspaceId: wsOrderA.id,
            requestId: randomUUID(),
            entryId: randomUUID(),
            kind: 'knowledge',
            title: 'First save wins',
            body: { text: 'Protected' },
        });
        await expect(workspaceService.delete(wsOrderA.id)).rejects.toMatchObject({
            code: 'REVIEW_REQUIRED',
            currentRevision: 1,
        });
        expect((await memoryService.getOverview(wsOrderA.id))?.entryCount).toBe(1);

        // Confirmed delete removes workspace and cascades all memory rows.
        await expect(workspaceService.delete(wsOrderA.id, { expectedRevision: 0 })).rejects.toMatchObject({
            code: 'CONFLICT',
            currentRevision: 1,
        });
        expect(await workspaceService.delete(wsOrderA.id, { expectedRevision: 1 })).toBe(true);
        expect(await memoryService.getOverview(wsOrderA.id)).toBeUndefined();

        // Order B: removal commits first -> first save fails with UNAVAILABLE and creates no orphans.
        const wsOrderB = await createWorkspace(dirB, 'Order B');
        expect(await workspaceService.delete(wsOrderB.id)).toBe(true);
        await expect(
            memoryService.create({
                workspaceId: wsOrderB.id,
                requestId: randomUUID(),
                entryId: randomUUID(),
                kind: 'knowledge',
                title: 'Too late',
                body: { text: 'Orphan forbidden' },
            }),
        ).rejects.toMatchObject({ code: 'UNAVAILABLE' });
        const orphanStates = await testDb.db.execute<{ count: number }>(sql`
            SELECT count(*)::int AS count FROM "WorkspaceMemoryState" WHERE "workspaceId" = ${wsOrderB.id}
        `);
        expect(orphanStates.rows[0].count).toBe(0);

        // Race with Promise.all: either (save succeeds and delete is refused) OR (delete succeeds and save is UNAVAILABLE).
        const wsRace = await createWorkspace(dirA, 'Race');
        const [saveOutcome, deleteOutcome] = await Promise.allSettled([
            memoryService.create({
                workspaceId: wsRace.id,
                requestId: randomUUID(),
                entryId: randomUUID(),
                kind: 'knowledge',
                title: 'Racer',
                body: { text: 'Atomic' },
            }),
            workspaceService.delete(wsRace.id),
        ]);
        if (saveOutcome.status === 'fulfilled') {
            expect(deleteOutcome.status).toBe('rejected');
            expect((deleteOutcome as PromiseRejectedResult).reason).toMatchObject({ code: 'REVIEW_REQUIRED' });
            expect((await memoryService.getOverview(wsRace.id))?.entryCount).toBe(1);
        } else {
            expect(deleteOutcome.status).toBe('fulfilled');
            expect((deleteOutcome as PromiseFulfilledResult<boolean>).value).toBe(true);
            expect((saveOutcome as PromiseRejectedResult).reason).toMatchObject({ code: 'UNAVAILABLE' });
            expect(await memoryService.getOverview(wsRace.id)).toBeUndefined();
        }
    });

    it('supports literal substring search, workspace isolation, and revision-bound keyset pagination', async () => {
        const wsA = await createWorkspace(dirA, 'WS A');
        const wsB = await createWorkspace(dirB, 'WS B');

        for (let i = 1; i <= 3; i += 1) {
            await memoryService.create({
                workspaceId: wsA.id,
                requestId: randomUUID(),
                entryId: randomUUID(),
                kind: 'knowledge',
                title: `Entry ${i}`,
                body: { text: i === 2 ? 'Hit 100%_exact\\literal' : 'Regular body' },
            });
        }
        await memoryService.create({
            workspaceId: wsB.id,
            requestId: randomUUID(),
            entryId: randomUUID(),
            kind: 'knowledge',
            title: 'Entry 2',
            body: { text: 'Hit 100%_exact\\literal in B' },
        });

        // Escaped literal search matches only entry 2 in workspace A, not JSON field names like "text".
        const hit = await memoryService.list({ workspaceId: wsA.id, query: '100%_EXACT\\LITERAL' });
        expect(hit?.items).toHaveLength(1);
        expect(hit?.items[0].title).toBe('Entry 2');

        const fieldNameSearch = await memoryService.list({ workspaceId: wsA.id, query: '"text"' });
        expect(fieldNameSearch?.items).toHaveLength(0);

        // Keyset pagination across 3 items with limit 2.
        const page1 = await memoryService.list({ workspaceId: wsA.id, limit: 2 });
        expect(
            page1?.items.map((item) => {
                return item.title;
            }),
        ).toEqual(['Entry 3', 'Entry 2']);
        expect(page1?.nextCursor).toBeDefined();

        const page2 = await memoryService.list({ workspaceId: wsA.id, limit: 2, cursor: page1?.nextCursor });
        expect(
            page2?.items.map((item) => {
                return item.title;
            }),
        ).toEqual(['Entry 1']);
        expect(page2?.nextCursor).toBeUndefined();

        // Revision change invalidates old cursor.
        await memoryService.create({
            workspaceId: wsA.id,
            requestId: randomUUID(),
            entryId: randomUUID(),
            kind: 'knowledge',
            title: 'Entry 4',
            body: { text: 'Bumps revision' },
        });
        await expect(
            memoryService.list({ workspaceId: wsA.id, limit: 2, cursor: page1?.nextCursor }),
        ).rejects.toMatchObject({ code: 'CURSOR_STALE' });
    });

    it('blocks secret-bearing entries during service validation before any database row is written', async () => {
        const ws = await createWorkspace(dirA);
        await expect(
            memoryService.create({
                workspaceId: ws.id,
                requestId: randomUUID(),
                entryId: randomUUID(),
                kind: 'knowledge',
                title: 'Oops',
                body: { text: 'token=ghp_123456789012345678901234567890123456' },
            }),
        ).rejects.toMatchObject({ code: 'SECRET_DETECTED' });
        expect((await memoryService.getOverview(ws.id))?.entryCount).toBe(0);
    });
});
