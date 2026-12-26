import { inject, injectable } from 'inversify';
import { getCoreLogger } from '../platform/CoreLogger';
import { WorkspaceMemoryRepository } from '../repositories/WorkspaceMemoryRepository';
import { CORETYPES } from '../types/types';
import {
    WORKSPACE_MEMORY_MAX_SAFE_COUNTER,
    WorkspaceMemoryError,
    type WorkspaceMemoryClearInput,
    type WorkspaceMemoryCommitResult,
    type WorkspaceMemoryCreateInput,
    type WorkspaceMemoryDetail,
    type WorkspaceMemoryEditInput,
    type WorkspaceMemoryKind,
    type WorkspaceMemoryListInput,
    type WorkspaceMemoryListResult,
    type WorkspaceMemoryOrigin,
    type WorkspaceMemoryOverview,
    type WorkspaceMemoryReplaceDecisionInput,
    type WorkspaceMemorySourceReference,
    type WorkspaceMemoryTransitionInput,
} from '../types/workspace-memory';
import { isValidUuid } from '../utils/uuid';
import {
    assertValidKind,
    assertValidStatus,
    computeCanonicalDigest,
    scanMemoryContentForSecrets,
    validateMemoryBody,
    validateMemoryTitle,
    validateSearchQuery,
    validateSourceInputs,
} from './workspace-memory/validation';

function assertUuid(value: unknown, field: string): string {
    if (typeof value !== 'string' || !isValidUuid(value)) {
        throw new WorkspaceMemoryError('INVALID_INPUT', `${field} must be a valid UUID.`, { field: field });
    }
    return value;
}

function assertPositiveVersion(value: unknown, field = 'expectedVersion'): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
        throw new WorkspaceMemoryError('INVALID_INPUT', `${field} must be a positive integer.`, { field: field });
    }
    return value;
}

function assertNonNegativeRevision(value: unknown, field = 'expectedRevision'): number {
    if (
        typeof value !== 'number' ||
        !Number.isSafeInteger(value) ||
        value < 0 ||
        value > WORKSPACE_MEMORY_MAX_SAFE_COUNTER
    ) {
        throw new WorkspaceMemoryError('INVALID_INPUT', `${field} must be a nonnegative safe integer.`, {
            field: field,
        });
    }
    return value;
}

function assertOrigin(value: unknown): WorkspaceMemoryOrigin {
    if (value === undefined) {
        return 'manual';
    }
    if (value === 'manual' || value === 'assisted') {
        return value;
    }
    throw new WorkspaceMemoryError('INVALID_INPUT', 'Invalid memory entry origin.', { field: 'origin' });
}

@injectable()
export class WorkspaceMemoryService {
    constructor(
        @inject(CORETYPES.WorkspaceMemoryRepository)
        private readonly repository: WorkspaceMemoryRepository,
    ) {}

    /**
     * Reads the current memory collection revision and registration epoch without mutating state.
     */
    public async getState(
        workspaceId: string,
    ): Promise<{ workspaceId: string; revision: number; epoch: string; nextSequence: number } | undefined> {
        return this.repository.getState(assertUuid(workspaceId, 'workspaceId'));
    }

    /**
     * Returns the consistent overview summary for a registered workspace.
     */
    public async getOverview(workspaceId: string): Promise<WorkspaceMemoryOverview | undefined> {
        return this.repository.getOverview(assertUuid(workspaceId, 'workspaceId'));
    }

    /**
     * Lists scoped memory summaries with validated literal search and revision-bound cursor pagination.
     */
    public async list(input: WorkspaceMemoryListInput): Promise<WorkspaceMemoryListResult | undefined> {
        const workspaceId = assertUuid(input.workspaceId, 'workspaceId');
        const kind = input.kind !== undefined ? assertValidKind(input.kind) : undefined;
        const status = input.status !== undefined ? assertValidStatus(input.status) : undefined;
        const query = validateSearchQuery(input.query);
        if (input.limit !== undefined && (!Number.isSafeInteger(input.limit) || input.limit < 1)) {
            throw new WorkspaceMemoryError('INVALID_INPUT', 'limit must be a positive integer.', { field: 'limit' });
        }

        return this.repository.list({
            workspaceId: workspaceId,
            kind: kind,
            status: status,
            query: query,
            cursor: input.cursor,
            limit: input.limit,
        });
    }

