import { Container } from 'inversify';
import { eq } from 'drizzle-orm';
import { beforeAll, afterAll, it, expect } from 'vitest';
import { experimentalFlag } from '../database/schema/experimentalFlagSchema';
import { chat } from '../database/schema/chatSchema';
import { createTestDb, type TestDb } from '../test-utils/testDb';
import { inboxSchema } from '../types/notifications';
import { CORETYPES } from '../types/types';
import { NotificationRepository } from './NotificationRepository';

it('rejects ownership, forged actions and invalid cursors', () => {
    for (const input of [
        { action: 'list', userId: 'other' },
        { action: 'publish' },
        { action: 'through', id: 0 },
        { action: 'read', id: 1.2 },
        { action: 'list', before: -1 },
    ]) {
        expect(inboxSchema.safeParse(input).success).toBe(false);
    }
});

let fixture: TestDb;
// Bootstrap PGlite and run migrations under the suite's database setup timeout.
beforeAll(async () => {
    fixture = await createTestDb();
});
afterAll(async () => {
    await fixture?.close();
});

it('deduplicates transitions, keeps parallel requests and protects new arrivals', async () => {
    const { db } = fixture;
    // Studio must work with only the runtime database bound.
    const container = new Container();
    container.bind(CORETYPES.NotificationRepository).to(NotificationRepository);
    container.bind(CORETYPES.DatabaseManager).toConstantValue({
        getInstance: () => {
            return db;
        },
    });
    const repository = container.get<NotificationRepository>(CORETYPES.NotificationRepository);
    const [row] = await db.insert(chat).values({ title: 'private title' }).returning();
    const source = { chatId: row.id };
    await repository.publish(source, 'disabled', 'response');
    await db.insert(experimentalFlag).values({ key: 'notifications', enabled: true });
    for (const request of ['a', 'b', 'a']) await repository.publish(source, 'turn', 'approval', request);
    const list = () => {
        return repository.inbox({ action: 'list' });
    };
    const first = await list();
    expect(first.unread).toBe(2);
    expect(JSON.stringify(first)).not.toContain('private title');
    expect((await repository.inbox({ action: 'list', before: first.items[0].id })).items).toHaveLength(1);
    expect((await repository.inbox({ action: 'read', id: first.items[0].id })).items[0].pending).toBe(true);
    await repository.resolve(source);
    await repository.publish(source, 'next', 'response');
    await repository.publish(source, 'next', 'chatError');
    const result = await repository.inbox({ action: 'through', id: first.items[0].id });
    expect(result.unread).toBe(1);
    expect(
        result.items.map((item) => {
            return item.pending;
        }),
    ).toEqual([false, false, false]);
    await repository.publish(source, row.id, 'review');
    const dismissed = await repository.inbox({ action: 'dismissReview', attempt: row.id });
    expect(dismissed.items[0]).toMatchObject({ read: true, pending: false });
    await db.delete(chat).where(eq(chat.id, row.id));
    expect(await list()).toEqual({ items: [], unread: 0 });
});
