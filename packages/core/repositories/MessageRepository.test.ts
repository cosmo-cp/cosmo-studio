import { eq } from 'drizzle-orm';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseManager } from '../database/DatabaseManager';
import { chat, message, workspace } from '../database/schema/schema';
import type { NewMessage } from '../dto';
import { createTestDb, type TestDb } from '../test-utils/testDb';
import { toUiMessages } from '../uiMessageMapper';
import { MessageRepository } from './MessageRepository';

describe('MessageRepository', () => {
    let testDb: TestDb;
    let repository: MessageRepository;

    const chatId = '00000000-0000-0000-0000-00000000c001';

    beforeAll(async () => {
        testDb = await createTestDb();
        const databaseManager = {
            getInstance: () => {
                return testDb.db;
            },
        } as unknown as DatabaseManager;
        repository = new MessageRepository(databaseManager);
    }, 20000);

    afterAll(async () => {
        await testDb.close();
    });

    beforeEach(async () => {
        vi.useRealTimers();
        await testDb.db.delete(message);
        await testDb.db.delete(chat);
        await testDb.db.insert(chat).values({
            id: chatId,
            title: 'Initial title',
            selected: true,
        });
    });

    it('keeps snapshots scoped to the message and chat after changing the active workspace', async () => {
        const otherChatId = '00000000-0000-0000-0000-00000000c002';
        const originalPath = path.resolve('workspace-a');
        const nextPath = path.resolve('workspace-b');
        const [original, next] = await testDb.db
            .insert(workspace)
            .values([
                { name: 'A', rawPath: originalPath, canonicalPath: originalPath },
                { name: 'B', rawPath: nextPath, canonicalPath: nextPath },
            ])
            .returning();
        await testDb.db.insert(chat).values({ id: otherChatId, title: 'Other chat' });
        await testDb.db.update(chat).set({ workspaceId: original.id }).where(eq(chat.id, chatId));
        const legacy = await repository.create({ chatId: chatId, role: 'user' });
        const userMessage = {
            id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1',
            chatId: chatId,
            role: 'user',
            text: 'Original',
        } as const;
        const firstUser = await repository.create(userMessage, { path: originalPath });
        const first = await repository.create({ chatId: chatId, role: 'assistant' }, { path: originalPath });
        await testDb.db.update(chat).set({ workspaceId: next.id }).where(eq(chat.id, chatId));
        const second = await repository.create({ chatId: chatId, role: 'assistant' }, { path: nextPath });
        const retry = await repository.create(userMessage, { path: nextPath });
        expect(retry).toEqual(firstUser);
        await expect(repository.create({ ...userMessage, chatId: otherChatId }, { path: nextPath })).rejects.toThrow(
            'Message ID already belongs to another message',
        );
        const unlinked = await repository.create({ chatId: chatId, role: 'assistant' }, { path: null });

        await expect(repository.getWorkspaceSnapshot(chatId, first.id)).resolves.toEqual({ path: originalPath });
        await expect(repository.getWorkspaceSnapshot(chatId, userMessage.id)).resolves.toEqual({ path: originalPath });
        expect(
            (await repository.getMessagesByChatId(chatId)).filter((row) => {
                return row.id === userMessage.id;
            }),
        ).toHaveLength(1);
        await expect(repository.getWorkspaceSnapshot(chatId, second.id)).resolves.toEqual({ path: nextPath });
        await expect(repository.getWorkspaceSnapshot(chatId, unlinked.id)).resolves.toEqual({ path: null });
        await expect(repository.getWorkspaceSnapshot(chatId, legacy.id)).resolves.toBeNull();
        await expect(repository.getWorkspaceSnapshot(otherChatId, first.id)).resolves.toBeUndefined();
        await expect(repository.getWorkspaceSnapshot(otherChatId, userMessage.id)).resolves.toBeUndefined();
        await expect(repository.getWorkspaceSnapshot(chatId, 'optimistic-message')).resolves.toBeUndefined();
    });

    it('creates messages and updates chat title/lastMessage for the first message only', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));

        const longText = 'x'.repeat(250);
        const created1 = await repository.create({
            chatId: chatId,
            role: 'user',
            text: longText,
            reasoning: null,
        } as unknown as NewMessage);

        const [chatAfterFirst] = await testDb.db.select().from(chat).where(eq(chat.id, chatId)).limit(1);
        expect(chatAfterFirst.title).toBe(longText.slice(0, 50));
        expect(chatAfterFirst.lastMessage).toBe(longText.slice(0, 200));
        expect(new Date(chatAfterFirst.lastMessageAt as unknown as Date).toISOString()).toBe(
            '2024-01-01T00:00:00.000Z',
        );

        vi.setSystemTime(new Date('2024-01-01T00:00:10Z'));
        const created2 = await repository.create({
            chatId: chatId,
            role: 'user',
            text: 'second',
            reasoning: null,
        } as unknown as NewMessage);

        const [chatAfterSecond] = await testDb.db.select().from(chat).where(eq(chat.id, chatId)).limit(1);
        expect(chatAfterSecond.title).toBe(longText.slice(0, 50));
        expect(chatAfterSecond.lastMessage).toBe('second');
        expect(new Date(chatAfterSecond.lastMessageAt as unknown as Date).toISOString()).toBe(
            '2024-01-01T00:00:10.000Z',
        );

        const messages = await repository.getMessagesByChatId(chatId);
        expect(
            messages.map((m) => {
                return m.id;
            }),
        ).toEqual([created1.id, created2.id]);

        const updated = await repository.update(created2.id, { text: 'updated' });
        expect(updated.text).toBe('updated');

        await repository.delete(created1.id);
        const remaining = await repository.getMessagesByChatId(chatId);
        expect(
            remaining.map((m) => {
                return m.id;
            }),
        ).toEqual([created2.id]);
    });

    it('persists reasoning-only assistant messages without clearing chat previews', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));

        await repository.create({
            chatId: chatId,
            role: 'user',
            text: 'hello',
            reasoning: null,
        } as unknown as NewMessage);

        vi.setSystemTime(new Date('2024-01-01T00:00:10Z'));
        const created = await repository.create({
            chatId: chatId,
            role: 'assistant',
            text: null,
            reasoning: 'tool planning only',
            modelIdentifier: 'provider:model',
            personaName: 'Researcher',
        } as unknown as NewMessage);

        expect(created.text).toBeNull();
        expect(created.reasoning).toBe('tool planning only');
        expect(created.modelIdentifier).toBe('provider:model');
        expect((await repository.getMessagesByChatId(chatId))[1].personaName).toBe('Researcher');

        const [updatedChat] = await testDb.db.select().from(chat).where(eq(chat.id, chatId)).limit(1);
        expect(updatedChat.title).toBe('hello');
        expect(updatedChat.lastMessage).toBe('hello');
        expect(new Date(updatedChat.lastMessageAt as unknown as Date).toISOString()).toBe('2024-01-01T00:00:10.000Z');
    });

    it('restores file changes with the assistant message after reloading chat', async () => {
        const changedFiles = [{ path: 'README.md', url: 'file:///tmp/README.md', additions: 3, deletions: 1 }];
        const patch = '@@ -1 +1 @@\n-old\n+new';
        const created = await repository.create({
            chatId: chatId,
            role: 'assistant',
            text: 'Updated README.',
            changedFiles: [{ ...changedFiles[0], patch: patch }],
        });
        const messages = toUiMessages(await repository.getMessagesByChatId(chatId));
        expect(messages[0].metadata).toEqual({ changedFiles: [{ ...changedFiles[0], hasDiff: true }] });
        expect(await repository.getFileDiff(chatId, created.id, 'README.md')).toBe(patch);
        expect(await repository.getFileDiff(chatId, created.id, 'other.md')).toBeNull();
        expect(
            await repository.getFileDiff('00000000-0000-0000-0000-00000000c002', created.id, 'README.md'),
        ).toBeNull();
    });
});