    /**
     * Returns a single memory entry scoped to its workspace with freshly resolved source availability.
     */
    public async getDetail(
        workspaceId: string,
        entryId: string,
    ): Promise<{ revision: number; entry: WorkspaceMemoryDetail } | undefined> {
        return this.repository.getDetail(assertUuid(workspaceId, 'workspaceId'), assertUuid(entryId, 'entryId'));
    }

    /**
     * Reads a bounded page of full entries pinned to a revision for streaming Markdown exports.
     */
    public async listDetailsPage(input: {
        workspaceId: string;
        expectedRevision: number;
        cursor?: { sequence: number; id: string };
        limit: number;
    }): Promise<{ revision: number; items: WorkspaceMemoryDetail[]; nextCursor?: { sequence: number; id: string } }> {
        return this.repository.listDetailsPage({
            workspaceId: assertUuid(input.workspaceId, 'workspaceId'),
            expectedRevision: assertNonNegativeRevision(input.expectedRevision),
            cursor: input.cursor,
            limit: input.limit,
        });
    }

    /**
     * Reads active entries (or explicit IDs) scoped to a workspace for deterministic context preparation.
     */
    public async listDetailsForContext(
        workspaceId: string,
        entryIds?: string[],
    ): Promise<{ revision: number; epoch: string; entries: WorkspaceMemoryDetail[] } | undefined> {
        return this.repository.listDetailsForContext(assertUuid(workspaceId, 'workspaceId'), entryIds);
    }

    /**
     * Reads a persisted user or visible assistant message for capture without exposing reasoning or attachments.
     */
    public async getMessageForCapture(chatId: string, messageId: string) {
        return this.repository.getMessageForCapture(assertUuid(chatId, 'chatId'), assertUuid(messageId, 'messageId'));
    }

    /**
     * Reads live task attention counts scoped to a workspace.
     */
    public async getTaskAttentionCounts(workspaceId: string) {
        return this.repository.getTaskAttentionCounts(assertUuid(workspaceId, 'workspaceId'));
    }

    /**
     * Previews the active handover that would become latest after archiving or deleting an entry.
     */
    public async getNextLatestHandover(workspaceId: string, excludeEntryId: string) {
        return this.repository.getNextLatestHandover(
            assertUuid(workspaceId, 'workspaceId'),
            assertUuid(excludeEntryId, 'excludeEntryId'),
        );
    }

    /**
     * Reads a committed mutation receipt by workspace and request ID for replay-before-ticket checks.
     */
    public async findReceiptByRequestId(workspaceId: string, requestId: string) {
        return this.repository.findReceiptByRequestId(
            assertUuid(workspaceId, 'workspaceId'),
            assertUuid(requestId, 'requestId'),
        );
    }

    /**
     * Finds entries referencing a chat so deletion flows can display warnings without cascading memory loss.
     */
    public async findSourceReferencesByChatId(chatId: string): Promise<WorkspaceMemorySourceReference[]> {
        return this.repository.findSourceReferencesByChatId(assertUuid(chatId, 'chatId'));
    }

    /**
     * Finds entries referencing a specific message ID for provenance impact warnings.
     */
    public async findSourceReferencesByMessageId(messageId: string): Promise<WorkspaceMemorySourceReference[]> {
        return this.repository.findSourceReferencesByMessageId(assertUuid(messageId, 'messageId'));
    }

