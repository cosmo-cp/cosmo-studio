import { inject, injectable } from 'inversify';
import { UserProfileService } from 'core/services/UserProfileService';
import { WorkspaceMemoryService } from 'core/services/WorkspaceMemoryService';
import { WorkspaceService } from 'core/services/WorkspaceService';
import {
    formatEntryMarkdown,
    formatExportHeaderMarkdown,
    proposeExportFilename,
} from 'core/services/workspace-memory/markdown';
import {
    classifyWorkspaceSnapshot,
    computeCanonicalDigest,
    hasLoneSurrogate,
    hasNulByte,
    normalizeLineEndings,
    scanMemoryContentForSecrets,
    validateMemoryBody,
    validateMemoryTitle,
    validateSourceInputs,
} from 'core/services/workspace-memory/validation';
import { CORETYPES } from 'core/types/types';
import {
    WORKSPACE_MEMORY_BODY_MAX_BYTES,
    WORKSPACE_MEMORY_PAGE_MAX_LIMIT,
    WORKSPACE_MEMORY_PREVIEW_ENABLED,
    WorkspaceMemoryError,
    type WorkspaceMemoryBody,
    type WorkspaceMemoryCommitResult,
    type WorkspaceMemoryDetail,
    type WorkspaceMemoryFailure,
    type WorkspaceMemoryKind,
    type WorkspaceMemoryListInput,
    type WorkspaceMemoryListResult,
    type WorkspaceMemoryOperation,
    type WorkspaceMemoryRelocationChoice,
    type WorkspaceMemorySourceInput,
    type WorkspaceMemorySummary,
    type WorkspaceSnapshot,
} from 'core/types/workspace-memory';
import { TYPES } from '../../types';
import { AcpAgentRuntimeService } from '../AcpAgentRuntimeService';
import { WorkspaceExecutionLockService } from '../WorkspaceExecutionLockService';
import { ReviewRegistry } from './ReviewRegistry';
import { WorkspaceMemoryDispatchGate } from './WorkspaceMemoryDispatchGate';
import type { WorkspaceMemoryExportDeliveryResult, WorkspaceMemoryExportSink } from './WorkspaceMemoryExportSink';

export type WorkspaceMemoryResult<T> = { ok: true; data: T } | WorkspaceMemoryFailure;

export type WorkspaceMemoryChange =
    | {
          action: 'create';
          entryId: string;
          kind: WorkspaceMemoryKind;
          title: string;
          body: WorkspaceMemoryBody;
          captureId?: string;
          draftId?: string;
          confirmedTarget?: boolean;
      }
    | {
          action: 'edit';
          entryId: string;
          expectedVersion: number;
          title: string;
          body: WorkspaceMemoryBody;
          draftId?: string;
      }
    | {
          action: 'replace';
          entryId: string;
          expectedVersion: number;
          successorId: string;
          title: string;
          body: WorkspaceMemoryBody;
          captureId?: string;
          confirmedTarget?: boolean;
      }
    | {
          action: 'archive' | 'restore' | 'delete';
          entryId: string;
          expectedVersion: number;
      }
    | {
          action: 'clear' | 'unregister';
          expectedRevision: number;
      }
    | {
          action: 'relocate';
          expectedRevision: number;
          proposedPath: string;
          choice: WorkspaceMemoryRelocationChoice;
      };

export interface WorkspaceMemoryOverviewResponse {
    revision: number;
    epoch: string;
    reachable: boolean;
    activeBrief: WorkspaceMemorySummary | null;
    latestHandover: WorkspaceMemorySummary | null;
    recentDecisions: WorkspaceMemorySummary[];
    entryCount: number;
    taskAttention:
        | { available: true; total: number; pending: number; running: number; failed: number; blocked: number }
        | { available: false };
    previewEnabled: boolean;
    supportedActions: string[];
}

export interface WorkspaceMemoryCaptureResponse {
    captureId: string;
    expiresAt: string;
    candidateText: string;
    sourceLabel: string;
    requiresTargetConfirmation: boolean;
    role: 'user' | 'assistant';
}

export interface WorkspaceMemoryPrepareWriteResponse {
    ticket: string;
    expiresAt: string;
    operation: WorkspaceMemoryOperation;
    revision: number;
    epoch: string;
    affectedCount: number;
    warnings: string[];
    nextLatestHandover: WorkspaceMemorySummary | null;
    normalizedTitle?: string;
    canonicalDigest: string;
}

export interface WorkspaceMemoryPrepareExportResponse {
    exportId: string;
    revision: number;
    itemCount: number;
    proposedFilename: string;
    expiresAt: string;
    scope: 'single' | 'all';
}

export interface CaptureHandlePayload {
    chatId: string;
    messageId: string;
    role: 'user' | 'assistant';
    requiresTargetConfirmation: boolean;
    candidateText: string;
    rangeStart: number;
    rangeEnd: number;
}

export interface WriteTicketPayload {
    requestId: string;
    operation: WorkspaceMemoryOperation;
    canonicalDigest: string;
    expectedRevision: number;
    oldPath?: string;
    newPath?: string;
    relocationChoice?: WorkspaceMemoryRelocationChoice;
    captureId?: string;
    draftId?: string;
    sources?: WorkspaceMemorySourceInput[];
    confirmUnassignedSource?: boolean;
}

export interface ExportHandlePayload {
    entryId?: string;
    expectedRevision: number;
    itemCount: number;
    proposedFilename: string;
    workspaceName: string;
}

export interface DraftHandlePayload {
    kind: 'brief' | 'handover';
    sources: WorkspaceMemorySourceInput[];
    evidenceTaskIds: string[];
    origin: 'assisted';
}

const utf8Encoder = new TextEncoder();

function toFailure(error: unknown): WorkspaceMemoryFailure {
    if (error instanceof WorkspaceMemoryError) {
        return error.toFailure();
    }
    return {
        ok: false,
        code: 'STORAGE_FAILED',
        message: 'Workspace memory operation failed.',
        retryable: false,
    };
}

