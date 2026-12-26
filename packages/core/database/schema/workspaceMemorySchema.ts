import { relations, sql } from 'drizzle-orm';
import {
    bigint,
    check,
    foreignKey,
    index,
    integer,
    jsonb,
    pgEnum,
    pgTable,
    primaryKey,
    text,
    timestamp,
    unique,
    uniqueIndex,
    uuid,
} from 'drizzle-orm/pg-core';
import type { WorkspaceMemoryBody } from '../../types/workspace-memory';
import { workspace } from './workspaceSchema';

export const workspaceMemoryKindEnum = pgEnum('workspace_memory_kind', ['brief', 'knowledge', 'decision', 'handover']);

export const workspaceMemoryStatusEnum = pgEnum('workspace_memory_status', ['active', 'archived', 'superseded']);

export const workspaceMemoryOriginEnum = pgEnum('workspace_memory_origin', ['manual', 'assisted']);

export const workspaceMemorySourceKindEnum = pgEnum('workspace_memory_source_kind', ['chat_message', 'task', 'manual']);

export const workspaceMemoryOperationEnum = pgEnum('workspace_memory_operation', [
    'create',
    'edit',
    'replace',
    'archive',
    'restore',
    'delete',
    'clear',
    'relocate',
    'unregister',
]);

export const workspaceMemoryState = pgTable(
    'WorkspaceMemoryState',
    {
        workspaceId: uuid('workspaceId')
            .primaryKey()
            .notNull()
            .references(
                () => {
                    return workspace.id;
                },
                { onDelete: 'cascade' },
            ),
        organizationId: uuid('organizationId'),
        userId: uuid('userId'),
        revision: bigint('revision', { mode: 'number' }).notNull().default(0),
        nextSequence: bigint('nextSequence', { mode: 'number' }).notNull().default(1),
        epoch: uuid('epoch').notNull(),
        createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp('updatedAt', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => {
        return {
            revisionSafeCheck: check(
                'wm_state_revision_safe_check',
                sql`${table.revision} >= 0 AND ${table.revision} <= 9007199254740991`,
            ),
            nextSequenceSafeCheck: check(
                'wm_state_next_sequence_safe_check',
                sql`${table.nextSequence} >= 1 AND ${table.nextSequence} <= 9007199254740991`,
            ),
            organizationIdIdx: index('wm_state_organization_id_idx').on(table.organizationId),
        };
    },
);

export const workspaceMemoryEntry = pgTable(
    'WorkspaceMemoryEntry',
    {
        workspaceId: uuid('workspaceId')
            .notNull()
            .references(
                () => {
                    return workspaceMemoryState.workspaceId;
                },
                { onDelete: 'cascade' },
            ),
        id: uuid('id').notNull(),
        organizationId: uuid('organizationId'),
        userId: uuid('userId'),
        kind: workspaceMemoryKindEnum('kind').notNull(),
        status: workspaceMemoryStatusEnum('status').notNull().default('active'),
        title: text('title').notNull(),
        body: jsonb('body').$type<WorkspaceMemoryBody>().notNull(),
        searchText: text('searchText').notNull().default(''),
        origin: workspaceMemoryOriginEnum('origin').notNull().default('manual'),
        version: integer('version').notNull().default(1),
        sequence: bigint('sequence', { mode: 'number' }).notNull(),
        successorId: uuid('successorId'),
        createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp('updatedAt', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => {
        return {
            pk: primaryKey({ name: 'wm_entry_pk', columns: [table.workspaceId, table.id] }),
            workspaceSequenceUnique: unique('wm_entry_workspace_sequence_unique').on(table.workspaceId, table.sequence),
            oneActiveBriefIdx: uniqueIndex('wm_entry_one_active_brief_idx')
                .on(table.workspaceId)
                .where(sql`${table.kind} = 'brief' AND ${table.status} = 'active'`),
            successorFk: foreignKey({
                name: 'wm_entry_successor_fk',
                columns: [table.workspaceId, table.successorId],
                foreignColumns: [table.workspaceId, table.id],
            }).onDelete('restrict'),
            wsStatusKindSeqIdx: index('wm_entry_ws_status_kind_seq_idx').on(
                table.workspaceId,
                table.status,
                table.kind,
                table.sequence.desc(),
                table.id.desc(),
            ),
            wsSeqIdx: index('wm_entry_ws_seq_idx').on(table.workspaceId, table.sequence.desc(), table.id.desc()),
            successorIdx: index('wm_entry_successor_idx').on(table.workspaceId, table.successorId),
            organizationIdIdx: index('wm_entry_organization_id_idx').on(table.organizationId),
            versionPositiveCheck: check('wm_entry_version_positive_check', sql`${table.version} >= 1`),
            sequenceSafeCheck: check(
                'wm_entry_sequence_safe_check',
                sql`${table.sequence} >= 1 AND ${table.sequence} <= 9007199254740991`,
            ),
            noSelfSuccessorCheck: check(
                'wm_entry_no_self_successor_check',
                sql`${table.successorId} IS NULL OR ${table.successorId} <> ${table.id}`,
            ),
            supersededDecisionOnlyCheck: check(
                'wm_entry_superseded_decision_only_check',
                sql`${table.status} <> 'superseded' OR ${table.kind} = 'decision'`,
            ),
            successorOnlySupersededDecisionCheck: check(
                'wm_entry_successor_only_superseded_decision_check',
                sql`${table.successorId} IS NULL OR (${table.status} = 'superseded' AND ${table.kind} = 'decision')`,
            ),
            titleBoundsCheck: check(
                'wm_entry_title_bounds_check',
                sql`char_length(btrim(${table.title})) > 0 AND char_length(${table.title}) <= 160`,
            ),
        };
    },
);

export const workspaceMemorySource = pgTable(
    'WorkspaceMemorySource',
    {
        workspaceId: uuid('workspaceId').notNull(),
        entryId: uuid('entryId').notNull(),
        ordinal: integer('ordinal').notNull(),
        kind: workspaceMemorySourceKindEnum('kind').notNull(),
        chatId: uuid('chatId'),
        messageId: uuid('messageId'),
        taskId: uuid('taskId'),
        registrationEpoch: uuid('registrationEpoch').notNull(),
        capturedAt: timestamp('capturedAt', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => {
        return {
            pk: primaryKey({ name: 'wm_source_pk', columns: [table.workspaceId, table.entryId, table.ordinal] }),
            entryFk: foreignKey({
                name: 'wm_source_entry_fk',
                columns: [table.workspaceId, table.entryId],
                foreignColumns: [workspaceMemoryEntry.workspaceId, workspaceMemoryEntry.id],
            }).onDelete('cascade'),
            ordinalRangeCheck: check(
                'wm_source_ordinal_range_check',
                sql`${table.ordinal} >= 0 AND ${table.ordinal} <= 31`,
            ),
            identifierCombinationCheck: check(
                'wm_source_identifier_combo_check',
                sql`(${table.kind} = 'chat_message' AND ${table.chatId} IS NOT NULL AND ${table.messageId} IS NOT NULL AND ${table.taskId} IS NULL) OR (${table.kind} = 'task' AND ${table.taskId} IS NOT NULL AND ${table.chatId} IS NULL AND ${table.messageId} IS NULL) OR (${table.kind} = 'manual' AND ${table.chatId} IS NULL AND ${table.messageId} IS NULL AND ${table.taskId} IS NULL)`,
            ),
            wsEntryIdx: index('wm_source_ws_entry_idx').on(table.workspaceId, table.entryId),
            chatIdIdx: index('wm_source_chat_id_idx').on(table.chatId),
            messageIdIdx: index('wm_source_message_id_idx').on(table.messageId),
            taskIdIdx: index('wm_source_task_id_idx').on(table.taskId),
        };
    },
);

export const workspaceMemoryReceipt = pgTable(
    'WorkspaceMemoryReceipt',
    {
        workspaceId: uuid('workspaceId')
            .notNull()
            .references(
                () => {
                    return workspaceMemoryState.workspaceId;
                },
                { onDelete: 'cascade' },
            ),
        epoch: uuid('epoch').notNull(),
        requestId: uuid('requestId').notNull(),
        operation: workspaceMemoryOperationEnum('operation').notNull(),
        requestDigest: text('requestDigest').notNull(),
        resultId: uuid('resultId'),
        resultVersion: integer('resultVersion'),
        resultRevision: bigint('resultRevision', { mode: 'number' }).notNull(),
        createdAt: timestamp('createdAt', { withTimezone: true }).notNull().defaultNow(),
        expiresAt: timestamp('expiresAt', { withTimezone: true }).notNull(),
    },
    (table) => {
        return {
            pk: primaryKey({ name: 'wm_receipt_pk', columns: [table.workspaceId, table.requestId] }),
            expiresAtIdx: index('wm_receipt_expires_at_idx').on(table.expiresAt),
            resultRevisionSafeCheck: check(
                'wm_receipt_result_revision_safe_check',
                sql`${table.resultRevision} >= 0 AND ${table.resultRevision} <= 9007199254740991`,
            ),
            resultVersionPositiveCheck: check(
                'wm_receipt_result_version_positive_check',
                sql`${table.resultVersion} IS NULL OR ${table.resultVersion} >= 1`,
            ),
            requestDigestLengthCheck: check(
                'wm_receipt_request_digest_length_check',
                sql`char_length(${table.requestDigest}) = 64`,
            ),
        };
    },
);

export const workspaceMemoryStateRelations = relations(workspaceMemoryState, ({ one, many }) => {
    return {
        workspace: one(workspace, {
            fields: [workspaceMemoryState.workspaceId],
            references: [workspace.id],
        }),
        entries: many(workspaceMemoryEntry),
        receipts: many(workspaceMemoryReceipt),
    };
});

export const workspaceMemoryEntryRelations = relations(workspaceMemoryEntry, ({ one, many }) => {
    return {
        state: one(workspaceMemoryState, {
            fields: [workspaceMemoryEntry.workspaceId],
            references: [workspaceMemoryState.workspaceId],
        }),
        sources: many(workspaceMemorySource),
    };
});

export const workspaceMemorySourceRelations = relations(workspaceMemorySource, ({ one }) => {
    return {
        entry: one(workspaceMemoryEntry, {
            fields: [workspaceMemorySource.workspaceId, workspaceMemorySource.entryId],
            references: [workspaceMemoryEntry.workspaceId, workspaceMemoryEntry.id],
        }),
    };
});

export const workspaceMemoryReceiptRelations = relations(workspaceMemoryReceipt, ({ one }) => {
    return {
        state: one(workspaceMemoryState, {
            fields: [workspaceMemoryReceipt.workspaceId],
            references: [workspaceMemoryState.workspaceId],
        }),
    };
});
