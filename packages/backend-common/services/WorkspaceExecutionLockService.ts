import * as path from 'path';
import { injectable } from 'inversify';

export class WorkspaceBusyError extends Error {
    constructor(
        public readonly path: string,
        public readonly ownerType: 'task' | 'chat',
        public readonly ownerId: string,
        message?: string,
    ) {
        super(message ?? `Workspace "${path}" is currently in use by ${ownerType} (${ownerId}).`);
        this.name = 'WorkspaceBusyError';
    }
}

export interface WorkspaceLease {
    canonicalPath: string;
    ownerType: 'task' | 'chat';
    ownerId: string;
    acquiredAt: Date;
    abortListener?: () => void;
    abortSignal?: AbortSignal;
}

/**
 * Checks whether two filesystem paths are equal or have a parent-child containment hierarchy.
 */
export function isPathOverlapping(pathA: string, pathB: string): boolean {
    const normA = path.resolve(pathA);
    const normB = path.resolve(pathB);
    const relAtoB = path.relative(normA, normB);
    const relBtoA = path.relative(normB, normA);
    const aContainsB = !relAtoB.startsWith('..') && !path.isAbsolute(relAtoB);
    const bContainsA = !relBtoA.startsWith('..') && !path.isAbsolute(relBtoA);
    return aContainsB || bContainsA;
}

@injectable()
export class WorkspaceExecutionLockService {
    private readonly activeLeases = new Map<string, WorkspaceLease>();

    /**
     * Attempts to acquire an execution lease on a workspace directory.
     * Shared executions may overlap at the exact same path; parent and child paths remain exclusive.
     */
    public acquireLease(
        canonicalPath: string,
        ownerType: 'task' | 'chat',
        ownerId: string,
        abortSignal?: AbortSignal,
        allowConcurrent = false,
    ): void {
        const normalized = path.resolve(canonicalPath);

        // Check for hierarchical path overlap with existing leases
        for (const lease of this.activeLeases.values()) {
            if (
                isPathOverlapping(normalized, lease.canonicalPath) &&
                !(
                    allowConcurrent &&
                    normalized === lease.canonicalPath &&
                    (lease.ownerType !== ownerType || lease.ownerId !== ownerId)
                )
            ) {
                throw new WorkspaceBusyError(
                    normalized,
                    lease.ownerType,
                    lease.ownerId,
                    `Workspace "${normalized}" is currently in use by ${lease.ownerType} (${lease.ownerId}).`,
                );
            }
        }

        let abortListener: (() => void) | undefined;
        if (abortSignal) {
            if (abortSignal.aborted) {
                return;
            }
            abortListener = () => {
                this.releaseLease(normalized, ownerId);
            };
            abortSignal.addEventListener('abort', abortListener, { once: true });
        }

        this.activeLeases.set(`${normalized}\0${ownerType}\0${ownerId}`, {
            canonicalPath: normalized,
            ownerType: ownerType,
            ownerId: ownerId,
            acquiredAt: new Date(),
            abortListener: abortListener,
            abortSignal: abortSignal,
        });
    }

    /**
     * Releases an active lease on a workspace directory held by ownerId.
     */
    public releaseLease(canonicalPath: string, ownerId: string): boolean {
        const normalized = path.resolve(canonicalPath);
        for (const [key, lease] of this.activeLeases) {
            if (lease.canonicalPath === normalized && lease.ownerId === ownerId) {
                if (lease.abortSignal && lease.abortListener) {
                    lease.abortSignal.removeEventListener('abort', lease.abortListener);
                }
                this.activeLeases.delete(key);
                return true;
            }
        }
        return false;
    }

    /**
     * Checks if a workspace directory or any nested/parent path is currently leased.
     */
    public getActiveLease(canonicalPath: string): WorkspaceLease | undefined {
        const normalized = path.resolve(canonicalPath);
        for (const lease of this.activeLeases.values()) {
            if (isPathOverlapping(normalized, lease.canonicalPath)) {
                return lease;
            }
        }
        return undefined;
    }

    /**
     * Returns true if the given path is currently locked by any active lease.
     */
    public isWorkspaceBusy(canonicalPath: string): boolean {
        return this.getActiveLease(canonicalPath) !== undefined;
    }
}
