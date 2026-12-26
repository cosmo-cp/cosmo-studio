import { injectable } from 'inversify';

/**
 * Serializes workspace memory commits, invalidations, and final pre-dispatch authorization per workspace.
 * Never hold this gate across outbound network streaming; release immediately after local initiation.
 */
@injectable()
export class WorkspaceMemoryDispatchGate {
    private readonly chains = new Map<string, Promise<void>>();

    /**
     * Executes a short critical section exclusively for the given workspace key.
     */
    public async runExclusive<T>(workspaceKey: string, task: () => Promise<T>): Promise<T> {
        const previous = this.chains.get(workspaceKey) ?? Promise.resolve();
        let release!: () => void;
        const next = new Promise<void>((resolve) => {
            release = resolve;
        });
        const chained = previous.then(() => {
            return next;
        });
        this.chains.set(workspaceKey, chained);

        await previous;
        try {
            return await task();
        } finally {
            release();
            if (this.chains.get(workspaceKey) === chained) {
                this.chains.delete(workspaceKey);
            }
        }
    }
}
