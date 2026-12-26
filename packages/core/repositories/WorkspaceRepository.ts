import { and, desc, eq, ne } from 'drizzle-orm';
import { inject, injectable } from 'inversify';
import { DatabaseManager } from '../database/DatabaseManager';
import { workspace, workspaceMemoryReceipt, workspaceMemoryState } from '../database/schema/schema';
import { Workspace, WorkspaceInsert } from '../dto';
import { computeCanonicalDigest } from '../services/workspace-memory/validation';
import {
    WorkspaceMemoryError,
    type WorkspaceMemoryDeleteOptions,
    type WorkspaceMemoryUpdateOptions,
} from '../types/workspace-memory';
import { CORETYPES } from '../types/types';
import { isValidUuid } from '../utils/uuid';
import {
    countMemoryEntries,
    ensureAndLockMemoryState,
    generateNextEpoch,
    getPgErrorCode,
    incrementSafeCounter,
    insertMutationReceipt,
    lockMemoryStateRow,
    lockWorkspaceRow,
    pruneExpiredReceiptsBatch,
    resolveEffectiveEpoch,
} from './workspaceMemoryTransactions';
import { workspaceMemoryEntry } from '../database/schema/schema';

export interface WorkspaceWithEpoch {
    workspace: Workspace;
    epoch: string;
}

@injectable()
export class WorkspaceRepository {
    private db;

    constructor(@inject(CORETYPES.DatabaseManager) databaseManager: DatabaseManager) {
        this.db = databaseManager.getInstance();
    }

    /**
     * Retrieves all registered workspaces ordered by creation date descending.
     */
    public async listAll(): Promise<Workspace[]> {
        return this.db.select().from(workspace).orderBy(desc(workspace.createdAt));
    }

    /**
     * Finds a workspace by unique ID.
     */
    public async getById(id: string): Promise<Workspace | undefined> {
        if (!isValidUuid(id)) {
            return undefined;
        }
        const [result] = await this.db.select().from(workspace).where(eq(workspace.id, id)).limit(1);
        return result;
    }

    /**
     * Reads a workspace together with its effective registration epoch in one query for consistent turn snapshots.
     */
    public async getWithEpochById(id: string): Promise<WorkspaceWithEpoch | undefined> {
        if (!isValidUuid(id)) {
            return undefined;
        }
        const [row] = await this.db
            .select({
                workspace: workspace,
                epoch: workspaceMemoryState.epoch,
            })
            .from(workspace)
            .leftJoin(workspaceMemoryState, eq(workspace.id, workspaceMemoryState.workspaceId))
            .where(eq(workspace.id, id))
            .limit(1);
        if (!row) {
            return undefined;
        }
        return {
            workspace: row.workspace,
            epoch: row.epoch ?? row.workspace.id,
        };
    }

    /**
     * Reads a workspace by canonical path together with its effective registration epoch for consistent turn snapshots.
     */
    public async getWithEpochByCanonicalPath(canonicalPath: string): Promise<WorkspaceWithEpoch | undefined> {
        const [row] = await this.db
            .select({
                workspace: workspace,
                epoch: workspaceMemoryState.epoch,
            })
            .from(workspace)
            .leftJoin(workspaceMemoryState, eq(workspace.id, workspaceMemoryState.workspaceId))
            .where(eq(workspace.canonicalPath, canonicalPath))
            .limit(1);
        if (!row) {
            return undefined;
        }
        return {
            workspace: row.workspace,
            epoch: row.epoch ?? row.workspace.id,
        };
    }

    /**
     * Finds a workspace by canonical filesystem path.
     */
    public async findByCanonicalPath(canonicalPath: string): Promise<Workspace | undefined> {
        const [result] = await this.db
            .select()
            .from(workspace)
            .where(eq(workspace.canonicalPath, canonicalPath))
            .limit(1);
        return result;
    }

    /**
     * Inserts a new workspace record.
     */
    public async create(data: WorkspaceInsert): Promise<Workspace> {
        const [result] = await this.db.insert(workspace).values(data).returning();
        return result;
    }

