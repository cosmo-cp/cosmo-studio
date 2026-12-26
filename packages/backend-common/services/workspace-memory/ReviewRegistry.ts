import { randomBytes } from 'node:crypto';
import { WorkspaceMemoryError } from 'core/types/workspace-memory';

export const WORKSPACE_MEMORY_REVIEW_TTL_MS = 5 * 60 * 1000;
export const WORKSPACE_MEMORY_MAX_REVIEWS = 64;

export type ReviewPurpose = 'write' | 'capture' | 'draft' | 'generation' | 'turn' | 'export';
export type ReviewStatus = 'ready' | 'reserved' | 'consumed';

export interface ReviewRecord<TPayload = unknown> {
    handle: string;
    purpose: ReviewPurpose;
    callerId: string;
    workspaceId: string;
    epoch?: string;
    status: ReviewStatus;
    createdAt: number;
    expiresAt: number;
    payload: TPayload;
}

export interface IssueReviewOptions<TPayload> {
    purpose: ReviewPurpose;
    callerId: string;
    workspaceId: string;
    epoch?: string;
    ttlMs?: number;
    payload: TPayload;
}

export interface ReviewRegistryClock {
    now(): number;
}

const defaultClock: ReviewRegistryClock = {
    now: () => {
        return Date.now();
    },
};

/**
 * Process-local registry for short-lived, single-use workspace memory review handles.
 * Binds handles to purpose, caller identity, workspace registration, and expiry without persisting transcripts.
 */
export class ReviewRegistry {
    private readonly records = new Map<string, ReviewRecord>();
    private readonly maxEntries: number;
    private readonly defaultTtlMs: number;
    private readonly clock: ReviewRegistryClock;

    constructor(
        options: {
            maxEntries?: number;
            defaultTtlMs?: number;
            clock?: ReviewRegistryClock;
        } = {},
    ) {
        this.maxEntries = options.maxEntries ?? WORKSPACE_MEMORY_MAX_REVIEWS;
        this.defaultTtlMs = options.defaultTtlMs ?? WORKSPACE_MEMORY_REVIEW_TTL_MS;
        this.clock = options.clock ?? defaultClock;
    }

    /**
     * Issues an opaque random handle bound to the caller, workspace, and review purpose.
     * Evicts expired handles first, then the oldest unreserved ready handle if at capacity.
     */
    public issue<TPayload>(options: IssueReviewOptions<TPayload>): ReviewRecord<TPayload> {
        const now = this.clock.now();
        this.pruneExpired(now);

        if (this.records.size >= this.maxEntries) {
            const evicted = this.evictOldestReady();
            if (!evicted) {
                throw new WorkspaceMemoryError('BUSY', 'Too many active review handles. Wait or cancel one first.', {
                    retryable: true,
                });
            }
        }

        const handle = randomBytes(24).toString('base64url');
        const ttl = options.ttlMs ?? this.defaultTtlMs;
        const record: ReviewRecord<TPayload> = {
            handle: handle,
            purpose: options.purpose,
            callerId: options.callerId,
            workspaceId: options.workspaceId,
            ...(options.epoch !== undefined ? { epoch: options.epoch } : {}),
            status: 'ready',
            createdAt: now,
            expiresAt: now + ttl,
            payload: options.payload,
        };
        this.records.set(handle, record);
        return record;
    }

    /**
     * Looks up a valid, unexpired review handle matching the expected purpose and caller identity.
     */
    public get<TPayload>(handle: string, purpose: ReviewPurpose, callerId: string): ReviewRecord<TPayload> | undefined {
        const now = this.clock.now();
        this.pruneExpired(now);
        const record = this.records.get(handle);
        if (!record) {
            return undefined;
        }
        if (record.purpose !== purpose || record.callerId !== callerId || record.status === 'consumed') {
            return undefined;
        }
        return record as ReviewRecord<TPayload>;
    }

