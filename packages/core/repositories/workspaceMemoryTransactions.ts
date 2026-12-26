import { randomUUID } from 'node:crypto';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import {
    workspace,
    workspaceMemoryEntry,
    workspaceMemoryReceipt,
    workspaceMemoryState,
} from '../database/schema/schema';
import type * as schema from '../database/schema/schema';
import type { Workspace } from '../dto';
import {
    WORKSPACE_MEMORY_MAX_SAFE_COUNTER,
    WORKSPACE_MEMORY_RECEIPT_TTL_MS,
    WorkspaceMemoryError,
    type WorkspaceMemoryOperation,
} from '../types/workspace-memory';

export type CoreDb = PgliteDatabase<typeof schema>;
export type CoreTx = Parameters<Parameters<CoreDb['transaction']>[0]>[0];
export type CoreDbOrTx = CoreDb | CoreTx;

export type WorkspaceMemoryStateRow = typeof workspaceMemoryState.$inferSelect;
export type WorkspaceMemoryReceiptRow = typeof workspaceMemoryReceipt.$inferSelect;

const EXPIRED_RECEIPT_PRUNE_BATCH_SIZE = 100;

/**
 * Extracts a PostgreSQL SQLSTATE code from direct or Drizzle-wrapped database errors.
 */
export function getPgErrorCode(error: unknown): string | undefined {
    if (!error || typeof error !== 'object') {
        return undefined;
    }
    const candidate = error as { code?: unknown; cause?: { code?: unknown } };
    if (typeof candidate.code === 'string') {
        return candidate.code;
    }
    if (candidate.cause && typeof candidate.cause.code === 'string') {
        return candidate.cause.code;
    }
    return undefined;
}

/**
 * Extracts a PostgreSQL constraint name from direct or Drizzle-wrapped database errors.
 */
export function getPgConstraintName(error: unknown): string | undefined {
    if (!error || typeof error !== 'object') {
        return undefined;
    }
    const candidate = error as { constraint?: unknown; cause?: { constraint?: unknown } };
    if (typeof candidate.constraint === 'string') {
        return candidate.constraint;
    }
    if (candidate.cause && typeof candidate.cause.constraint === 'string') {
        return candidate.cause.constraint;
    }
    return undefined;
}

/**
 * Locks the parent Workspace row first so all memory writes, relocations, and deletions serialize consistently.
 */
export async function lockWorkspaceRow(tx: CoreTx, workspaceId: string): Promise<Workspace | undefined> {
    const [row] = await tx.select().from(workspace).where(eq(workspace.id, workspaceId)).for('update').limit(1);
    return row;
}

/**
 * Locks the WorkspaceMemoryState row if present without creating one for read/delete/guard checks.
 */
export async function lockMemoryStateRow(
    tx: CoreTx,
    workspaceId: string,
): Promise<WorkspaceMemoryStateRow | undefined> {
    const [row] = await tx
        .select()
        .from(workspaceMemoryState)
        .where(eq(workspaceMemoryState.workspaceId, workspaceId))
        .for('update')
        .limit(1);
    return row;
}

/**
 * Lazily creates and locks a WorkspaceMemoryState row using the registration UUID as its initial epoch.
 */
export async function ensureAndLockMemoryState(
    tx: CoreTx,
    workspaceId: string,
    now: Date,
): Promise<WorkspaceMemoryStateRow> {
    await tx
        .insert(workspaceMemoryState)
        .values({
            workspaceId: workspaceId,
            revision: 0,
            nextSequence: 1,
            epoch: workspaceId,
            createdAt: now,
            updatedAt: now,
        })
        .onConflictDoNothing({ target: workspaceMemoryState.workspaceId });

    const state = await lockMemoryStateRow(tx, workspaceId);
    if (!state) {
        throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
    }
    return state;
}

/**
 * Reads the current epoch for a registration, defaulting to the workspace UUID when no state row exists.
 */
export function resolveEffectiveEpoch(workspaceId: string, state: WorkspaceMemoryStateRow | undefined): string {
    return state?.epoch ?? workspaceId;
}

/**
 * Counts persisted memory entries for a workspace inside an existing query or locked transaction.
 */
export async function countMemoryEntries(dbOrTx: CoreDbOrTx, workspaceId: string): Promise<number> {
    const [row] = await dbOrTx
        .select({ count: sql<number>`count(*)::int` })
        .from(workspaceMemoryEntry)
        .where(eq(workspaceMemoryEntry.workspaceId, workspaceId));
    return row?.count ?? 0;
}

/**
 * Increments a monotonic safe-integer counter and fails loudly if the JS safe integer bound would be exceeded.
 */
export function incrementSafeCounter(current: number, label: string): number {
    if (!Number.isSafeInteger(current) || current >= WORKSPACE_MEMORY_MAX_SAFE_COUNTER) {
        throw new WorkspaceMemoryError('STORAGE_FAILED', `Counter overflow for ${label}.`);
    }
    return current + 1;
}

/**
 * Removes a bounded batch of expired mutation receipts on write paths without blocking unrelated workspaces.
 */
export async function pruneExpiredReceiptsBatch(tx: CoreTx, workspaceId: string, now: Date): Promise<void> {
    const expired = await tx
        .select({ requestId: workspaceMemoryReceipt.requestId })
        .from(workspaceMemoryReceipt)
        .where(and(eq(workspaceMemoryReceipt.workspaceId, workspaceId), lt(workspaceMemoryReceipt.expiresAt, now)))
        .limit(EXPIRED_RECEIPT_PRUNE_BATCH_SIZE);

    if (expired.length === 0) {
        return;
    }

    await tx.delete(workspaceMemoryReceipt).where(
        and(
            eq(workspaceMemoryReceipt.workspaceId, workspaceId),
            inArray(
                workspaceMemoryReceipt.requestId,
                expired.map((row) => {
                    return row.requestId;
                }),
            ),
        ),
    );
}

/**
 * Generates a fresh UUID epoch used when rotating registration identity on clear or canonical path change.
 */
export function generateNextEpoch(currentEpoch: string): string {
    let next = randomUUID();
    while (next === currentEpoch) {
        next = randomUUID();
    }
    return next;
}

/**
 * Inserts a receipt record inside the committing transaction without storing plaintext request payloads.
 */
export async function insertMutationReceipt(
    tx: CoreTx,
    input: {
        workspaceId: string;
        epoch: string;
        requestId: string;
        operation: WorkspaceMemoryOperation;
        requestDigest: string;
        resultId?: string;
        resultVersion?: number;
        resultRevision: number;
        now: Date;
    },
): Promise<void> {
    await tx.insert(workspaceMemoryReceipt).values({
        workspaceId: input.workspaceId,
        epoch: input.epoch,
        requestId: input.requestId,
        operation: input.operation,
        requestDigest: input.requestDigest,
        resultId: input.resultId ?? null,
        resultVersion: input.resultVersion ?? null,
        resultRevision: input.resultRevision,
        createdAt: input.now,
        expiresAt: new Date(input.now.getTime() + WORKSPACE_MEMORY_RECEIPT_TTL_MS),
    });
}
