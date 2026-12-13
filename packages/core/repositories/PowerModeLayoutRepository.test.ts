import { Container } from 'inversify';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chat } from '../database/schema/chatSchema';
import { coreContainer } from '../inversify.config';
import { createTestDb, type TestDb } from '../test-utils/testDb';
import { powerModeLayoutSchema, type PowerModeLayout } from '../types/power-mode';
import { CORETYPES } from '../types/types';
import type { PowerModeLayoutRepository } from './PowerModeLayoutRepository';

const slot = 'ca432b82-7e21-4ccc-8c49-127672919489';
const layout: PowerModeLayout = {
    version: 1,
    activeId: slot,
    panels: [{ id: slot, chatId: null }],
    preset: 'horizontal',
    geometry: { columns: { 0: 100 }, rows: { 0: 100 } },
};

describe('Power Mode layout repository', () => {
    let testDb: TestDb;

    beforeAll(async () => {
        testDb = await createTestDb();
    });

    afterAll(async () => {
        await testDb?.close();
    });

    it('saves revisions atomically and recovers deleted conversations', async () => {
        const { db } = testDb;
        const container = new Container({ parent: coreContainer });
        container.bind(CORETYPES.DatabaseManager).toConstantValue({
            getInstance: () => {
                return db;
            },
        });
        const repository = container.get<PowerModeLayoutRepository>(CORETYPES.PowerModeLayoutRepository);
        expect(container.get(CORETYPES.PowerModeLayoutRepository)).toBe(repository);
        expect(await repository.get()).toBeNull();
        const [conversation] = await db.insert(chat).values({ title: 'Existing chat' }).returning({ id: chat.id });
        const populated = { ...layout, panels: [{ id: slot, chatId: conversation.id }] };
        const saved = await Promise.all([repository.save(populated, 0), repository.save(populated, 0)]);
        expect(
            saved.filter((revision) => {
                return revision !== undefined;
            }),
        ).toEqual([1]);
        expect(await repository.get()).toEqual({ layout: populated, revision: 1 });
        expect(await repository.save(populated, 1)).toBe(2);
        expect(await repository.save(layout, 1)).toBeUndefined();
        await db.delete(chat).where(eq(chat.id, conversation.id));
        expect(await repository.get()).toEqual({ layout: layout, revision: 2 });
        expect(await repository.save(populated, 2)).toBe(3);
        expect(await repository.get()).toEqual({ layout: layout, revision: 3 });
    });

    it('validates geometry and rejects unexpected content, duplicate slots, and active references', () => {
        expect(powerModeLayoutSchema.safeParse(layout).success).toBe(true);
        expect(powerModeLayoutSchema.safeParse({ ...layout, messages: [] }).success).toBe(false);
        expect(powerModeLayoutSchema.safeParse({ ...layout, activeId: crypto.randomUUID() }).success).toBe(false);
        expect(
            powerModeLayoutSchema.safeParse({ ...layout, panels: [...layout.panels, ...layout.panels] }).success,
        ).toBe(false);
        expect(
            powerModeLayoutSchema.safeParse({ ...layout, geometry: { columns: { 0: 50, 1: 50 }, rows: { 0: 100 } } })
                .success,
        ).toBe(false);
    });
});