    /**
     * Validates, scans for secrets, and atomically creates a reviewed workspace memory entry.
     */
    public async create<K extends WorkspaceMemoryKind>(
        input: WorkspaceMemoryCreateInput<K>,
    ): Promise<WorkspaceMemoryCommitResult> {
        const workspaceId = assertUuid(input.workspaceId, 'workspaceId');
        const requestId = assertUuid(input.requestId, 'requestId');
        const entryId = assertUuid(input.entryId, 'entryId');
        const kind = assertValidKind(input.kind);
        const origin = assertOrigin(input.origin);
        const title = validateMemoryTitle(input.title);
        const normalizedBody = validateMemoryBody(kind, input.body);
        const sources = validateSourceInputs(input.sources);
        const confirmUnassignedSource = Boolean(input.confirmUnassignedSource);

        await scanMemoryContentForSecrets(title, normalizedBody.body);

        const requestDigest = computeCanonicalDigest({
            action: 'create',
            entryId: entryId,
            kind: kind,
            origin: origin,
            title: title,
            body: normalizedBody.body,
            sources: sources,
            confirmUnassignedSource: confirmUnassignedSource,
        });

        const result = await this.repository.createEntry({
            workspaceId: workspaceId,
            requestId: requestId,
            entryId: entryId,
            kind: kind,
            title: title,
            body: normalizedBody.body,
            searchText: normalizedBody.searchText,
            origin: origin,
            sources: sources,
            confirmUnassignedSource: confirmUnassignedSource,
            requestDigest: requestDigest,
        });
        this.logCommit(workspaceId, requestId, result);
        return result;
    }

    /**
     * Validates, scans for secrets, and conditionally updates an entry's title and body.
     */
    public async edit<K extends WorkspaceMemoryKind>(
        input: WorkspaceMemoryEditInput<K>,
    ): Promise<WorkspaceMemoryCommitResult> {
        const workspaceId = assertUuid(input.workspaceId, 'workspaceId');
        const requestId = assertUuid(input.requestId, 'requestId');
        const entryId = assertUuid(input.entryId, 'entryId');
        const expectedVersion = assertPositiveVersion(input.expectedVersion);
        const existing = await this.repository.getDetail(workspaceId, entryId);
        if (!existing) {
            throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
        }

        const title = validateMemoryTitle(input.title);
        const normalizedBody = validateMemoryBody(existing.entry.kind, input.body);

        await scanMemoryContentForSecrets(title, normalizedBody.body);

        const requestDigest = computeCanonicalDigest({
            action: 'edit',
            entryId: entryId,
            expectedVersion: expectedVersion,
            title: title,
            body: normalizedBody.body,
        });

        const result = await this.repository.editEntry({
            workspaceId: workspaceId,
            requestId: requestId,
            entryId: entryId,
            expectedVersion: expectedVersion,
            title: title,
            body: normalizedBody.body,
            searchText: normalizedBody.searchText,
            requestDigest: requestDigest,
        });
        this.logCommit(workspaceId, requestId, result);
        return result;
    }

    /**
     * Validates, scans for secrets, and atomically replaces an active decision with its successor.
     */
    public async replaceDecision(input: WorkspaceMemoryReplaceDecisionInput): Promise<WorkspaceMemoryCommitResult> {
        const workspaceId = assertUuid(input.workspaceId, 'workspaceId');
        const requestId = assertUuid(input.requestId, 'requestId');
        const entryId = assertUuid(input.entryId, 'entryId');
        const successorId = assertUuid(input.successorId, 'successorId');
        const expectedVersion = assertPositiveVersion(input.expectedVersion);
        const title = validateMemoryTitle(input.title);
        const normalizedBody = validateMemoryBody('decision', input.body);
        const sources = validateSourceInputs(input.sources);
        const confirmUnassignedSource = Boolean(input.confirmUnassignedSource);

        await scanMemoryContentForSecrets(title, normalizedBody.body);

        const requestDigest = computeCanonicalDigest({
            action: 'replace',
            entryId: entryId,
            expectedVersion: expectedVersion,
            successorId: successorId,
            title: title,
            body: normalizedBody.body,
            sources: sources,
            confirmUnassignedSource: confirmUnassignedSource,
        });

        const result = await this.repository.replaceDecision({
            workspaceId: workspaceId,
            requestId: requestId,
            entryId: entryId,
            expectedVersion: expectedVersion,
            successorId: successorId,
            title: title,
            body: normalizedBody.body,
            searchText: normalizedBody.searchText,
            sources: sources,
            confirmUnassignedSource: confirmUnassignedSource,
            requestDigest: requestDigest,
        });
        this.logCommit(workspaceId, requestId, result);
        return result;
    }