function isSplitSurrogateBoundary(text: string, index: number): boolean {
    if (index <= 0 || index >= text.length) {
        return false;
    }
    const prev = text.charCodeAt(index - 1);
    const curr = text.charCodeAt(index);
    return prev >= 0xd800 && prev <= 0xdbff && curr >= 0xdc00 && curr <= 0xdfff;
}

@injectable()
export class MemoryApplicationService {
    private readonly activeExports = new Map<string, AbortController>();
    private readonly activeGenerations = new Map<string, { callerId: string; controller: AbortController }>();

    constructor(
        @inject(CORETYPES.WorkspaceMemoryService)
        private readonly memoryService: WorkspaceMemoryService,
        @inject(CORETYPES.WorkspaceService)
        private readonly workspaceService: WorkspaceService,
        @inject(CORETYPES.UserProfileService)
        private readonly userProfileService: UserProfileService,
        @inject(TYPES.WorkspaceExecutionLockService)
        private readonly workspaceLockService: WorkspaceExecutionLockService,
        @inject(TYPES.AcpAgentRuntimeService)
        private readonly acpAgentRuntimeService: AcpAgentRuntimeService,
        @inject(TYPES.WorkspaceMemoryDispatchGate)
        private readonly dispatchGate: WorkspaceMemoryDispatchGate,
        @inject(TYPES.WorkspaceMemoryReviewRegistry)
        private readonly reviewRegistry: ReviewRegistry,
        @inject(TYPES.WorkspaceMemoryExportSink)
        private readonly exportSink: WorkspaceMemoryExportSink,
    ) {}

    /**
     * Checks whether the opt-in Workspace Memory preview flag is enabled without affecting management/export safety.
     */
    public async isPreviewEnabled(): Promise<boolean> {
        const flags = await this.userProfileService.getExperimentalFlags();
        if (typeof flags.workspaceMemory === 'boolean') {
            return flags.workspaceMemory;
        }
        return WORKSPACE_MEMORY_PREVIEW_ENABLED;
    }

    /**
     * Returns current feature availability flags for Workspace Memory and independent Tasks integration.
     */
    public async getFeatureState(): Promise<WorkspaceMemoryResult<{ previewEnabled: boolean; tasksEnabled: boolean }>> {
        try {
            const flags = await this.userProfileService.getExperimentalFlags();
            const previewEnabled =
                typeof flags.workspaceMemory === 'boolean' ? flags.workspaceMemory : WORKSPACE_MEMORY_PREVIEW_ENABLED;
            return {
                ok: true,
                data: {
                    previewEnabled: previewEnabled,
                    tasksEnabled: Boolean(flags.tasks),
                },
            };
        } catch (error) {
            return toFailure(error);
        }
    }

    /**
     * Registers an active generation abort controller so cancel() can stop in-flight draft calls.
     */
    public registerActiveGeneration(operationId: string, callerId: string, controller: AbortController): void {
        this.activeGenerations.set(operationId, { callerId: callerId, controller: controller });
    }

    /**
     * Clears a finished or aborted generation abort controller from tracking.
     */
    public unregisterActiveGeneration(operationId: string): void {
        this.activeGenerations.delete(operationId);
    }

    /**
     * Builds the workspace memory overview including reachability, active brief, latest handover, and task indicators.
     */
    public async overview(workspaceId: string): Promise<WorkspaceMemoryResult<WorkspaceMemoryOverviewResponse>> {
        try {
            const ws = await this.workspaceService.get(workspaceId);
            if (!ws) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
            }
            const overview = await this.memoryService.getOverview(workspaceId);
            if (!overview) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
            }
            const reachability = await this.workspaceService.validateReachability(workspaceId);
            const flags = await this.userProfileService.getExperimentalFlags();
            const previewEnabled =
                typeof flags.workspaceMemory === 'boolean' ? flags.workspaceMemory : WORKSPACE_MEMORY_PREVIEW_ENABLED;

            let taskAttention: WorkspaceMemoryOverviewResponse['taskAttention'] = { available: false };
            if (flags.tasks) {
                const counts = await this.memoryService.getTaskAttentionCounts(workspaceId);
                taskAttention = { available: true, ...counts };
            }

            const supportedActions = [
                'create',
                'edit',
                'replace',
                'archive',
                'restore',
                'delete',
                'clear',
                'export',
                'capture',
            ];
            if (previewEnabled) {
                supportedActions.push('generate_draft', 'continue_with_memory');
            }

