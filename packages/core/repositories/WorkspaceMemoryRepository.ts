import { and, asc, desc, eq, ilike, inArray, lt, or, sql, type SQL } from 'drizzle-orm';
import { inject, injectable } from 'inversify';
import { DatabaseManager } from '../database/DatabaseManager';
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
import {
    WORKSPACE_MEMORY_PAGE_DEFAULT_LIMIT,
    WORKSPACE_MEMORY_PAGE_MAX_LIMIT,
    WorkspaceMemoryError,
    type WorkspaceMemoryBody,
    type WorkspaceMemoryClearInput,
    type WorkspaceMemoryCommitResult,
    type WorkspaceMemoryDetail,
    type WorkspaceMemoryKind,
    type WorkspaceMemoryListInput,
    type WorkspaceMemoryListResult,
    type WorkspaceMemoryOperation,
    type WorkspaceMemoryOrigin,
    type WorkspaceMemoryOverview,
    type WorkspaceMemoryResolvedSource,
    type WorkspaceMemorySourceInput,
    type WorkspaceMemorySourceReference,
    type WorkspaceMemoryStatus,
    type WorkspaceMemorySummary,
    type WorkspaceSnapshot,
} from '../types/workspace-memory';
import { CORETYPES } from '../types/types';
import {
    classifyWorkspaceSnapshot,
    computeCanonicalDigest,
    decodeMemoryCursor,
    encodeMemoryCursor,
    escapeLikePattern,
} from '../services/workspace-memory/validation';
import { isValidUuid } from '../utils/uuid';
import {
    countMemoryEntries,
    ensureAndLockMemoryState,
    generateNextEpoch,
    getPgConstraintName,
    getPgErrorCode,
    incrementSafeCounter,
    insertMutationReceipt,
    lockMemoryStateRow,
    lockWorkspaceRow,
    pruneExpiredReceiptsBatch,
    resolveEffectiveEpoch,
    type CoreDbOrTx,
    type CoreTx,
} from './workspaceMemoryTransactions';

type EntryRow = typeof workspaceMemoryEntry.$inferSelect;
type SourceRow = typeof workspaceMemorySource.$inferSelect;

export interface RepoCreateEntryInput {
    workspaceId: string;
    requestId: string;
    entryId: string;
    kind: WorkspaceMemoryKind;
    title: string;
    body: WorkspaceMemoryBody;
    searchText: string;
    origin: WorkspaceMemoryOrigin;
    sources: WorkspaceMemorySourceInput[];
    confirmUnassignedSource: boolean;
    requestDigest: string;
}

export interface RepoEditEntryInput {
    workspaceId: string;
    requestId: string;
    entryId: string;
    expectedVersion: number;
    title: string;
    body: WorkspaceMemoryBody;
    searchText: string;
    requestDigest: string;
}

export interface RepoReplaceDecisionInput {
    workspaceId: string;
    requestId: string;
    entryId: string;
    expectedVersion: number;
    successorId: string;
    title: string;
    body: WorkspaceMemoryBody;
    searchText: string;
    sources: WorkspaceMemorySourceInput[];
    confirmUnassignedSource: boolean;
    requestDigest: string;
}

export interface RepoTransitionEntryInput {
    workspaceId: string;
    requestId: string;
    entryId: string;
    expectedVersion: number;
    requestDigest: string;
}

export interface RepoClearCollectionInput extends WorkspaceMemoryClearInput {
    requestDigest: string;
}

function toSummary(row: EntryRow): WorkspaceMemorySummary {
    return {
        id: row.id,
        kind: row.kind,
        status: row.status,
        title: row.title,
        origin: row.origin,
        version: row.version,
        sequence: row.sequence,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };
}

function mapConstraintError(error: unknown): never {
    if (error instanceof WorkspaceMemoryError) {
        throw error;
    }
    const code = getPgErrorCode(error);
    const constraint = getPgConstraintName(error);
    if (code === '23505') {
        if (constraint === 'wm_entry_one_active_brief_idx') {
            throw new WorkspaceMemoryError('CONFLICT', 'Only one active brief is allowed per workspace.', {
                reason: 'active_brief_exists',
                cause: error,
            });
        }
        throw new WorkspaceMemoryError('CONFLICT', 'A conflicting workspace memory record already exists.', {
            cause: error,
        });
    }
    if (code === '23503' || code === '40001' || code === '40P01') {
        throw new WorkspaceMemoryError('CONFLICT', 'Workspace memory changed concurrently. Reload and retry.', {
            retryable: code !== '23503',
            cause: error,
        });
    }
    throw error;
}

@injectable()
export class WorkspaceMemoryRepository {
    private db;

    constructor(@inject(CORETYPES.DatabaseManager) databaseManager: DatabaseManager) {
        this.db = databaseManager.getInstance();
    }

    /**
     * Reads the current workspace memory state without lazily inserting a row.
     */
    public async getState(
        workspaceId: string,
    ): Promise<{ workspaceId: string; revision: number; epoch: string; nextSequence: number } | undefined> {
        if (!isValidUuid(workspaceId)) {
            return undefined;
        }
        const [row] = await this.db
            .select({
                id: workspace.id,
                revision: workspaceMemoryState.revision,
                epoch: workspaceMemoryState.epoch,
                nextSequence: workspaceMemoryState.nextSequence,
            })
            .from(workspace)
            .leftJoin(workspaceMemoryState, eq(workspace.id, workspaceMemoryState.workspaceId))
            .where(eq(workspace.id, workspaceId))
            .limit(1);
        if (!row) {
            return undefined;
        }
        return {
            workspaceId: row.id,
            revision: row.revision ?? 0,
            epoch: row.epoch ?? row.id,
            nextSequence: row.nextSequence ?? 1,
        };
    }

