import { and, eq, inArray, sql } from 'drizzle-orm';
import { inject, injectable } from 'inversify';
import type { DatabaseManager } from '../database/DatabaseManager';
import { chat } from '../database/schema/chatSchema';
import { powerModeLayout } from '../database/schema/powerModeSchema';
import type { PowerModeLayout } from '../types/power-mode';

import { CORETYPES } from '../types/types';

const DESKTOP_LAYOUT_ID = 1;

@injectable()
export class PowerModeLayoutRepository {
    private readonly db;

    // Use the database initialized by the host runtime.
    constructor(@inject(CORETYPES.DatabaseManager) databaseManager: DatabaseManager) {
        this.db = databaseManager.getInstance();
    }

    // Load the one Power Mode layout for this local database.
    async get() {
        const [row] = await this.db.select().from(powerModeLayout).where(eq(powerModeLayout.id, DESKTOP_LAYOUT_ID));
        if (!row) return null;
        return { layout: await this.resolveChats(row.layout), revision: row.revision };
    }

    // Reject stale writes atomically, including competing first saves.
    async save(input: PowerModeLayout, revision: number) {
        const layout = await this.resolveChats(input);
        if (revision === 0) {
            const [created] = await this.db
                .insert(powerModeLayout)
                .values({ id: DESKTOP_LAYOUT_ID, layout: layout, revision: 1 })
                .onConflictDoNothing()
                .returning({ revision: powerModeLayout.revision });
            return created?.revision;
        }
        const [updated] = await this.db
            .update(powerModeLayout)
            .set({ layout: layout, revision: sql`${powerModeLayout.revision} + 1`, updatedAt: new Date() })
            .where(and(eq(powerModeLayout.id, DESKTOP_LAYOUT_ID), eq(powerModeLayout.revision, revision)))
            .returning({ revision: powerModeLayout.revision });
        return updated?.revision;
    }
    // Replace unavailable conversations with blank slots while preserving their geometry.
    private async resolveChats(layout: PowerModeLayout): Promise<PowerModeLayout> {
        const ids = layout.panels.flatMap((panel) => {
            return panel.chatId ? [panel.chatId] : [];
        });
        if (!ids.length) return layout;
        const chats = await this.db.select({ id: chat.id }).from(chat).where(inArray(chat.id, ids));
        const available = new Set(
            chats.map(({ id }) => {
                return id;
            }),
        );
        return {
            ...layout,
            panels: layout.panels.map((panel) => {
                return panel.chatId && !available.has(panel.chatId) ? { ...panel, chatId: null } : panel;
            }),
        };
    }
}