            return {
                ok: true,
                data: {
                    revision: overview.revision,
                    epoch: overview.epoch,
                    reachable: reachability.reachable,
                    activeBrief: overview.activeBrief,
                    latestHandover: overview.latestHandover,
                    recentDecisions: overview.recentDecisions,
                    entryCount: overview.entryCount,
                    taskAttention: taskAttention,
                    previewEnabled: previewEnabled,
                    supportedActions: supportedActions,
                },
            };
        } catch (error) {
            return toFailure(error);
        }
    }

    /**
     * Lists scoped summaries with literal substring search and revision-bound cursor pagination.
     */
    public async list(input: WorkspaceMemoryListInput): Promise<WorkspaceMemoryResult<WorkspaceMemoryListResult>> {
        try {
            const result = await this.memoryService.list(input);
            if (!result) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
            }
            return { ok: true, data: result };
        } catch (error) {
            return toFailure(error);
        }
    }

    /**
     * Fetches a single memory entry scoped to its workspace with freshly resolved provenance.
     */
    public async detail(
        workspaceId: string,
        entryId: string,
    ): Promise<WorkspaceMemoryResult<{ revision: number; entry: WorkspaceMemoryDetail }>> {
        try {
            const result = await this.memoryService.getDetail(workspaceId, entryId);
            if (!result) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
            }
            return { ok: true, data: result };
        } catch (error) {
            return toFailure(error);
        }
    }

    /**
     * Prepares a reviewed capture preview from persisted user or visible assistant text, rejecting ambiguous legacy provenance.
     */
    public async capture(
        input: {
            workspaceId: string;
            chatId: string;
            messageId: string;
            range?: { start: number; end: number };
        },
        callerId: string,
    ): Promise<WorkspaceMemoryResult<WorkspaceMemoryCaptureResponse>> {
        try {
            const wsState = await this.memoryService.getState(input.workspaceId);
            if (!wsState) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
            }

            const msg = await this.memoryService.getMessageForCapture(input.chatId, input.messageId);
            if (!msg) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Source message is unavailable.');
            }
            if (msg.role !== 'user' && msg.role !== 'assistant') {
                throw new WorkspaceMemoryError(
                    'INVALID_INPUT',
                    'Only user or visible assistant messages can be captured.',
                );
            }

            const classification = classifyWorkspaceSnapshot(msg.workspaceSnapshot);
            let requiresTargetConfirmation = false;
            if (classification === 'legacy' || classification === 'uncertain') {
                throw new WorkspaceMemoryError(
                    'SOURCE_UNCERTAIN',
                    'This message has uncertain workspace ownership. Create a manual memory entry instead.',
                );
            }
            if (classification === 'unassigned') {
                if (msg.chatWorkspaceId !== null && msg.chatWorkspaceId !== input.workspaceId) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Source message is unavailable in this workspace.');
                }
                requiresTargetConfirmation = true;
            } else {
                const snapshot = msg.workspaceSnapshot as WorkspaceSnapshot;
                if (snapshot.registrationId !== input.workspaceId) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Source message is unavailable in this workspace.');
                }
                if (snapshot.registrationEpoch !== wsState.epoch) {
                    throw new WorkspaceMemoryError(
                        'SOURCE_UNCERTAIN',
                        'This message belongs to an earlier workspace epoch. Create a manual memory entry instead.',
                    );
                }
                if (msg.chatWorkspaceId !== input.workspaceId) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Source message is unavailable in this workspace.');
                }
            }

            const rawText = msg.text;
            if (hasNulByte(rawText) || hasLoneSurrogate(rawText)) {
                throw new WorkspaceMemoryError('INVALID_INPUT', 'Source message contains invalid Unicode characters.');
            }

            let start = 0;
            let end = rawText.length;
            if (input.range) {
                start = input.range.start;
                end = input.range.end;
                if (
                    !Number.isSafeInteger(start) ||
                    !Number.isSafeInteger(end) ||
                    start < 0 ||
                    end <= start ||
                    end > rawText.length
                ) {
                    throw new WorkspaceMemoryError('INVALID_INPUT', 'Capture text range is out of bounds.', {
                        field: 'range',
                    });
                }
                if (isSplitSurrogateBoundary(rawText, start) || isSplitSurrogateBoundary(rawText, end)) {
                    throw new WorkspaceMemoryError(
                        'INVALID_INPUT',
                        'Capture range cannot split a Unicode surrogate pair.',
                        { field: 'range' },
                    );
                }
            }

            const candidateText = normalizeLineEndings(rawText.slice(start, end)).trim();
            if (candidateText.length === 0) {
                throw new WorkspaceMemoryError('INVALID_INPUT', 'Selected message text is empty.', { field: 'range' });
            }
            if (utf8Encoder.encode(candidateText).byteLength > WORKSPACE_MEMORY_BODY_MAX_BYTES) {
                throw new WorkspaceMemoryError(
                    'CAPACITY',
                    `Captured text exceeds ${WORKSPACE_MEMORY_BODY_MAX_BYTES} bytes. Select a smaller excerpt.`,
                    { field: 'range' },
                );
            }

            // Mandatory built-in secret scan regardless of whether optional guardrails are enabled.
            await scanMemoryContentForSecrets(candidateText, {});

            const record = this.reviewRegistry.issue<CaptureHandlePayload>({
                purpose: 'capture',
                callerId: callerId,
                workspaceId: input.workspaceId,
                epoch: wsState.epoch,
                payload: {
                    chatId: input.chatId,
                    messageId: input.messageId,
                    role: msg.role,
                    requiresTargetConfirmation: requiresTargetConfirmation,
                    candidateText: candidateText,
                    rangeStart: start,
                    rangeEnd: end,
                },
            });

            return {
                ok: true,
                data: {
                    captureId: record.handle,
                    expiresAt: new Date(record.expiresAt).toISOString(),
                    candidateText: candidateText,
                    sourceLabel: `${msg.role === 'user' ? 'User message' : 'Assistant reply'} (${msg.createdAt.slice(0, 10)})`,
                    requiresTargetConfirmation: requiresTargetConfirmation,
                    role: msg.role,
                },
            };
        } catch (error) {
            return toFailure(error);
        }
    }

    /**
     * Validates a proposed memory or lifecycle mutation, scans content for secrets, and issues a single-use ticket.
     */
    public async prepareWrite(
        input: {
            workspaceId: string;
            requestId: string;
            change: WorkspaceMemoryChange;
        },
        callerId: string,
    ): Promise<WorkspaceMemoryResult<WorkspaceMemoryPrepareWriteResponse>> {
        try {
            const ws = await this.workspaceService.get(input.workspaceId);
            if (!ws) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
            }
            const state = await this.memoryService.getState(input.workspaceId);
            if (!state) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
            }

            const change = input.change;
            const warnings: string[] = [];
            let affectedCount = 0;
            let nextLatestHandover: WorkspaceMemorySummary | null = null;
            let normalizedTitle: string | undefined;
            let canonicalDigest: string;
            let sources: WorkspaceMemorySourceInput[] | undefined;
            let confirmUnassignedSource = false;
            let oldPath: string | undefined;
            let newPath: string | undefined;
            let relocationChoice: WorkspaceMemoryRelocationChoice | undefined;
            let captureId: string | undefined;
            let draftId: string | undefined;

            switch (change.action) {
                case 'create': {
                    if (change.captureId && change.draftId) {
                        throw new WorkspaceMemoryError(
                            'INVALID_INPUT',
                            'captureId and draftId are mutually exclusive.',
                        );
                    }
                    const title = validateMemoryTitle(change.title);
                    const normalizedBody = validateMemoryBody(change.kind, change.body);
                    await scanMemoryContentForSecrets(title, normalizedBody.body);
                    normalizedTitle = title;

                    let origin: 'manual' | 'assisted' = 'manual';
                    if (change.captureId) {
                        const capture = this.reviewRegistry.get<CaptureHandlePayload>(
                            change.captureId,
                            'capture',
                            callerId,
                        );
                        if (!capture || capture.workspaceId !== input.workspaceId || capture.epoch !== state.epoch) {
                            throw new WorkspaceMemoryError('REVIEW_STALE', 'Capture preview has expired or changed.');
                        }
                        if (capture.payload.requiresTargetConfirmation && !change.confirmedTarget) {
                            throw new WorkspaceMemoryError(
                                'REVIEW_REQUIRED',
                                'Confirm the target workspace before saving an unassigned message.',
                                { field: 'confirmedTarget' },
                            );
                        }
                        captureId = change.captureId;
                        confirmUnassignedSource = capture.payload.requiresTargetConfirmation;
                        sources = validateSourceInputs([
                            {
                                kind: 'chat_message',
                                chatId: capture.payload.chatId,
                                messageId: capture.payload.messageId,
                            },
                        ]);
                    } else if (change.draftId) {
                        const draft = this.reviewRegistry.get<DraftHandlePayload>(change.draftId, 'draft', callerId);
                        if (!draft || draft.workspaceId !== input.workspaceId || draft.epoch !== state.epoch) {
                            throw new WorkspaceMemoryError(
                                'REVIEW_STALE',
                                'Generated draft preview has expired. Review or save manually.',
                            );
                        }
                        draftId = change.draftId;
                        origin = 'assisted';
                        sources = validateSourceInputs(draft.payload.sources);
                    } else {
                        sources = [{ kind: 'manual' }];
                    }

                    affectedCount = 1;
                    canonicalDigest = computeCanonicalDigest({
                        action: 'create',
                        entryId: change.entryId,
                        kind: change.kind,
                        title: title,
                        body: normalizedBody.body,
                        origin: origin,
                        sources: sources,
                        confirmUnassignedSource: confirmUnassignedSource,
                    });
                    break;
                }
                case 'edit': {
                    const existing = await this.memoryService.getDetail(input.workspaceId, change.entryId);
                    if (!existing) {
                        throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                    }
                    if (existing.entry.version !== change.expectedVersion) {
                        throw new WorkspaceMemoryError('CONFLICT', 'Memory entry changed. Reload and retry.', {
                            currentRevision: existing.revision,
                        });
                    }
                    if (existing.entry.status === 'superseded') {
                        throw new WorkspaceMemoryError('CONFLICT', 'Superseded entries are read-only.');
                    }
                    const title = validateMemoryTitle(change.title);
                    const normalizedBody = validateMemoryBody(existing.entry.kind, change.body);
                    await scanMemoryContentForSecrets(title, normalizedBody.body);
                    normalizedTitle = title;
                    if (change.draftId) {
                        const draft = this.reviewRegistry.get<DraftHandlePayload>(change.draftId, 'draft', callerId);
                        if (!draft || draft.workspaceId !== input.workspaceId || draft.epoch !== state.epoch) {
                            throw new WorkspaceMemoryError(
                                'REVIEW_STALE',
                                'Generated draft preview has expired. Review or save manually.',
                            );
                        }
                        draftId = change.draftId;
                    }
                    affectedCount = 1;
                    canonicalDigest = computeCanonicalDigest({
                        action: 'edit',
                        entryId: change.entryId,
                        expectedVersion: change.expectedVersion,
                        title: title,
                        body: normalizedBody.body,
                    });
                    break;
                }
                case 'replace': {
                    const existing = await this.memoryService.getDetail(input.workspaceId, change.entryId);
                    if (!existing) {
                        throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                    }
                    if (existing.entry.kind !== 'decision') {
                        throw new WorkspaceMemoryError('INVALID_INPUT', 'Only decisions can be replaced.');
                    }
                    if (existing.entry.version !== change.expectedVersion) {
                        throw new WorkspaceMemoryError('CONFLICT', 'Decision changed. Reload and retry.', {
                            currentRevision: existing.revision,
                        });
                    }
                    const title = validateMemoryTitle(change.title);
                    const normalizedBody = validateMemoryBody('decision', change.body);
                    await scanMemoryContentForSecrets(title, normalizedBody.body);
                    normalizedTitle = title;
                    if (change.captureId) {
                        const capture = this.reviewRegistry.get<CaptureHandlePayload>(
                            change.captureId,
                            'capture',
                            callerId,
                        );
                        if (!capture || capture.workspaceId !== input.workspaceId || capture.epoch !== state.epoch) {
                            throw new WorkspaceMemoryError('REVIEW_STALE', 'Capture preview has expired or changed.');
                        }
                        if (capture.payload.requiresTargetConfirmation && !change.confirmedTarget) {
                            throw new WorkspaceMemoryError(
                                'REVIEW_REQUIRED',
                                'Confirm the target workspace before saving an unassigned message.',
                            );
                        }
                        captureId = change.captureId;
                        confirmUnassignedSource = capture.payload.requiresTargetConfirmation;
                        sources = validateSourceInputs([
                            {
                                kind: 'chat_message',
                                chatId: capture.payload.chatId,
                                messageId: capture.payload.messageId,
                            },
                        ]);
                    } else {
                        sources = [{ kind: 'manual' }];
                    }
                    affectedCount = 2;
                    canonicalDigest = computeCanonicalDigest({
                        action: 'replace',
                        entryId: change.entryId,
                        expectedVersion: change.expectedVersion,
                        successorId: change.successorId,
                        title: title,
                        body: normalizedBody.body,
                        sources: sources,
                        confirmUnassignedSource: confirmUnassignedSource,
                    });
                    break;
                }
                case 'archive':
                case 'restore':
                case 'delete': {
                    const existing = await this.memoryService.getDetail(input.workspaceId, change.entryId);
                    if (!existing) {
                        throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                    }
                    if (existing.entry.version !== change.expectedVersion) {
                        throw new WorkspaceMemoryError('CONFLICT', 'Memory entry changed. Reload and retry.', {
                            currentRevision: existing.revision,
                        });
                    }
                    if (
                        (change.action === 'archive' || change.action === 'delete') &&
                        existing.entry.kind === 'handover' &&
                        existing.entry.status === 'active'
                    ) {
                        const overview = await this.memoryService.getOverview(input.workspaceId);
                        if (overview?.latestHandover?.id === existing.entry.id) {
                            nextLatestHandover = await this.memoryService.getNextLatestHandover(
                                input.workspaceId,
                                existing.entry.id,
                            );
                            if (nextLatestHandover) {
                                warnings.push(
                                    `Removing the latest handover will reveal an earlier handover: "${nextLatestHandover.title}".`,
                                );
                            }
                        }
                    }
                    if (change.action === 'delete') {
                        warnings.push(
                            'Deleting removes this live record. Prior messages, backups, and exports cannot be recalled.',
                        );
                    }
                    affectedCount = 1;
                    canonicalDigest = computeCanonicalDigest({
                        action: change.action,
                        entryId: change.entryId,
                        expectedVersion: change.expectedVersion,
                    });
                    break;
                }
                case 'clear': {
                    const overview = await this.memoryService.getOverview(input.workspaceId);
                    if (!overview) {
                        throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                    }
                    if (overview.revision !== change.expectedRevision) {
                        throw new WorkspaceMemoryError('CONFLICT', 'Workspace memory changed. Reload and retry.', {
                            currentRevision: overview.revision,
                        });
                    }
                    affectedCount = overview.entryCount;
                    warnings.push(
                        'Clearing removes all confirmed memory records for this workspace. Project files are untouched.',
                    );
                    canonicalDigest = computeCanonicalDigest({
                        action: 'clear',
                        expectedRevision: change.expectedRevision,
                    });
                    break;
                }
                case 'unregister': {
                    if (this.workspaceLockService.isWorkspaceBusy(ws.canonicalPath)) {
                        throw new WorkspaceMemoryError(
                            'BUSY',
                            'Cannot unregister workspace while an execution is running.',
                            { retryable: true },
                        );
                    }
                    const overview = await this.memoryService.getOverview(input.workspaceId);
                    if (!overview) {
                        throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                    }
                    if (overview.revision !== change.expectedRevision) {
                        throw new WorkspaceMemoryError('CONFLICT', 'Workspace memory changed. Reload and retry.', {
                            currentRevision: overview.revision,
                        });
                    }
                    affectedCount = overview.entryCount;
                    if (affectedCount > 0) {
                        warnings.push(
                            `Unregistering permanently removes ${affectedCount} memory record(s). Consider exporting first. Project files are untouched.`,
                        );
                    }
                    canonicalDigest = computeCanonicalDigest({
                        action: 'unregister',
                        expectedRevision: change.expectedRevision,
                    });
                    break;
                }
                case 'relocate': {
                    if (this.workspaceLockService.isWorkspaceBusy(ws.canonicalPath)) {
                        throw new WorkspaceMemoryError(
                            'BUSY',
                            'Cannot relocate workspace while an execution is running.',
                            { retryable: true },
                        );
                    }
                    const overview = await this.memoryService.getOverview(input.workspaceId);
                    if (!overview) {
                        throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                    }
                    if (overview.revision !== change.expectedRevision) {
                        throw new WorkspaceMemoryError('CONFLICT', 'Workspace memory changed. Reload and retry.', {
                            currentRevision: overview.revision,
                        });
                    }
                    oldPath = ws.canonicalPath;
                    newPath = change.proposedPath;
                    relocationChoice = change.choice;
                    affectedCount = overview.entryCount;
                    warnings.push(
                        change.choice === 'retain'
                            ? 'Retaining transfers existing memory entries to the new folder path; old message source links become unavailable.'
                            : 'Clearing removes all existing memory entries when moving to the new folder path.',
                    );
                    canonicalDigest = computeCanonicalDigest({
                        action: 'relocate',
                        expectedRevision: change.expectedRevision,
                        oldPath: oldPath,
                        proposedPath: newPath,
                        choice: change.choice,
                    });
                    break;
                }
            }

            const ticket = this.reviewRegistry.issue<WriteTicketPayload>({
                purpose: 'write',
                callerId: callerId,
                workspaceId: input.workspaceId,
                epoch: state.epoch,
                payload: {
                    requestId: input.requestId,
                    operation: change.action,
                    canonicalDigest: canonicalDigest,
                    expectedRevision: state.revision,
                    oldPath: oldPath,
                    newPath: newPath,
                    relocationChoice: relocationChoice,
                    captureId: captureId,
                    draftId: draftId,
                    sources: sources,
                    confirmUnassignedSource: confirmUnassignedSource,
                },
            });

            return {
                ok: true,
                data: {
                    ticket: ticket.handle,
                    expiresAt: new Date(ticket.expiresAt).toISOString(),
                    operation: change.action,
                    revision: state.revision,
                    epoch: state.epoch,
                    affectedCount: affectedCount,
                    warnings: warnings,
                    nextLatestHandover: nextLatestHandover,
                    ...(normalizedTitle !== undefined ? { normalizedTitle: normalizedTitle } : {}),
                    canonicalDigest: canonicalDigest,
                },
            };
        } catch (error) {
            return toFailure(error);
        }
    }

    /**
     * Commits a previously reviewed write ticket atomically under the per-workspace dispatch gate.
     * Always invalidates impacted review handles before releasing the gate.
     */
    public async commit(
        input: {
            workspaceId: string;
            requestId: string;
            ticket: string;
            change: WorkspaceMemoryChange;
        },
        callerId: string,
    ): Promise<WorkspaceMemoryResult<WorkspaceMemoryCommitResult>> {
        try {
            return await this.dispatchGate.runExclusive(input.workspaceId, async () => {
                // Per LLD, look up committed receipts before consuming transient tickets so retries replay cleanly after restart.
                const existingReceipt = await this.memoryService.findReceiptByRequestId(
                    input.workspaceId,
                    input.requestId,
                );
                if (existingReceipt) {
                    const replay = await this.resolveReceiptReplay(input.workspaceId, input.change, existingReceipt);
                    if (replay) {
                        return { ok: true, data: replay };
                    }
                }

                const record = this.reviewRegistry.reserve<WriteTicketPayload>(input.ticket, 'write', callerId);
                let committed = false;
                try {
                    if (record.workspaceId !== input.workspaceId || record.payload.requestId !== input.requestId) {
                        throw new WorkspaceMemoryError(
                            'REVIEW_STALE',
                            'Mutation ticket does not match this workspace or request.',
                        );
                    }
                    const change = input.change;
                    if (change.action !== record.payload.operation) {
                        throw new WorkspaceMemoryError('REVIEW_STALE', 'Mutation ticket does not match this action.');
                    }

                    const result = await this.executeCommitAction(
                        input.workspaceId,
                        input.requestId,
                        change,
                        record.payload,
                        callerId,
                    );
                    committed = true;
                    this.reviewRegistry.consume(input.ticket, 'write', callerId);
                    if (record.payload.captureId) {
                        this.reviewRegistry.cancel(record.payload.captureId, callerId);
                    }
                    if (record.payload.draftId) {
                        this.reviewRegistry.cancel(record.payload.draftId, callerId);
                    }
                    this.reviewRegistry.invalidateByWorkspace(input.workspaceId, ['turn', 'export', 'generation']);
                    return { ok: true, data: result };
                } finally {
                    if (!committed) {
                        this.reviewRegistry.release(input.ticket, 'write', callerId);
                    }
                }
            });
        } catch (error) {
            return toFailure(error);
        }
    }

    /**
     * Prepares a bounded single-entry or full-collection Markdown export pinned to the current revision.
     */
    public async prepareExport(
        input: {
            workspaceId: string;
            entryId?: string;
            expectedRevision: number;
        },
        callerId: string,
    ): Promise<WorkspaceMemoryResult<WorkspaceMemoryPrepareExportResponse>> {
        try {
            const ws = await this.workspaceService.get(input.workspaceId);
            if (!ws) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
            }
            const overview = await this.memoryService.getOverview(input.workspaceId);
            if (!overview) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
            }
            if (overview.revision !== input.expectedRevision) {
                throw new WorkspaceMemoryError('CONFLICT', 'Workspace memory changed. Reload before exporting.', {
                    retryable: true,
                    currentRevision: overview.revision,
                });
            }

            let itemCount = overview.entryCount;
            let entryTitle: string | undefined;
            if (input.entryId) {
                const detail = await this.memoryService.getDetail(input.workspaceId, input.entryId);
                if (!detail) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                }
                itemCount = 1;
                entryTitle = detail.entry.title;
            }

            const proposedFilename = proposeExportFilename(ws.name, entryTitle);
            const record = this.reviewRegistry.issue<ExportHandlePayload>({
                purpose: 'export',
                callerId: callerId,
                workspaceId: input.workspaceId,
                epoch: overview.epoch,
                payload: {
                    entryId: input.entryId,
                    expectedRevision: overview.revision,
                    itemCount: itemCount,
                    proposedFilename: proposedFilename,
                    workspaceName: ws.name,
                },
            });

            return {
                ok: true,
                data: {
                    exportId: record.handle,
                    revision: overview.revision,
                    itemCount: itemCount,
                    proposedFilename: proposedFilename,
                    expiresAt: new Date(record.expiresAt).toISOString(),
                    scope: input.entryId ? 'single' : 'all',
                },
            };
        } catch (error) {
            return toFailure(error);
        }
    }

    /**
     * Streams bounded Markdown pages through the host export sink without modifying source records on failure or cancel.
     */
    public async deliverExport(
        exportId: string,
        callerId: string,
    ): Promise<WorkspaceMemoryResult<WorkspaceMemoryExportDeliveryResult>> {
        let reserved = false;
        const abortController = new AbortController();
        try {
            const record = this.reviewRegistry.reserve<ExportHandlePayload>(exportId, 'export', callerId);
            reserved = true;
            this.activeExports.set(exportId, abortController);

            const payload = record.payload;
            const delivery = await this.exportSink.deliver({
                exportId: exportId,
                proposedFilename: payload.proposedFilename,
                callerId: callerId,
                signal: abortController.signal,
                writeChunks: async (write, signal) => {
                    let written = 0;
                    const writeChunk = async (chunk: string) => {
                        if (signal.aborted) {
                            throw new WorkspaceMemoryError('CANCELLED', 'Export was cancelled.');
                        }
                        await write(chunk);
                        written += utf8Encoder.encode(chunk).byteLength;
                    };

                    const header = formatExportHeaderMarkdown({
                        workspaceName: payload.workspaceName,
                        revision: payload.expectedRevision,
                        entryCount: payload.itemCount,
                        exportedAt: new Date().toISOString(),
                        scope: payload.entryId ? 'single' : 'all',
                    });
                    await writeChunk(header);

                    if (payload.entryId) {
                        const detail = await this.memoryService.getDetail(record.workspaceId, payload.entryId);
                        if (!detail || detail.revision !== payload.expectedRevision) {
                            throw new WorkspaceMemoryError(
                                'CONFLICT',
                                'Workspace memory changed during export. Prepare a fresh export.',
                                { retryable: true, currentRevision: detail?.revision },
                            );
                        }
                        await writeChunk(formatEntryMarkdown(detail.entry));
                        return written;
                    }

                    let cursor: { sequence: number; id: string } | undefined;
                    let first = true;
                    let count = 0;
                    while (true) {
                        if (signal.aborted) {
                            throw new WorkspaceMemoryError('CANCELLED', 'Export was cancelled.');
                        }
                        const page = await this.memoryService.listDetailsPage({
                            workspaceId: record.workspaceId,
                            expectedRevision: payload.expectedRevision,
                            cursor: cursor,
                            limit: WORKSPACE_MEMORY_PAGE_MAX_LIMIT,
                        });
                        for (const entry of page.items) {
                            if (!first) {
                                await writeChunk('\n---\n\n');
                            }
                            first = false;
                            await writeChunk(formatEntryMarkdown(entry));
                            count += 1;
                        }
                        if (!page.nextCursor) {
                            break;
                        }
                        cursor = page.nextCursor;
                        // Yield cooperatively between bounded pages so UI/RPC stays responsive.
                        await new Promise<void>((resolve) => {
                            setImmediate(resolve);
                        });
                    }
                    if (count === 0) {
                        await writeChunk('_No memory entries recorded for this workspace._\n');
                    }
                    return written;
                },
            });

            this.reviewRegistry.consume(exportId, 'export', callerId);
            return { ok: true, data: delivery };
        } catch (error) {
            if (reserved) {
                this.reviewRegistry.release(exportId, 'export', callerId);
            }
            return toFailure(error);
        } finally {
            this.activeExports.delete(exportId);
        }
    }

    /**
     * Cancels an active review handle, ticket, capture, draft, export, or in-flight draft generation.
     */
    public cancel(
        handle: string,
        callerId: string,
    ): WorkspaceMemoryResult<{ status: 'cancelled' | 'alreadySettled' | 'abortRequested' }> {
        const activeGen = this.activeGenerations.get(handle);
        if (activeGen && activeGen.callerId === callerId) {
            activeGen.controller.abort();
            return { ok: true, data: { status: 'abortRequested' } };
        }

        const activeExport = this.activeExports.get(handle);
        if (activeExport) {
            activeExport.abort();
            this.reviewRegistry.cancel(handle, callerId);
            return { ok: true, data: { status: 'abortRequested' } };
        }

        const status = this.reviewRegistry.cancel(handle, callerId);
        return { ok: true, data: { status: status } };
    }

    private async executeCommitAction(
        workspaceId: string,
        requestId: string,
        change: WorkspaceMemoryChange,
        ticket: WriteTicketPayload,
        callerId: string,
    ): Promise<WorkspaceMemoryCommitResult> {
        switch (change.action) {
            case 'create': {
                const title = validateMemoryTitle(change.title);
                const normalizedBody = validateMemoryBody(change.kind, change.body);
                const origin = ticket.draftId ? 'assisted' : 'manual';
                const sources = ticket.sources ?? [{ kind: 'manual' }];
                const digest = computeCanonicalDigest({
                    action: 'create',
                    entryId: change.entryId,
                    kind: change.kind,
                    title: title,
                    body: normalizedBody.body,
                    origin: origin,
                    sources: sources,
                    confirmUnassignedSource: Boolean(ticket.confirmUnassignedSource),
                });
                if (digest !== ticket.canonicalDigest) {
                    throw new WorkspaceMemoryError(
                        'REVIEW_STALE',
                        'Content changed after review. Prepare a fresh preview before saving.',
                    );
                }
                if (ticket.draftId && !this.reviewRegistry.get(ticket.draftId, 'draft', callerId)) {
                    throw new WorkspaceMemoryError('REVIEW_STALE', 'Draft expired before save.');
                }
                return this.memoryService.create({
                    workspaceId: workspaceId,
                    requestId: requestId,
                    entryId: change.entryId,
                    kind: change.kind,
                    title: title,
                    body: normalizedBody.body,
                    origin: origin,
                    sources: sources,
                    confirmUnassignedSource: Boolean(ticket.confirmUnassignedSource),
                });
            }
            case 'edit': {
                const existing = await this.memoryService.getDetail(workspaceId, change.entryId);
                if (!existing) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Memory entry is unavailable.');
                }
                const title = validateMemoryTitle(change.title);
                const normalizedBody = validateMemoryBody(existing.entry.kind, change.body);
                const digest = computeCanonicalDigest({
                    action: 'edit',
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                    title: title,
                    body: normalizedBody.body,
                });
                if (digest !== ticket.canonicalDigest) {
                    throw new WorkspaceMemoryError('REVIEW_STALE', 'Content changed after review. Prepare again.');
                }
                return this.memoryService.edit({
                    workspaceId: workspaceId,
                    requestId: requestId,
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                    title: title,
                    body: normalizedBody.body,
                });
            }
            case 'replace': {
                const title = validateMemoryTitle(change.title);
                const normalizedBody = validateMemoryBody('decision', change.body);
                const sources = ticket.sources ?? [{ kind: 'manual' }];
                const digest = computeCanonicalDigest({
                    action: 'replace',
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                    successorId: change.successorId,
                    title: title,
                    body: normalizedBody.body,
                    sources: sources,
                    confirmUnassignedSource: Boolean(ticket.confirmUnassignedSource),
                });
                if (digest !== ticket.canonicalDigest) {
                    throw new WorkspaceMemoryError('REVIEW_STALE', 'Content changed after review. Prepare again.');
                }
                return this.memoryService.replaceDecision({
                    workspaceId: workspaceId,
                    requestId: requestId,
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                    successorId: change.successorId,
                    title: title,
                    body: normalizedBody.body,
                    sources: sources,
                    confirmUnassignedSource: Boolean(ticket.confirmUnassignedSource),
                });
            }
            case 'archive': {
                const digest = computeCanonicalDigest({
                    action: 'archive',
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                });
                if (digest !== ticket.canonicalDigest) {
                    throw new WorkspaceMemoryError('REVIEW_STALE', 'Request changed after review.');
                }
                return this.memoryService.archive({
                    workspaceId: workspaceId,
                    requestId: requestId,
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                });
            }
            case 'restore': {
                const digest = computeCanonicalDigest({
                    action: 'restore',
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                });
                if (digest !== ticket.canonicalDigest) {
                    throw new WorkspaceMemoryError('REVIEW_STALE', 'Request changed after review.');
                }
                return this.memoryService.restore({
                    workspaceId: workspaceId,
                    requestId: requestId,
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                });
            }
            case 'delete': {
                const digest = computeCanonicalDigest({
                    action: 'delete',
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                });
                if (digest !== ticket.canonicalDigest) {
                    throw new WorkspaceMemoryError('REVIEW_STALE', 'Request changed after review.');
                }
                return this.memoryService.delete({
                    workspaceId: workspaceId,
                    requestId: requestId,
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                });
            }
            case 'clear': {
                const digest = computeCanonicalDigest({
                    action: 'clear',
                    expectedRevision: change.expectedRevision,
                });
                if (digest !== ticket.canonicalDigest) {
                    throw new WorkspaceMemoryError('REVIEW_STALE', 'Request changed after review.');
                }
                return this.memoryService.clear({
                    workspaceId: workspaceId,
                    requestId: requestId,
                    expectedRevision: change.expectedRevision,
                });
            }
            case 'unregister': {
                const digest = computeCanonicalDigest({
                    action: 'unregister',
                    expectedRevision: change.expectedRevision,
                });
                if (digest !== ticket.canonicalDigest) {
                    throw new WorkspaceMemoryError('REVIEW_STALE', 'Request changed after review.');
                }
                const ws = await this.workspaceService.get(workspaceId);
                if (!ws) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                }
                if (this.workspaceLockService.isWorkspaceBusy(ws.canonicalPath)) {
                    throw new WorkspaceMemoryError('BUSY', 'Workspace is currently in use.', { retryable: true });
                }
                this.acpAgentRuntimeService.evictWorkspace(ws.canonicalPath);
                const deleted = await this.workspaceService.delete(workspaceId, {
                    expectedRevision: change.expectedRevision,
                    requestId: requestId,
                });
                if (!deleted) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                }
                return {
                    operation: 'unregister',
                    revision: change.expectedRevision + 1,
                    epoch: workspaceId,
                    replayed: false,
                };
            }
            case 'relocate': {
                const digest = computeCanonicalDigest({
                    action: 'relocate',
                    expectedRevision: change.expectedRevision,
                    oldPath: ticket.oldPath,
                    proposedPath: change.proposedPath,
                    choice: change.choice,
                });
                if (digest !== ticket.canonicalDigest) {
                    throw new WorkspaceMemoryError('REVIEW_STALE', 'Relocation request changed after review.');
                }
                const ws = await this.workspaceService.get(workspaceId);
                if (!ws) {
                    throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace is unavailable.');
                }
                if (this.workspaceLockService.isWorkspaceBusy(ws.canonicalPath)) {
                    throw new WorkspaceMemoryError('BUSY', 'Workspace is currently in use.', { retryable: true });
                }
                const updated = await this.workspaceService.relocatePath(workspaceId, change.proposedPath, {
                    memoryRelocation: {
                        choice: change.choice,
                        expectedRevision: change.expectedRevision,
                        expectedOldPath: ticket.oldPath ?? ws.canonicalPath,
                        expectedNewPath: change.proposedPath,
                        requestId: requestId,
                    },
                });
                this.acpAgentRuntimeService.evictWorkspace(ws.canonicalPath);
                const state = await this.memoryService.getState(updated.id);
                return {
                    operation: 'relocate',
                    revision: state?.revision ?? change.expectedRevision + 1,
                    epoch: state?.epoch ?? updated.id,
                    replayed: false,
                };
            }
        }
    }

    private async resolveReceiptReplay(
        workspaceId: string,
        change: WorkspaceMemoryChange,
        receipt: {
            operation: WorkspaceMemoryOperation;
            requestDigest: string;
            resultRevision: number;
            epoch: string;
            resultId: string | null;
            resultVersion: number | null;
            expiresAt: Date;
        },
    ): Promise<WorkspaceMemoryCommitResult | null> {
        if (receipt.expiresAt.getTime() < Date.now()) {
            throw new WorkspaceMemoryError('CONFLICT', 'Retry window for this request has expired.', {
                currentRevision: receipt.resultRevision,
                reason: 'receipt_expired',
            });
        }
        if (receipt.operation !== change.action) {
            throw new WorkspaceMemoryError('CONFLICT', 'Request ID was already used for a different payload.', {
                currentRevision: receipt.resultRevision,
                reason: 'request_id_conflict',
            });
        }

        let candidateDigest: string | undefined;
        switch (change.action) {
            case 'create': {
                if (!change.captureId && !change.draftId) {
                    const title = validateMemoryTitle(change.title);
                    const normalizedBody = validateMemoryBody(change.kind, change.body);
                    const sources = validateSourceInputs([{ kind: 'manual' }]);
                    candidateDigest = computeCanonicalDigest({
                        action: 'create',
                        entryId: change.entryId,
                        kind: change.kind,
                        origin: 'manual',
                        title: title,
                        body: normalizedBody.body,
                        sources: sources,
                        confirmUnassignedSource: false,
                    });
                }
                break;
            }
            case 'edit': {
                const existing = await this.memoryService.getDetail(workspaceId, change.entryId);
                if (existing) {
                    const title = validateMemoryTitle(change.title);
                    const normalizedBody = validateMemoryBody(existing.entry.kind, change.body);
                    candidateDigest = computeCanonicalDigest({
                        action: 'edit',
                        entryId: change.entryId,
                        expectedVersion: change.expectedVersion,
                        title: title,
                        body: normalizedBody.body,
                    });
                }
                break;
            }
            case 'replace': {
                if (!change.captureId) {
                    const title = validateMemoryTitle(change.title);
                    const normalizedBody = validateMemoryBody('decision', change.body);
                    const sources = validateSourceInputs([{ kind: 'manual' }]);
                    candidateDigest = computeCanonicalDigest({
                        action: 'replace',
                        entryId: change.entryId,
                        expectedVersion: change.expectedVersion,
                        successorId: change.successorId,
                        title: title,
                        body: normalizedBody.body,
                        sources: sources,
                        confirmUnassignedSource: false,
                    });
                }
                break;
            }
            case 'archive':
            case 'restore':
            case 'delete': {
                candidateDigest = computeCanonicalDigest({
                    action: change.action,
                    entryId: change.entryId,
                    expectedVersion: change.expectedVersion,
                });
                break;
            }
            case 'clear': {
                candidateDigest = computeCanonicalDigest({
                    action: 'clear',
                    expectedRevision: change.expectedRevision,
                });
                break;
            }
            default:
                // Relocate/unregister digests include host-resolved fields; defer to ticket or transaction check.
                return null;
        }

        if (!candidateDigest) {
            return null;
        }
        if (candidateDigest !== receipt.requestDigest) {
            throw new WorkspaceMemoryError('CONFLICT', 'Request ID was already used for a different payload.', {
                currentRevision: receipt.resultRevision,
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
}