    /**
     * Returns a consistent workspace overview snapshot containing brief, latest handover, and five recent decisions.
     */
    public async getOverview(workspaceId: string): Promise<WorkspaceMemoryOverview | undefined> {
        if (!isValidUuid(workspaceId)) {
            return undefined;
        }
        return this.db.transaction(async (tx) => {
            const [wsRow] = await tx
                .select({
                    id: workspace.id,
                    revision: workspaceMemoryState.revision,
                    epoch: workspaceMemoryState.epoch,
                })
                .from(workspace)
                .leftJoin(workspaceMemoryState, eq(workspace.id, workspaceMemoryState.workspaceId))
                .where(eq(workspace.id, workspaceId))
                .limit(1);

            if (!wsRow) {
                return undefined;
            }

            const [briefRow] = await tx
                .select()
                .from(workspaceMemoryEntry)
                .where(
                    and(
                        eq(workspaceMemoryEntry.workspaceId, workspaceId),
                        eq(workspaceMemoryEntry.kind, 'brief'),
                        eq(workspaceMemoryEntry.status, 'active'),
                    ),
                )
                .limit(1);

            const [handoverRow] = await tx
                .select()
                .from(workspaceMemoryEntry)
                .where(
                    and(
                        eq(workspaceMemoryEntry.workspaceId, workspaceId),
                        eq(workspaceMemoryEntry.kind, 'handover'),
                        eq(workspaceMemoryEntry.status, 'active'),
                    ),
                )
                .orderBy(desc(workspaceMemoryEntry.sequence), desc(workspaceMemoryEntry.id))
                .limit(1);

            const decisionRows = await tx
                .select()
                .from(workspaceMemoryEntry)
                .where(
                    and(
                        eq(workspaceMemoryEntry.workspaceId, workspaceId),
                        eq(workspaceMemoryEntry.kind, 'decision'),
                        eq(workspaceMemoryEntry.status, 'active'),
                    ),
                )
                .orderBy(desc(workspaceMemoryEntry.sequence), desc(workspaceMemoryEntry.id))
                .limit(5);

            const entryCount = await countMemoryEntries(tx, workspaceId);

            return {
                revision: wsRow.revision ?? 0,
                epoch: wsRow.epoch ?? wsRow.id,
                activeBrief: briefRow ? toSummary(briefRow) : null,
                latestHandover: handoverRow ? toSummary(handoverRow) : null,
                recentDecisions: decisionRows.map(toSummary),
                entryCount: entryCount,
            };
        });
    }

    /**
     * Lists scoped workspace memory summaries with literal substring search and revision-bound keyset pagination.
     */
    public async list(input: WorkspaceMemoryListInput): Promise<WorkspaceMemoryListResult | undefined> {
        if (!isValidUuid(input.workspaceId)) {
            return undefined;
        }
        const limit = Math.min(
            Math.max(input.limit ?? WORKSPACE_MEMORY_PAGE_DEFAULT_LIMIT, 1),
            WORKSPACE_MEMORY_PAGE_MAX_LIMIT,
        );

        return this.db.transaction(async (tx) => {
            const [wsRow] = await tx
                .select({
                    id: workspace.id,
                    revision: workspaceMemoryState.revision,
                })
                .from(workspace)
                .leftJoin(workspaceMemoryState, eq(workspace.id, workspaceMemoryState.workspaceId))
                .where(eq(workspace.id, input.workspaceId))
                .limit(1);

            if (!wsRow) {
                return undefined;
            }

            const revision = wsRow.revision ?? 0;
            const filterKind = input.kind ?? null;
            const filterStatus = input.status ?? null;
            const filterQuery = input.query ?? null;

            const conditions: SQL[] = [eq(workspaceMemoryEntry.workspaceId, input.workspaceId)];

            if (filterKind) {
                conditions.push(eq(workspaceMemoryEntry.kind, filterKind));
            }
            if (filterStatus) {
                conditions.push(eq(workspaceMemoryEntry.status, filterStatus));
            }
            if (filterQuery) {
                const pattern = `%${escapeLikePattern(filterQuery)}%`;
                const searchCondition = or(
                    ilike(workspaceMemoryEntry.title, pattern),
                    ilike(workspaceMemoryEntry.searchText, pattern),
                );
                if (searchCondition) {
                    conditions.push(searchCondition);
                }
            }

            if (input.cursor) {
                const decoded = decodeMemoryCursor(input.cursor, {
                    workspaceId: input.workspaceId,
                    kind: filterKind,
                    status: filterStatus,
                    query: filterQuery,
                    revision: revision,
                });
                const cursorCondition = or(
                    lt(workspaceMemoryEntry.sequence, decoded.sequence),
                    and(eq(workspaceMemoryEntry.sequence, decoded.sequence), lt(workspaceMemoryEntry.id, decoded.id)),
                );
                if (cursorCondition) {
                    conditions.push(cursorCondition);
                }
            }

            const rows = await tx
                .select()
                .from(workspaceMemoryEntry)
                .where(and(...conditions))
                .orderBy(desc(workspaceMemoryEntry.sequence), desc(workspaceMemoryEntry.id))
                .limit(limit + 1);

            const hasMore = rows.length > limit;
            const pageRows = hasMore ? rows.slice(0, limit) : rows;
            const last = pageRows[pageRows.length - 1];

            return {
                revision: revision,
                items: pageRows.map(toSummary),
                ...(hasMore && last
                    ? {
                          nextCursor: encodeMemoryCursor({
                              workspaceId: input.workspaceId,
                              kind: filterKind,
                              status: filterStatus,
                              query: filterQuery,
                              revision: revision,
                              sequence: last.sequence,
                              id: last.id,
                          }),
                      }
                    : {}),
            };
        });
    }

    /**
     * Fetches a single scoped entry with re-resolved source availability checks.
     */
    public async getDetail(
        workspaceId: string,
        entryId: string,
    ): Promise<{ revision: number; entry: WorkspaceMemoryDetail } | undefined> {
        if (!isValidUuid(workspaceId) || !isValidUuid(entryId)) {
            return undefined;
        }

        return this.db.transaction(async (tx) => {
            const [wsRow] = await tx
                .select({
                    id: workspace.id,
                    revision: workspaceMemoryState.revision,
                    epoch: workspaceMemoryState.epoch,
                })
                .from(workspace)
                .leftJoin(workspaceMemoryState, eq(workspace.id, workspaceMemoryState.workspaceId))
                .where(eq(workspace.id, workspaceId))
                .limit(1);

            if (!wsRow) {
                return undefined;
            }

            const [entryRow] = await tx
                .select()
                .from(workspaceMemoryEntry)
                .where(and(eq(workspaceMemoryEntry.workspaceId, workspaceId), eq(workspaceMemoryEntry.id, entryId)))
                .limit(1);

            if (!entryRow) {
                return undefined;
            }

            const sourceRows = await tx
                .select()
                .from(workspaceMemorySource)
                .where(
                    and(eq(workspaceMemorySource.workspaceId, workspaceId), eq(workspaceMemorySource.entryId, entryId)),
                )
                .orderBy(asc(workspaceMemorySource.ordinal));

            const currentEpoch = wsRow.epoch ?? wsRow.id;
            const resolvedSources = await this.resolveSources(tx, workspaceId, currentEpoch, sourceRows);

            return {
                revision: wsRow.revision ?? 0,
                entry: {
                    ...toSummary(entryRow),
                    body: entryRow.body,
                    ...(entryRow.successorId ? { successorId: entryRow.successorId } : {}),
                    sources: resolvedSources,
                },
            };
        });
    }

