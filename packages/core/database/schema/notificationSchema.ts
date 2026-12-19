import { boolean, pgTable, serial, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import type { NoticeKind } from '../../types/notifications';
import { chat } from './chatSchema';
import { task } from './taskSchema';
import { workflowRun } from './workflowSchema';

export const notification = pgTable('Notification', {
    id: serial('id').primaryKey(),
    transition: text('transition').unique().notNull(),
    kind: text('kind').$type<NoticeKind>().notNull(),
    attempt: text('attempt').notNull(),
    chatId: uuid('chatId').references(
        () => {
            return chat.id;
        },
        { onDelete: 'cascade' },
    ),
    taskId: uuid('taskId').references(
        () => {
            return task.id;
        },
        { onDelete: 'cascade' },
    ),
    runId: uuid('runId').references(
        () => {
            return workflowRun.id;
        },
        { onDelete: 'cascade' },
    ),
    pending: boolean('pending').notNull().default(false),
    read: boolean('read').notNull().default(false),
    created: timestamp('created').notNull().defaultNow(),
});