    /**
     * Atomically moves a ready handle to reserved so concurrent operations cannot reuse it.
     */
    public reserve<TPayload>(handle: string, purpose: ReviewPurpose, callerId: string): ReviewRecord<TPayload> {
        const now = this.clock.now();
        this.pruneExpired(now);
        const record = this.records.get(handle);
        if (!record) {
            throw new WorkspaceMemoryError('REVIEW_STALE', 'Review handle is expired or unavailable.', {
                retryable: false,
            });
        }
        if (record.purpose !== purpose || record.callerId !== callerId) {
            throw new WorkspaceMemoryError('REVIEW_STALE', 'Review handle is not valid for this caller or operation.', {
                retryable: false,
            });
        }
        if (record.status === 'reserved') {
            throw new WorkspaceMemoryError('BUSY', 'Review handle is already in use.', { retryable: false });
        }
        if (record.status !== 'ready') {
            throw new WorkspaceMemoryError('REVIEW_STALE', 'Review handle has already been used.', {
                retryable: false,
            });
        }
        record.status = 'reserved';
        return record as ReviewRecord<TPayload>;
    }

    /**
     * Releases a reserved handle back to ready if a local pre-dispatch step fails before commitment.
     */
    public release(handle: string, purpose: ReviewPurpose, callerId: string): void {
        const record = this.records.get(handle);
        if (!record || record.purpose !== purpose || record.callerId !== callerId) {
            return;
        }
        if (record.status === 'reserved') {
            record.status = 'ready';
        }
    }

    /**
     * Permanently consumes and deletes a handle so it can never be replayed.
     */
    public consume<TPayload>(handle: string, purpose: ReviewPurpose, callerId: string): ReviewRecord<TPayload> {
        const record = this.records.get(handle);
        if (!record || record.purpose !== purpose || record.callerId !== callerId) {
            throw new WorkspaceMemoryError('REVIEW_STALE', 'Review handle is expired or unavailable.', {
                retryable: false,
            });
        }
        if (record.status === 'consumed') {
            throw new WorkspaceMemoryError('REVIEW_STALE', 'Review handle has already been used.', {
                retryable: false,
            });
        }
        record.status = 'consumed';
        this.records.delete(handle);
        return record as ReviewRecord<TPayload>;
    }

    /**
     * Cancels a handle owned by the caller without leaking whether foreign handles exist.
     */
    public cancel(handle: string, callerId: string): 'cancelled' | 'alreadySettled' {
        const now = this.clock.now();
        this.pruneExpired(now);
        const record = this.records.get(handle);
        if (!record || record.callerId !== callerId) {
            return 'alreadySettled';
        }
        if (record.status === 'consumed') {
            this.records.delete(handle);
            return 'alreadySettled';
        }
        this.records.delete(handle);
        return 'cancelled';
    }

    /**
     * Invalidates all outstanding handles scoped to a workspace after mutations, clears, relocations, or removal.
     */
    public invalidateByWorkspace(workspaceId: string, purposes?: ReviewPurpose[]): number {
        const purposeSet = purposes ? new Set(purposes) : undefined;
        let removed = 0;
        for (const [handle, record] of this.records.entries()) {
            if (record.workspaceId !== workspaceId) {
                continue;
            }
            if (purposeSet && !purposeSet.has(record.purpose)) {
                continue;
            }
            this.records.delete(handle);
            removed += 1;
        }
        return removed;
    }

    /**
     * Clears all handles on shutdown or test cleanup.
     */
    public clear(): void {
        this.records.clear();
    }

    /**
     * Returns the count of currently tracked non-expired handles for diagnostics and testing.
     */
    public size(): number {
        this.pruneExpired(this.clock.now());
        return this.records.size;
    }

    private pruneExpired(now: number): void {
        for (const [handle, record] of this.records.entries()) {
            if (record.expiresAt <= now) {
                this.records.delete(handle);
            }
        }
    }

    private evictOldestReady(): boolean {
        let oldestHandle: string | undefined;
        let oldestCreatedAt = Number.POSITIVE_INFINITY;
        for (const [handle, record] of this.records.entries()) {
            if (record.status === 'ready' && record.createdAt < oldestCreatedAt) {
                oldestCreatedAt = record.createdAt;
                oldestHandle = handle;
            }
        }
        if (!oldestHandle) {
            return false;
        }
        this.records.delete(oldestHandle);
        return true;
    }
}