    /**
     * Archives an active memory entry using optimistic version checking and idempotent receipts.
     */
    public async archive(input: WorkspaceMemoryTransitionInput): Promise<WorkspaceMemoryCommitResult> {
        const workspaceId = assertUuid(input.workspaceId, 'workspaceId');
        const requestId = assertUuid(input.requestId, 'requestId');
        const entryId = assertUuid(input.entryId, 'entryId');
        const expectedVersion = assertPositiveVersion(input.expectedVersion);
        const requestDigest = computeCanonicalDigest({
            action: 'archive',
            entryId: entryId,
            expectedVersion: expectedVersion,
        });
        const result = await this.repository.archiveEntry({
            workspaceId: workspaceId,
            requestId: requestId,
            entryId: entryId,
            expectedVersion: expectedVersion,
            requestDigest: requestDigest,
        });
        this.logCommit(workspaceId, requestId, result);
        return result;
    }

    /**
     * Restores an archived memory entry without promoting its sequence or violating one active brief.
     */
    public async restore(input: WorkspaceMemoryTransitionInput): Promise<WorkspaceMemoryCommitResult> {
        const workspaceId = assertUuid(input.workspaceId, 'workspaceId');
        const requestId = assertUuid(input.requestId, 'requestId');
        const entryId = assertUuid(input.entryId, 'entryId');
        const expectedVersion = assertPositiveVersion(input.expectedVersion);
        const requestDigest = computeCanonicalDigest({
            action: 'restore',
            entryId: entryId,
            expectedVersion: expectedVersion,
        });
        const result = await this.repository.restoreEntry({
            workspaceId: workspaceId,
            requestId: requestId,
            entryId: entryId,
            expectedVersion: expectedVersion,
            requestDigest: requestDigest,
        });
        this.logCommit(workspaceId, requestId, result);
        return result;
    }

    /**
     * Deletes a memory entry while keeping any superseded predecessors inactive and unlinked.
     */
    public async delete(input: WorkspaceMemoryTransitionInput): Promise<WorkspaceMemoryCommitResult> {
        const workspaceId = assertUuid(input.workspaceId, 'workspaceId');
        const requestId = assertUuid(input.requestId, 'requestId');
        const entryId = assertUuid(input.entryId, 'entryId');
        const expectedVersion = assertPositiveVersion(input.expectedVersion);
        const requestDigest = computeCanonicalDigest({
            action: 'delete',
            entryId: entryId,
            expectedVersion: expectedVersion,
        });
        const result = await this.repository.deleteEntry({
            workspaceId: workspaceId,
            requestId: requestId,
            entryId: entryId,
            expectedVersion: expectedVersion,
            requestDigest: requestDigest,
        });
        this.logCommit(workspaceId, requestId, result);
        return result;
    }

    /**
     * Clears all memory entries and rotates the registration epoch without removing the workspace registration.
     */
    public async clear(input: WorkspaceMemoryClearInput): Promise<WorkspaceMemoryCommitResult> {
        const workspaceId = assertUuid(input.workspaceId, 'workspaceId');
        const requestId = assertUuid(input.requestId, 'requestId');
        const expectedRevision = assertNonNegativeRevision(input.expectedRevision);
        const requestDigest = computeCanonicalDigest({
            action: 'clear',
            expectedRevision: expectedRevision,
        });
        const result = await this.repository.clearCollection({
            workspaceId: workspaceId,
            requestId: requestId,
            expectedRevision: expectedRevision,
            requestDigest: requestDigest,
        });
        this.logCommit(workspaceId, requestId, result);
        return result;
    }

    private logCommit(workspaceId: string, requestId: string, result: WorkspaceMemoryCommitResult): void {
        getCoreLogger().info(
            `[WORKSPACE MEMORY] op=${result.operation} workspaceId=${workspaceId} requestId=${requestId} entryId=${result.entryId ?? 'none'} revision=${result.revision} replayed=${result.replayed}`,
        );
    }
}
