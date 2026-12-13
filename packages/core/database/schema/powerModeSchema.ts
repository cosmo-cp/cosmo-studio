import { integer, jsonb, pgTable, timestamp } from 'drizzle-orm/pg-core';
import type { PowerModeLayout } from '../../types/power-mode';

export const powerModeLayout = pgTable('PowerModeLayout', {
    id: integer('id').primaryKey(),
    layout: jsonb('layout').$type<PowerModeLayout>().notNull(),
    revision: integer('revision').notNull(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
});