    /**
     * Updates a workspace record under the parent row lock, enforcing memory relocation rules and epoch rotation.
     */
    public async update(
        id: string,
        data: Partial<Pick<Workspace, 'name' | 'canonicalPath' | 'rawPath' | 'allowConcurrentSessions'>>,
        options?: WorkspaceMemoryUpdateOptions,
    ): Promise<Workspace | undefined> {
        if (!isValidUuid(id)) {
            return undefined;
        }

        const relocation = options?.memoryRelocation;
        if (relocation?.requestId !== undefined && !isValidUuid(relocation.requestId)) {
            throw new WorkspaceMemoryError('INVALID_INPUT', 'Relocation requestId must be a valid UUID.', {
                field: 'requestId',
            });
        }

        try {
            return await this.db.transaction(async (tx) => {
                const now = new Date();
                const existing = await lockWorkspaceRow(tx, id);
                if (!existing) {
                    return undefined;
                }

                const existingState = await lockMemoryStateRow(tx, id);
                const currentRevision = existingState?.revision ?? 0;
                const currentEpoch = resolveEffectiveEpoch(id, existingState);

                // Check idempotent relocation replay before comparing the current path so retries after commit succeed.
                if (relocation?.requestId) {
                    const requestDigest = computeCanonicalDigest({
                        action: 'relocate',
                        choice: relocation.choice,
                        expectedOldPath: relocation.expectedOldPath,
                        expectedNewPath: relocation.expectedNewPath,
                        expectedRevision: relocation.expectedRevision,
                    });
                    const [receipt] = await tx
                        .select()
                        .from(workspaceMemoryReceipt)
                        .where(
                            and(
                                eq(workspaceMemoryReceipt.workspaceId, id),
                                eq(workspaceMemoryReceipt.requestId, relocation.requestId),
                            ),
                        )
                        .limit(1);

                    if (receipt) {
                        if (receipt.expiresAt.getTime() < now.getTime()) {
                            throw new WorkspaceMemoryError('CONFLICT', 'Relocation retry window has expired.', {
                                currentRevision: currentRevision,
                                reason: 'receipt_expired',
                            });
                        }
                        if (receipt.operation === 'relocate' && receipt.requestDigest === requestDigest) {
                            return existing;
                        }
                        throw new WorkspaceMemoryError(
                            'CONFLICT',
                            'Request ID was already used for a different operation.',
                            { currentRevision: currentRevision },
                        );
                    }
                }

                const isPathChanging =
                    data.canonicalPath !== undefined && data.canonicalPath !== existing.canonicalPath;
                if (!isPathChanging) {
                    if (relocation) {
                        throw new WorkspaceMemoryError(
                            'CONFLICT',
                            'Workspace path changed before relocation could be applied.',
                            { currentRevision: currentRevision },
                        );
                    }
                    const [updated] = await tx
                        .update(workspace)
                        .set({ ...data, updatedAt: now })
                        .where(eq(workspace.id, id))
                        .returning();
                    return updated;
                }

                const nextCanonicalPath = data.canonicalPath as string;
                const [duplicate] = await tx
                    .select({ id: workspace.id })
                    .from(workspace)
                    .where(and(eq(workspace.canonicalPath, nextCanonicalPath), ne(workspace.id, id)))
                    .limit(1);
                if (duplicate) {
                    throw new WorkspaceMemoryError(
                        'CONFLICT',
                        `A workspace with this path already exists: ${nextCanonicalPath}`,
                        { currentRevision: currentRevision },
                    );
                }

                const entryCount = await countMemoryEntries(tx, id);
                if (entryCount > 0 && !relocation) {
                    throw new WorkspaceMemoryError(
                        'REVIEW_REQUIRED',
                        'Relocating a workspace with memory requires an explicit retain or clear choice.',
                        { currentRevision: currentRevision },
                    );
                }

                if (relocation) {
                    if (
                        relocation.expectedRevision !== currentRevision ||
                        relocation.expectedOldPath !== existing.canonicalPath ||
                        relocation.expectedNewPath !== nextCanonicalPath
                    ) {
                        throw new WorkspaceMemoryError(
                            'CONFLICT',
                            'Workspace or memory state changed before relocation. Review again.',
                            { currentRevision: currentRevision },
                        );
                    }
                }

                const state = existingState ?? (await ensureAndLockMemoryState(tx, id, now));
                const nextRevision = incrementSafeCounter(state.revision, 'revision');
                const nextEpoch = generateNextEpoch(currentEpoch);

                if (relocation?.choice === 'clear') {
                    await tx.delete(workspaceMemoryEntry).where(eq(workspaceMemoryEntry.workspaceId, id));
                    await tx.delete(workspaceMemoryReceipt).where(eq(workspaceMemoryReceipt.workspaceId, id));
                } else {
                    await pruneExpiredReceiptsBatch(tx, id, now);
                }

                await tx
                    .update(workspaceMemoryState)
                    .set({
                        revision: nextRevision,
                        epoch: nextEpoch,
                        updatedAt: now,
                    })
                    .where(eq(workspaceMemoryState.workspaceId, id));

                const [updated] = await tx
                    .update(workspace)
                    .set({ ...data, updatedAt: now })
                    .where(eq(workspace.id, id))
                    .returning();

                if (relocation?.requestId) {
                    const requestDigest = computeCanonicalDigest({
                        action: 'relocate',
                        choice: relocation.choice,
                        expectedOldPath: relocation.expectedOldPath,
                        expectedNewPath: relocation.expectedNewPath,
                        expectedRevision: relocation.expectedRevision,
                    });
                    await insertMutationReceipt(tx, {
                        workspaceId: id,
                        epoch: nextEpoch,
                        requestId: relocation.requestId,
                        operation: 'relocate',
                        requestDigest: requestDigest,
                        resultRevision: nextRevision,
                        now: now,
                    });
                }

                return updated;
            });
        } catch (error) {
            if (error instanceof WorkspaceMemoryError) {
                throw error;
            }
            if (getPgErrorCode(error) === '23505') {
                throw new WorkspaceMemoryError('CONFLICT', 'A workspace with this path already exists.', {
                    cause: error,
                });
            }
            throw error;
        }
    }

    /**
     * Deletes a workspace record under the parent row lock, requiring revision confirmation when memory exists.
     */
    public async delete(id: string, options?: WorkspaceMemoryDeleteOptions): Promise<boolean> {
        if (!isValidUuid(id)) {
            return false;
        }
        return this.db.transaction(async (tx) => {
            const existing = await lockWorkspaceRow(tx, id);
            if (!existing) {
                return false;
            }

            const existingState = await lockMemoryStateRow(tx, id);
            const currentRevision = existingState?.revision ?? 0;
            const entryCount = await countMemoryEntries(tx, id);

            if (entryCount > 0 && options?.expectedRevision === undefined) {
                throw new WorkspaceMemoryError(
                    'REVIEW_REQUIRED',
                    'Removing a workspace with memory requires explicit confirmation.',
                    { currentRevision: currentRevision },
                );
            }

            if (options?.expectedRevision !== undefined && options.expectedRevision !== currentRevision) {
                throw new WorkspaceMemoryError('CONFLICT', 'Workspace memory changed before removal. Review again.', {
                    currentRevision: currentRevision,
                });
            }

            const deleted = await tx.delete(workspace).where(eq(workspace.id, id)).returning();
            return deleted.length > 0;
        });
    }
}
