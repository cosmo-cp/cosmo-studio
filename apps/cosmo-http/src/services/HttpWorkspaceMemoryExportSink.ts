import { randomBytes } from 'node:crypto';
import type {
    WorkspaceMemoryExportDeliveryResult,
    WorkspaceMemoryExportSink,
    WorkspaceMemoryExportSinkInput,
} from 'backend-common/services/workspace-memory/WorkspaceMemoryExportSink';
import { WorkspaceMemoryError } from 'core/types/workspace-memory';
import { injectable } from 'inversify';

const DOWNLOAD_TOKEN_TTL_MS = 2 * 60 * 1000;
const MAX_PENDING_DOWNLOADS = 16;

export interface PendingHttpExport {
    token: string;
    callerId: string;
    filename: string;
    content: string;
    expiresAt: number;
}

/**
 * Local HTTP export sink issuing short-lived, single-use opaque download tokens redeemed via same-origin POST.
 * Never embeds tokens in URLs or stores exports on disk.
 */
@injectable()
export class HttpWorkspaceMemoryExportSink implements WorkspaceMemoryExportSink {
    private readonly pending = new Map<string, PendingHttpExport>();

    public async deliver(input: WorkspaceMemoryExportSinkInput): Promise<WorkspaceMemoryExportDeliveryResult> {
        this.pruneExpired();
        if (this.pending.size >= MAX_PENDING_DOWNLOADS) {
            throw new WorkspaceMemoryError('BUSY', 'Too many pending exports. Finish or cancel one first.', {
                retryable: true,
            });
        }

        const chunks: string[] = [];
        await input.writeChunks(async (chunk) => {
            chunks.push(chunk);
        }, input.signal);

        const token = randomBytes(24).toString('base64url');
        const expiresAt = Date.now() + DOWNLOAD_TOKEN_TTL_MS;
        this.pending.set(token, {
            token: token,
            callerId: input.callerId,
            filename: input.proposedFilename,
            content: chunks.join(''),
            expiresAt: expiresAt,
        });

        return {
            mode: 'http',
            status: 'ready',
            downloadToken: token,
            filename: input.proposedFilename,
            expiresAt: new Date(expiresAt).toISOString(),
        };
    }

    /**
     * Atomically redeems and deletes a single-use download token matching the requesting session identity.
     */
    public redeem(token: string, callerId: string): PendingHttpExport | undefined {
        this.pruneExpired();
        const entry = this.pending.get(token);
        if (!entry || entry.callerId !== callerId) {
            return undefined;
        }
        this.pending.delete(token);
        return entry;
    }

    private pruneExpired(): void {
        const now = Date.now();
        for (const [token, entry] of this.pending.entries()) {
            if (entry.expiresAt <= now) {
                this.pending.delete(token);
            }
        }
    }
}