    /**
     * Reads a bounded page of full entry details pinned to an expected revision for streaming Markdown exports.
     */
    public async listDetailsPage(input: {
        workspaceId: string;
        expectedRevision: number;
        cursor?: { sequence: number; id: string };
        limit: number;
    }): Promise<{ revision: number; items: WorkspaceMemoryDetail[]; nextCursor?: { sequence: number; id: string } }> {
        if (!isValidUuid(input.workspaceId)) {
            throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
        }

        const pageLimit = Math.min(Math.max(1, input.limit), WORKSPACE_MEMORY_PAGE_MAX_LIMIT);

        return this.db.transaction(async (tx) => {
            const [wsRow] = await tx
                .select({
                    id: workspace.id,
                    revision: workspaceMemoryState.revision,
                    epoch: workspaceMemoryState.epoch,
                })
                .from(workspace)
                .leftJoin(workspaceMemoryState, eq(workspace.id, workspaceMemoryState.workspaceId))
                .where(eq(workspace.id, input.workspaceId))
                .limit(1);

            if (!wsRow) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
            }

            const currentRevision = wsRow.revision ?? 0;
            if (currentRevision !== input.expectedRevision) {
                throw new WorkspaceMemoryError(
                    'CONFLICT',
                    'Workspace memory changed during export. Prepare a fresh export.',
                    { retryable: true, currentRevision: currentRevision },
                );
            }

            const conditions: SQL[] = [eq(workspaceMemoryEntry.workspaceId, input.workspaceId)];
            if (input.cursor) {
                conditions.push(
                    or(
                        lt(workspaceMemoryEntry.sequence, input.cursor.sequence),
                        and(
                            eq(workspaceMemoryEntry.sequence, input.cursor.sequence),
                            lt(workspaceMemoryEntry.id, input.cursor.id),
                        ),
                    ) as SQL,
                );
            }

            const entryRows = await tx
                .select()
                .from(workspaceMemoryEntry)
                .where(and(...conditions))
                .orderBy(desc(workspaceMemoryEntry.sequence), desc(workspaceMemoryEntry.id))
                .limit(pageLimit + 1);

            const hasMore = entryRows.length > pageLimit;
            const pageRows = hasMore ? entryRows.slice(0, pageLimit) : entryRows;
            const currentEpoch = wsRow.epoch ?? wsRow.id;
            const entryIds = pageRows.map((row) => {
                return row.id;
            });

            const sourcesByEntryId = new Map<string, SourceRow[]>();
            if (entryIds.length > 0) {
                const sourceRows = await tx
                    .select()
                    .from(workspaceMemorySource)
                    .where(
                        and(
                            eq(workspaceMemorySource.workspaceId, input.workspaceId),
                            inArray(workspaceMemorySource.entryId, entryIds),
                        ),
                    )
                    .orderBy(asc(workspaceMemorySource.entryId), asc(workspaceMemorySource.ordinal));

                for (const src of sourceRows) {
                    const list = sourcesByEntryId.get(src.entryId) ?? [];
                    list.push(src);
                    sourcesByEntryId.set(src.entryId, list);
                }
            }

            const items: WorkspaceMemoryDetail[] = [];
            for (const row of pageRows) {
                const resolvedSources = await this.resolveSources(
                    tx,
                    input.workspaceId,
                    currentEpoch,
                    sourcesByEntryId.get(row.id) ?? [],
                );
                items.push({
                    ...toSummary(row),
                    body: row.body,
                    ...(row.successorId ? { successorId: row.successorId } : {}),
                    sources: resolvedSources,
                });
            }

            const last = pageRows[pageRows.length - 1];
            return {
                revision: currentRevision,
                items: items,
                ...(hasMore && last ? { nextCursor: { sequence: last.sequence, id: last.id } } : {}),
            };
        });
    }

    /**
     * Reads all active entries (or explicitly referenced IDs) within a workspace for deterministic context selection.
     */
    public async listDetailsForContext(
        workspaceId: string,
        entryIds?: string[],
    ): Promise<{ revision: number; epoch: string; entries: WorkspaceMemoryDetail[] } | undefined> {
        if (!isValidUuid(workspaceId)) {
            return undefined;
        }
        return this.db.transaction(async (tx) => {
            const [wsRow] = await tx
                .select({
                    id: workspace.id,
                    revision: workspaceMemoryState.revision,
                    epoch: workspaceMemoryState.epoch,
                })
                .from(workspace)
                .leftJoin(workspaceMemoryState, eq(workspace.id, workspaceMemoryState.workspaceId))
                .where(eq(workspace.id, workspaceId))
                .limit(1);

            if (!wsRow) {
                return undefined;
            }

            const conditions: SQL[] = [eq(workspaceMemoryEntry.workspaceId, workspaceId)];
            if (entryIds !== undefined) {
                const validIds = entryIds.filter((id) => {
                    return isValidUuid(id);
                });
                if (validIds.length === 0) {
                    return {
                        revision: wsRow.revision ?? 0,
                        epoch: wsRow.epoch ?? wsRow.id,
                        entries: [],
                    };
                }
                conditions.push(inArray(workspaceMemoryEntry.id, validIds));
            } else {
                conditions.push(eq(workspaceMemoryEntry.status, 'active'));
            }

            const rows = await tx
                .select()
                .from(workspaceMemoryEntry)
                .where(and(...conditions))
                .orderBy(desc(workspaceMemoryEntry.sequence), desc(workspaceMemoryEntry.id));

            return {
                revision: wsRow.revision ?? 0,
                epoch: wsRow.epoch ?? wsRow.id,
                entries: rows.map((row): WorkspaceMemoryDetail => {
                    return {
                        ...toSummary(row),
                        body: row.body,
                        ...(row.successorId ? { successorId: row.successorId } : {}),
                        sources: [],
                    };
                }),
            };
        });
    }

    /**
     * Reads a persisted user or visible assistant message for capture without exposing reasoning or attachments.
     */
    public async getMessageForCapture(
        chatId: string,
        messageId: string,
    ): Promise<
        | {
              id: string;
              chatId: string;
              role: 'user' | 'assistant' | 'system' | null;
              text: string;
              workspaceSnapshot: WorkspaceSnapshot | null;
              chatWorkspaceId: string | null;
              createdAt: string;
          }
        | undefined
    > {
        if (!isValidUuid(chatId) || !isValidUuid(messageId)) {
            return undefined;
        }
        const [row] = await this.db
            .select({
                id: message.id,
                chatId: message.chatId,
                role: message.role,
                text: message.text,
                workspaceSnapshot: message.workspaceSnapshot,
                chatWorkspaceId: chat.workspaceId,
                createdAt: message.createdAt,
            })
            .from(message)
            .innerJoin(chat, eq(message.chatId, chat.id))
            .where(and(eq(message.chatId, chatId), eq(message.id, messageId)))
            .limit(1);

        if (!row) {
            return undefined;
        }
        return {
            id: row.id,
            chatId: row.chatId,
            role: row.role,
            text: row.text ?? '',
            workspaceSnapshot: row.workspaceSnapshot ?? null,
            chatWorkspaceId: row.chatWorkspaceId ?? null,
            createdAt: row.createdAt.toISOString(),
        };
    }

    /**
     * Reads live task status counts scoped to a workspace so overview can report attention indicators cleanly.
     */
    public async getTaskAttentionCounts(workspaceId: string): Promise<{
        total: number;
        pending: number;
        running: number;
        failed: number;
        blocked: number;
    }> {
        if (!isValidUuid(workspaceId)) {
            return { total: 0, pending: 0, running: 0, failed: 0, blocked: 0 };
        }
        const rows = await this.db
            .select({
                status: task.status,
                count: sql<number>`count(*)::int`,
            })
            .from(task)
            .where(eq(task.workspaceId, workspaceId))
            .groupBy(task.status);

        const result = { total: 0, pending: 0, running: 0, failed: 0, blocked: 0 };
        for (const row of rows) {
            result.total += row.count;
            if (row.status === 'not_started') result.pending += row.count;
            else if (row.status === 'in_progress') result.running += row.count;
            else if (row.status === 'failed' || row.status === 'cancelled') result.failed += row.count;
        }
        return result;
    }

    /**
     * Finds the highest-sequence active handover excluding a specific entry so delete/archive previews stay accurate.
     */
    public async getNextLatestHandover(
        workspaceId: string,
        excludeEntryId: string,
    ): Promise<WorkspaceMemorySummary | null> {
        if (!isValidUuid(workspaceId) || !isValidUuid(excludeEntryId)) {
            return null;
        }
        const rows = await this.db
            .select()
            .from(workspaceMemoryEntry)
            .where(
                and(
                    eq(workspaceMemoryEntry.workspaceId, workspaceId),
                    eq(workspaceMemoryEntry.kind, 'handover'),
                    eq(workspaceMemoryEntry.status, 'active'),
                ),
            )
            .orderBy(desc(workspaceMemoryEntry.sequence), desc(workspaceMemoryEntry.id))
            .limit(2);

        const next = rows.find((row) => {
            return row.id !== excludeEntryId;
        });
        return next ? toSummary(next) : null;
    }

    /**
     * Lists entries referencing a chat ID so chat deletion flows can warn users without cascading memory loss.
     */
    public async findSourceReferencesByChatId(chatId: string): Promise<WorkspaceMemorySourceReference[]> {
        if (!isValidUuid(chatId)) {
            return [];
        }
        const rows = await this.db
            .select({
                workspaceId: workspaceMemorySource.workspaceId,
                entryId: workspaceMemorySource.entryId,
                ordinal: workspaceMemorySource.ordinal,
                kind: workspaceMemoryEntry.kind,
                title: workspaceMemoryEntry.title,
                status: workspaceMemoryEntry.status,
            })
            .from(workspaceMemorySource)
            .innerJoin(
                workspaceMemoryEntry,
                and(
                    eq(workspaceMemorySource.workspaceId, workspaceMemoryEntry.workspaceId),
                    eq(workspaceMemorySource.entryId, workspaceMemoryEntry.id),
                ),
            )
            .where(eq(workspaceMemorySource.chatId, chatId))
            .orderBy(asc(workspaceMemorySource.workspaceId), asc(workspaceMemorySource.entryId));
        return rows;
    }

    /**
     * Lists entries referencing a message ID so callers can inspect provenance impact before message deletion.
     */
    public async findSourceReferencesByMessageId(messageId: string): Promise<WorkspaceMemorySourceReference[]> {
        if (!isValidUuid(messageId)) {
            return [];
        }
        const rows = await this.db
            .select({
                workspaceId: workspaceMemorySource.workspaceId,
                entryId: workspaceMemorySource.entryId,
                ordinal: workspaceMemorySource.ordinal,
                kind: workspaceMemoryEntry.kind,
                title: workspaceMemoryEntry.title,
                status: workspaceMemoryEntry.status,
            })
            .from(workspaceMemorySource)
            .innerJoin(
                workspaceMemoryEntry,
                and(
                    eq(workspaceMemorySource.workspaceId, workspaceMemoryEntry.workspaceId),
                    eq(workspaceMemorySource.entryId, workspaceMemoryEntry.id),
                ),
            )
            .where(eq(workspaceMemorySource.messageId, messageId))
            .orderBy(asc(workspaceMemorySource.workspaceId), asc(workspaceMemorySource.entryId));
        return rows;
    }

    /**
     * Resolves a single candidate message source inside a read or locked transaction to enforce provenance isolation.
     */
    public async resolveSourcesForCapture(
        dbOrTx: CoreDbOrTx,
        workspaceId: string,
        currentEpoch: string,
        sources: WorkspaceMemorySourceInput[],
        confirmUnassignedSource: boolean,
    ): Promise<void> {
        for (const source of sources) {
            if (source.kind === 'manual') {
                continue;
            }
            if (source.kind === 'task') {
                const [taskRow] = await dbOrTx
                    .select({ id: task.id, workspaceId: task.workspaceId })
                    .from(task)
                    .where(eq(task.id, source.taskId as string))
                    .limit(1);
                if (!taskRow || taskRow.workspaceId !== workspaceId) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Referenced task is unavailable in this workspace.');
                }
                continue;
            }

            const [msgRow] = await dbOrTx
                .select({
                    id: message.id,
                    chatId: message.chatId,
                    workspaceSnapshot: message.workspaceSnapshot,
                    chatWorkspaceId: chat.workspaceId,
                })
                .from(message)
                .innerJoin(chat, eq(message.chatId, chat.id))
                .where(and(eq(message.id, source.messageId as string), eq(message.chatId, source.chatId as string)))
                .limit(1);

            if (!msgRow) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Referenced message is unavailable.');
            }

            const classification = classifyWorkspaceSnapshot(msgRow.workspaceSnapshot);
            if (classification === 'legacy' || classification === 'uncertain') {
                throw new WorkspaceMemoryError(
                    'SOURCE_UNCERTAIN',
                    'Message workspace provenance is uncertain. Create a manual entry instead.',
                );
            }

            if (classification === 'unassigned') {
                if (msgRow.chatWorkspaceId !== null && msgRow.chatWorkspaceId !== workspaceId) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Referenced message belongs to another workspace.');
                }
                if (!confirmUnassignedSource) {
                    throw new WorkspaceMemoryError(
                        'REVIEW_REQUIRED',
                        'Capturing an unassigned message requires explicit target confirmation.',
                        { reason: 'unassigned_target' },
                    );
                }
                continue;
            }

            const snapshot = msgRow.workspaceSnapshot as WorkspaceSnapshot;
            if (snapshot.registrationId !== workspaceId) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Referenced message belongs to another workspace.');
            }
            if (snapshot.registrationEpoch !== currentEpoch) {
                throw new WorkspaceMemoryError(
                    'SOURCE_UNCERTAIN',
                    'Message was captured before the workspace registration changed. Create a manual entry instead.',
                    { reason: 'epoch_mismatch' },
                );
            }
            if (msgRow.chatWorkspaceId !== workspaceId) {
                throw new WorkspaceMemoryError(
                    'SOURCE_UNCERTAIN',
                    'Conversation is no longer linked to this workspace. Create a manual entry instead.',
                    { reason: 'reassigned' },
                );
            }
        }
    }

    /**
     * Inserts a new active entry, its validated sources, state updates, and idempotency receipt atomically.
     */
    public async createEntry(input: RepoCreateEntryInput): Promise<WorkspaceMemoryCommitResult> {
        try {
            return await this.db.transaction(async (tx) => {
                const now = new Date();
                const ws = await lockWorkspaceRow(tx, input.workspaceId);
                if (!ws) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                }

                const existingState = await lockMemoryStateRow(tx, input.workspaceId);
                const replay = await this.checkReceipt(
                    tx,
                    input.workspaceId,
                    input.requestId,
                    'create',
                    input.requestDigest,
                    existingState?.revision ?? 0,
                    now,
                );
                if (replay) {
                    return replay;
                }

                const state = existingState ?? (await ensureAndLockMemoryState(tx, input.workspaceId, now));
                await this.resolveSourcesForCapture(
                    tx,
                    input.workspaceId,
                    state.epoch,
                    input.sources,
                    input.confirmUnassignedSource,
                );

                const [existingEntry] = await tx
                    .select({ id: workspaceMemoryEntry.id })
                    .from(workspaceMemoryEntry)
                    .where(
                        and(
                            eq(workspaceMemoryEntry.workspaceId, input.workspaceId),
                            eq(workspaceMemoryEntry.id, input.entryId),
                        ),
                    )
                    .limit(1);
                if (existingEntry) {
                    throw new WorkspaceMemoryError('CONFLICT', 'Entry ID already exists in this workspace.', {
                        currentRevision: state.revision,
                    });
                }

                if (input.kind === 'brief') {
                    const [activeBrief] = await tx
                        .select({ id: workspaceMemoryEntry.id })
                        .from(workspaceMemoryEntry)
                        .where(
                            and(
                                eq(workspaceMemoryEntry.workspaceId, input.workspaceId),
                                eq(workspaceMemoryEntry.kind, 'brief'),
                                eq(workspaceMemoryEntry.status, 'active'),
                            ),
                        )
                        .limit(1);
                    if (activeBrief) {
                        throw new WorkspaceMemoryError('CONFLICT', 'Only one active brief is allowed per workspace.', {
                            currentRevision: state.revision,
                            reason: 'active_brief_exists',
                        });
                    }
                }

                const sequence = state.nextSequence;
                const nextSequence = incrementSafeCounter(state.nextSequence, 'nextSequence');
                const nextRevision = incrementSafeCounter(state.revision, 'revision');

                await tx.insert(workspaceMemoryEntry).values({
                    workspaceId: input.workspaceId,
                    id: input.entryId,
                    kind: input.kind,
                    status: 'active',
                    title: input.title,
                    body: input.body,
                    searchText: input.searchText,
                    origin: input.origin,
                    version: 1,
                    sequence: sequence,
                    successorId: null,
                    createdAt: now,
                    updatedAt: now,
                });

                await this.insertSources(tx, input.workspaceId, input.entryId, state.epoch, input.sources, now);
                await this.updateStateCounters(tx, input.workspaceId, nextRevision, nextSequence, now);
                await pruneExpiredReceiptsBatch(tx, input.workspaceId, now);
                await insertMutationReceipt(tx, {
                    workspaceId: input.workspaceId,
                    epoch: state.epoch,
                    requestId: input.requestId,
                    operation: 'create',
                    requestDigest: input.requestDigest,
                    resultId: input.entryId,
                    resultVersion: 1,
                    resultRevision: nextRevision,
                    now: now,
                });

                return {
                    operation: 'create',
                    revision: nextRevision,
                    epoch: state.epoch,
                    entryId: input.entryId,
                    version: 1,
                    replayed: false,
                };
            });
        } catch (error) {
            mapConstraintError(error);
        }
    }

    /**
     * Conditionally edits title and body while preserving sequence, origin, and sources.
     */
    public async editEntry(input: RepoEditEntryInput): Promise<WorkspaceMemoryCommitResult> {
        try {
            return await this.db.transaction(async (tx) => {
                const now = new Date();
                const ws = await lockWorkspaceRow(tx, input.workspaceId);
                if (!ws) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                }
                const state = await lockMemoryStateRow(tx, input.workspaceId);
                const replay = await this.checkReceipt(
                    tx,
                    input.workspaceId,
                    input.requestId,
                    'edit',
                    input.requestDigest,
                    state?.revision ?? 0,
                    now,
                );
                if (replay) {
                    return replay;
                }
                if (!state) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                }

                const entry = await this.lockEntry(tx, input.workspaceId, input.entryId);
                if (!entry) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                }
                if (entry.status === 'superseded') {
                    throw new WorkspaceMemoryError('CONFLICT', 'Superseded entries cannot be edited.', {
                        currentRevision: state.revision,
                        reason: 'superseded',
                    });
                }
                if (entry.version !== input.expectedVersion) {
                    throw new WorkspaceMemoryError('CONFLICT', 'Memory entry changed. Reload and retry.', {
                        currentRevision: state.revision,
                        reason: 'version_mismatch',
                    });
                }

                const nextVersion = entry.version + 1;
                const nextRevision = incrementSafeCounter(state.revision, 'revision');

                await tx
                    .update(workspaceMemoryEntry)
                    .set({
                        title: input.title,
                        body: input.body,
                        searchText: input.searchText,
                        version: nextVersion,
                        updatedAt: now,
                    })
                    .where(
                        and(
                            eq(workspaceMemoryEntry.workspaceId, input.workspaceId),
                            eq(workspaceMemoryEntry.id, input.entryId),
                        ),
                    );

                await this.updateStateCounters(tx, input.workspaceId, nextRevision, state.nextSequence, now);
                await pruneExpiredReceiptsBatch(tx, input.workspaceId, now);
                await insertMutationReceipt(tx, {
                    workspaceId: input.workspaceId,
                    epoch: state.epoch,
                    requestId: input.requestId,
                    operation: 'edit',
                    requestDigest: input.requestDigest,
                    resultId: input.entryId,
                    resultVersion: nextVersion,
                    resultRevision: nextRevision,
                    now: now,
                });

                return {
                    operation: 'edit',
                    revision: nextRevision,
                    epoch: state.epoch,
                    entryId: input.entryId,
                    version: nextVersion,
                    replayed: false,
                };
            });
        } catch (error) {
            mapConstraintError(error);
        }
    }

    /**
     * Atomically inserts a successor decision and supersedes its active predecessor in one transaction.
     */
    public async replaceDecision(input: RepoReplaceDecisionInput): Promise<WorkspaceMemoryCommitResult> {
        if (input.entryId === input.successorId) {
            throw new WorkspaceMemoryError('INVALID_INPUT', 'A decision cannot replace itself.', {
                field: 'successorId',
            });
        }

        try {
            return await this.db.transaction(async (tx) => {
                const now = new Date();
                const ws = await lockWorkspaceRow(tx, input.workspaceId);
                if (!ws) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                }
                const state = await lockMemoryStateRow(tx, input.workspaceId);
                const replay = await this.checkReceipt(
                    tx,
                    input.workspaceId,
                    input.requestId,
                    'replace',
                    input.requestDigest,
                    state?.revision ?? 0,
                    now,
                );
                if (replay) {
                    return replay;
                }
                if (!state) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Decision is unavailable.');
                }

                // Lock affected IDs in deterministic ascending order to eliminate deadlock risk.
                const orderedIds = [input.entryId, input.successorId].sort();
                const lockedEntries = await tx
                    .select()
                    .from(workspaceMemoryEntry)
                    .where(
                        and(
                            eq(workspaceMemoryEntry.workspaceId, input.workspaceId),
                            inArray(workspaceMemoryEntry.id, orderedIds),
                        ),
                    )
                    .orderBy(asc(workspaceMemoryEntry.id))
                    .for('update');

                const predecessor = lockedEntries.find((row) => {
                    return row.id === input.entryId;
                });
                const collision = lockedEntries.find((row) => {
                    return row.id === input.successorId;
                });

                if (!predecessor) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Decision is unavailable.');
                }
                if (collision) {
                    throw new WorkspaceMemoryError('CONFLICT', 'Successor ID already exists in this workspace.', {
                        currentRevision: state.revision,
                    });
                }
                if (predecessor.kind !== 'decision') {
                    throw new WorkspaceMemoryError('INVALID_INPUT', 'Only decisions can be replaced.', {
                        field: 'entryId',
                    });
                }
                if (predecessor.status !== 'active') {
                    throw new WorkspaceMemoryError('CONFLICT', 'Only an active decision can be replaced.', {
                        currentRevision: state.revision,
                        reason: 'not_active',
                    });
                }
                if (predecessor.version !== input.expectedVersion) {
                    throw new WorkspaceMemoryError('CONFLICT', 'Decision changed. Reload and retry.', {
                        currentRevision: state.revision,
                        reason: 'version_mismatch',
                    });
                }

                await this.resolveSourcesForCapture(
                    tx,
                    input.workspaceId,
                    state.epoch,
                    input.sources,
                    input.confirmUnassignedSource,
                );

                const sequence = state.nextSequence;
                const nextSequence = incrementSafeCounter(state.nextSequence, 'nextSequence');
                const nextRevision = incrementSafeCounter(state.revision, 'revision');

                await tx.insert(workspaceMemoryEntry).values({
                    workspaceId: input.workspaceId,
                    id: input.successorId,
                    kind: 'decision',
                    status: 'active',
                    title: input.title,
                    body: input.body,
                    searchText: input.searchText,
                    origin: 'manual',
                    version: 1,
                    sequence: sequence,
                    successorId: null,
                    createdAt: now,
                    updatedAt: now,
                });

                await this.insertSources(tx, input.workspaceId, input.successorId, state.epoch, input.sources, now);

                await tx
                    .update(workspaceMemoryEntry)
                    .set({
                        status: 'superseded',
                        successorId: input.successorId,
                        version: predecessor.version + 1,
                        updatedAt: now,
                    })
                    .where(
                        and(
                            eq(workspaceMemoryEntry.workspaceId, input.workspaceId),
                            eq(workspaceMemoryEntry.id, input.entryId),
                        ),
                    );

                await this.updateStateCounters(tx, input.workspaceId, nextRevision, nextSequence, now);
                await pruneExpiredReceiptsBatch(tx, input.workspaceId, now);
                await insertMutationReceipt(tx, {
                    workspaceId: input.workspaceId,
                    epoch: state.epoch,
                    requestId: input.requestId,
                    operation: 'replace',
                    requestDigest: input.requestDigest,
                    resultId: input.successorId,
                    resultVersion: 1,
                    resultRevision: nextRevision,
                    now: now,
                });

                return {
                    operation: 'replace',
                    revision: nextRevision,
                    epoch: state.epoch,
                    entryId: input.successorId,
                    version: 1,
                    replayed: false,
                };
            });
        } catch (error) {
            mapConstraintError(error);
        }
    }

    /**
     * Archives an active entry under optimistic version control.
     */
    public async archiveEntry(input: RepoTransitionEntryInput): Promise<WorkspaceMemoryCommitResult> {
        return this.transitionEntryStatus(input, 'archive', 'active', 'archived');
    }

    /**
     * Restores an archived entry while preserving its original sequence and enforcing the one-active-brief invariant.
     */
    public async restoreEntry(input: RepoTransitionEntryInput): Promise<WorkspaceMemoryCommitResult> {
        return this.transitionEntryStatus(input, 'restore', 'archived', 'active');
    }

    /**
     * Deletes an entry after clearing any inbound predecessor links without reactivating superseded decisions.
     */
    public async deleteEntry(input: RepoTransitionEntryInput): Promise<WorkspaceMemoryCommitResult> {
        try {
            return await this.db.transaction(async (tx) => {
                const now = new Date();
                const ws = await lockWorkspaceRow(tx, input.workspaceId);
                if (!ws) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                }
                const state = await lockMemoryStateRow(tx, input.workspaceId);
                const replay = await this.checkReceipt(
                    tx,
                    input.workspaceId,
                    input.requestId,
                    'delete',
                    input.requestDigest,
                    state?.revision ?? 0,
                    now,
                );
                if (replay) {
                    return replay;
                }
                if (!state) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                }

                const entry = await this.lockEntry(tx, input.workspaceId, input.entryId);
                if (!entry) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                }
                if (entry.version !== input.expectedVersion) {
                    throw new WorkspaceMemoryError('CONFLICT', 'Memory entry changed. Reload and retry.', {
                        currentRevision: state.revision,
                        reason: 'version_mismatch',
                    });
                }

                // Explicitly clear inbound successor references while keeping predecessors superseded.
                await tx
                    .update(workspaceMemoryEntry)
                    .set({ successorId: null, updatedAt: now })
                    .where(
                        and(
                            eq(workspaceMemoryEntry.workspaceId, input.workspaceId),
                            eq(workspaceMemoryEntry.successorId, input.entryId),
                        ),
                    );

                await tx
                    .delete(workspaceMemoryEntry)
                    .where(
                        and(
                            eq(workspaceMemoryEntry.workspaceId, input.workspaceId),
                            eq(workspaceMemoryEntry.id, input.entryId),
                        ),
                    );

                const nextRevision = incrementSafeCounter(state.revision, 'revision');
                await this.updateStateCounters(tx, input.workspaceId, nextRevision, state.nextSequence, now);
                await pruneExpiredReceiptsBatch(tx, input.workspaceId, now);
                await insertMutationReceipt(tx, {
                    workspaceId: input.workspaceId,
                    epoch: state.epoch,
                    requestId: input.requestId,
                    operation: 'delete',
                    requestDigest: input.requestDigest,
                    resultId: input.entryId,
                    resultRevision: nextRevision,
                    now: now,
                });

                return {
                    operation: 'delete',
                    revision: nextRevision,
                    epoch: state.epoch,
                    entryId: input.entryId,
                    replayed: false,
                };
            });
        } catch (error) {
            mapConstraintError(error);
        }
    }

    /**
     * Removes all entries and prior receipts for a workspace, rotates its epoch, and writes the clear receipt.
     */
    public async clearCollection(input: RepoClearCollectionInput): Promise<WorkspaceMemoryCommitResult> {
        try {
            return await this.db.transaction(async (tx) => {
                const now = new Date();
                const ws = await lockWorkspaceRow(tx, input.workspaceId);
                if (!ws) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                }

                const existingState = await lockMemoryStateRow(tx, input.workspaceId);
                const currentRevision = existingState?.revision ?? 0;
                const currentEpoch = resolveEffectiveEpoch(input.workspaceId, existingState);

                const replay = await this.checkReceipt(
                    tx,
                    input.workspaceId,
                    input.requestId,
                    'clear',
                    input.requestDigest,
                    currentRevision,
                    now,
                );
                if (replay) {
                    return replay;
                }

                if (input.expectedRevision !== currentRevision) {
                    throw new WorkspaceMemoryError(
                        'CONFLICT',
                        'Workspace memory changed before clear. Reload and retry.',
                        { currentRevision: currentRevision },
                    );
                }

                const state = existingState ?? (await ensureAndLockMemoryState(tx, input.workspaceId, now));
                const nextRevision = incrementSafeCounter(state.revision, 'revision');
                const nextEpoch = generateNextEpoch(currentEpoch);

                await tx.delete(workspaceMemoryEntry).where(eq(workspaceMemoryEntry.workspaceId, input.workspaceId));
                await tx
                    .delete(workspaceMemoryReceipt)
                    .where(eq(workspaceMemoryReceipt.workspaceId, input.workspaceId));

                await tx
                    .update(workspaceMemoryState)
                    .set({
                        revision: nextRevision,
                        epoch: nextEpoch,
                        updatedAt: now,
                    })
                    .where(eq(workspaceMemoryState.workspaceId, input.workspaceId));

                await insertMutationReceipt(tx, {
                    workspaceId: input.workspaceId,
                    epoch: nextEpoch,
                    requestId: input.requestId,
                    operation: 'clear',
                    requestDigest: input.requestDigest,
                    resultRevision: nextRevision,
                    now: now,
                });

                return {
                    operation: 'clear',
                    revision: nextRevision,
                    epoch: nextEpoch,
                    replayed: false,
                };
            });
        } catch (error) {
            mapConstraintError(error);
        }
    }

    /**
     * Re-computes receipt replay metadata using the same helper as service-level validation.
     */
    public static digest(payload: unknown): string {
        return computeCanonicalDigest(payload);
    }

    private async transitionEntryStatus(
        input: RepoTransitionEntryInput,
        operation: 'archive' | 'restore',
        requiredStatus: WorkspaceMemoryStatus,
        nextStatus: WorkspaceMemoryStatus,
    ): Promise<WorkspaceMemoryCommitResult> {
        try {
            return await this.db.transaction(async (tx) => {
                const now = new Date();
                const ws = await lockWorkspaceRow(tx, input.workspaceId);
                if (!ws) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                }
                const state = await lockMemoryStateRow(tx, input.workspaceId);
                const replay = await this.checkReceipt(
                    tx,
                    input.workspaceId,
                    input.requestId,
                    operation,
                    input.requestDigest,
                    state?.revision ?? 0,
                    now,
                );
                if (replay) {
                    return replay;
                }
                if (!state) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                }

                const entry = await this.lockEntry(tx, input.workspaceId, input.entryId);
                if (!entry) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                }
                if (entry.status !== requiredStatus) {
                    throw new WorkspaceMemoryError(
                        'CONFLICT',
                        `Cannot ${operation} an entry in ${entry.status} state.`,
                        {
                            currentRevision: state.revision,
                            reason: 'invalid_status',
                        },
                    );
                }
                if (entry.version !== input.expectedVersion) {
                    throw new WorkspaceMemoryError('CONFLICT', 'Memory entry changed. Reload and retry.', {
                        currentRevision: state.revision,
                        reason: 'version_mismatch',
                    });
                }

                if (operation === 'restore' && entry.kind === 'brief') {
                    const [activeBrief] = await tx
                        .select({ id: workspaceMemoryEntry.id })
                        .from(workspaceMemoryEntry)
                        .where(
                            and(
                                eq(workspaceMemoryEntry.workspaceId, input.workspaceId),
                                eq(workspaceMemoryEntry.kind, 'brief'),
                                eq(workspaceMemoryEntry.status, 'active'),
                            ),
                        )
                        .limit(1);
                    if (activeBrief) {
                        throw new WorkspaceMemoryError(
                            'CONFLICT',
                            'Cannot restore an archived brief while another brief is active.',
                            { currentRevision: state.revision, reason: 'active_brief_exists' },
                        );
                    }
                }

                const nextVersion = entry.version + 1;
                const nextRevision = incrementSafeCounter(state.revision, 'revision');

                await tx
                    .update(workspaceMemoryEntry)
                    .set({ status: nextStatus, version: nextVersion, updatedAt: now })
                    .where(
                        and(
                            eq(workspaceMemoryEntry.workspaceId, input.workspaceId),
                            eq(workspaceMemoryEntry.id, input.entryId),
                        ),
                    );

                await this.updateStateCounters(tx, input.workspaceId, nextRevision, state.nextSequence, now);
                await pruneExpiredReceiptsBatch(tx, input.workspaceId, now);
                await insertMutationReceipt(tx, {
                    workspaceId: input.workspaceId,
                    epoch: state.epoch,
                    requestId: input.requestId,
                    operation: operation,
                    requestDigest: input.requestDigest,
                    resultId: input.entryId,
                    resultVersion: nextVersion,
                    resultRevision: nextRevision,
                    now: now,
                });

                return {
                    operation: operation,
                    revision: nextRevision,
                    epoch: state.epoch,
                    entryId: input.entryId,
                    version: nextVersion,
                    replayed: false,
                };
            });
        } catch (error) {
            mapConstraintError(error);
        }
    }

    private async lockEntry(tx: CoreTx, workspaceId: string, entryId: string): Promise<EntryRow | undefined> {
        const [row] = await tx
            .select()
            .from(workspaceMemoryEntry)
            .where(and(eq(workspaceMemoryEntry.workspaceId, workspaceId), eq(workspaceMemoryEntry.id, entryId)))
            .for('update')
            .limit(1);
        return row;
    }

    private async checkReceipt(
        tx: CoreTx,
        workspaceId: string,
        requestId: string,
        operation: WorkspaceMemoryOperation,
        requestDigest: string,
        currentRevision: number,
        now: Date,
    ): Promise<WorkspaceMemoryCommitResult | null> {
        const [receipt] = await tx
            .select()
            .from(workspaceMemoryReceipt)
            .where(
                and(
                    eq(workspaceMemoryReceipt.workspaceId, workspaceId),
                    eq(workspaceMemoryReceipt.requestId, requestId),
                ),
            )
            .limit(1);

        if (!receipt) {
            return null;
        }
        if (receipt.expiresAt.getTime() < now.getTime()) {
            throw new WorkspaceMemoryError('CONFLICT', 'Retry window for this request has expired.', {
                currentRevision: currentRevision,
                reason: 'receipt_expired',
            });
        }
        if (receipt.operation !== operation || receipt.requestDigest !== requestDigest) {
            throw new WorkspaceMemoryError('CONFLICT', 'Request ID was already used for a different payload.', {
                currentRevision: currentRevision,
                reason: 'request_id_conflict',
            });
        }
        return {
            operation: receipt.operation,
            revision: receipt.resultRevision,
            epoch: receipt.epoch,
            ...(receipt.resultId ? { entryId: receipt.resultId } : {}),
            ...(receipt.resultVersion !== null ? { version: receipt.resultVersion } : {}),
            replayed: true,
        };
    }

    private async insertSources(
        tx: CoreTx,
        workspaceId: string,
        entryId: string,
        registrationEpoch: string,
        sources: WorkspaceMemorySourceInput[],
        now: Date,
    ): Promise<void> {
        if (sources.length === 0) {
            return;
        }
        await tx.insert(workspaceMemorySource).values(
            sources.map((src, ordinal) => {
                return {
                    workspaceId: workspaceId,
                    entryId: entryId,
                    ordinal: ordinal,
                    kind: src.kind,
                    chatId: src.chatId ?? null,
                    messageId: src.messageId ?? null,
                    taskId: src.taskId ?? null,
                    registrationEpoch: registrationEpoch,
                    capturedAt: now,
                };
            }),
        );
    }

    private async updateStateCounters(
        tx: CoreTx,
        workspaceId: string,
        revision: number,
        nextSequence: number,
        now: Date,
    ): Promise<void> {
        await tx
            .update(workspaceMemoryState)
            .set({ revision: revision, nextSequence: nextSequence, updatedAt: now })
            .where(eq(workspaceMemoryState.workspaceId, workspaceId));
    }

    private async resolveSources(
        tx: CoreTx,
        workspaceId: string,
        currentEpoch: string,
        rows: SourceRow[],
    ): Promise<WorkspaceMemoryResolvedSource[]> {
        const resolved: WorkspaceMemoryResolvedSource[] = [];

        for (const row of rows) {
            const base = {
                ordinal: row.ordinal,
                kind: row.kind,
                capturedAt: row.capturedAt.toISOString(),
                ...(row.chatId ? { chatId: row.chatId } : {}),
                ...(row.messageId ? { messageId: row.messageId } : {}),
                ...(row.taskId ? { taskId: row.taskId } : {}),
            };

            if (row.kind === 'manual') {
                resolved.push({ ...base, availability: 'available' });
                continue;
            }

            if (row.registrationEpoch !== currentEpoch) {
                resolved.push({ ...base, availability: 'unavailable', unavailableReason: 'epoch_mismatch' });
                continue;
            }

            if (row.kind === 'task') {
                const [taskRow] = await tx
                    .select({ id: task.id, workspaceId: task.workspaceId })
                    .from(task)
                    .where(eq(task.id, row.taskId as string))
                    .limit(1);
                if (!taskRow) {
                    resolved.push({ ...base, availability: 'unavailable', unavailableReason: 'deleted' });
                } else if (taskRow.workspaceId !== workspaceId) {
                    resolved.push({ ...base, availability: 'unavailable', unavailableReason: 'workspace_mismatch' });
                } else {
                    resolved.push({ ...base, availability: 'available' });
                }
                continue;
            }

            const [msgRow] = await tx
                .select({
                    id: message.id,
                    workspaceSnapshot: message.workspaceSnapshot,
                    chatWorkspaceId: chat.workspaceId,
                })
                .from(message)
                .innerJoin(chat, eq(message.chatId, chat.id))
                .where(and(eq(message.id, row.messageId as string), eq(message.chatId, row.chatId as string)))
                .limit(1);

            if (!msgRow) {
                resolved.push({ ...base, availability: 'unavailable', unavailableReason: 'deleted' });
                continue;
            }

            const classification = classifyWorkspaceSnapshot(msgRow.workspaceSnapshot);
            if (classification === 'legacy') {
                resolved.push({ ...base, availability: 'unavailable', unavailableReason: 'legacy_snapshot' });
                continue;
            }
            if (classification === 'uncertain') {
                resolved.push({ ...base, availability: 'unavailable', unavailableReason: 'uncertain_provenance' });
                continue;
            }
            if (classification === 'unassigned') {
                if (msgRow.chatWorkspaceId !== null && msgRow.chatWorkspaceId !== workspaceId) {
                    resolved.push({ ...base, availability: 'unavailable', unavailableReason: 'reassigned' });
                } else {
                    resolved.push({ ...base, availability: 'available' });
                }
                continue;
            }

            const snapshot = msgRow.workspaceSnapshot as WorkspaceSnapshot;
            if (snapshot.registrationId !== workspaceId) {
                resolved.push({ ...base, availability: 'unavailable', unavailableReason: 'workspace_mismatch' });
            } else if (snapshot.registrationEpoch !== row.registrationEpoch) {
                resolved.push({ ...base, availability: 'unavailable', unavailableReason: 'epoch_mismatch' });
            } else if (msgRow.chatWorkspaceId !== workspaceId) {
                resolved.push({ ...base, availability: 'unavailable', unavailableReason: 'reassigned' });
            } else {
                resolved.push({ ...base, availability: 'available' });
            }
        }

        return resolved;
    }

    /**
     * Reads a committed idempotency receipt by workspace and request ID so callers can replay outcomes before consuming tickets.
     */
    public async findReceiptByRequestId(
        workspaceId: string,
        requestId: string,
    ): Promise<
        | {
              operation: WorkspaceMemoryOperation;
              requestDigest: string;
              resultRevision: number;
              epoch: string;
              resultId: string | null;
              resultVersion: number | null;
              expiresAt: Date;
          }
        | undefined
    > {
        if (!isValidUuid(workspaceId) || !isValidUuid(requestId)) {
            return undefined;
        }
        const [receipt] = await this.db
            .select({
                operation: workspaceMemoryReceipt.operation,
                requestDigest: workspaceMemoryReceipt.requestDigest,
                resultRevision: workspaceMemoryReceipt.resultRevision,
                epoch: workspaceMemoryReceipt.epoch,
                resultId: workspaceMemoryReceipt.resultId,
                resultVersion: workspaceMemoryReceipt.resultVersion,
                expiresAt: workspaceMemoryReceipt.expiresAt,
            })
            .from(workspaceMemoryReceipt)
            .where(
                and(
                    eq(workspaceMemoryReceipt.workspaceId, workspaceId),
                    eq(workspaceMemoryReceipt.requestId, requestId),
                ),
            )
            .limit(1);
        return receipt;
    }
}
