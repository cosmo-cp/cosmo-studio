export const WORKSPACE_MEMORY_PREVIEW_ENABLED = false;

export const WORKSPACE_MEMORY_TITLE_MAX_CODE_POINTS = 160;
export const WORKSPACE_MEMORY_BODY_MAX_BYTES = 16 * 1024;
export const WORKSPACE_MEMORY_MAX_SOURCES = 32;
export const WORKSPACE_MEMORY_PAGE_DEFAULT_LIMIT = 25;
export const WORKSPACE_MEMORY_PAGE_MAX_LIMIT = 50;
export const WORKSPACE_MEMORY_QUERY_MAX_LENGTH = 128;
export const WORKSPACE_MEMORY_RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;
export const WORKSPACE_MEMORY_MAX_SAFE_COUNTER = Number.MAX_SAFE_INTEGER;

export type WorkspaceMemoryKind = 'brief' | 'knowledge' | 'decision' | 'handover';
export type WorkspaceMemoryStatus = 'active' | 'archived' | 'superseded';
export type WorkspaceMemoryOrigin = 'manual' | 'assisted';
export type WorkspaceMemorySourceKind = 'chat_message' | 'task' | 'manual';
export type WorkspaceMemoryOperation =
    | 'create'
    | 'edit'
    | 'replace'
    | 'archive'
    | 'restore'
    | 'delete'
    | 'clear'
    | 'relocate'
    | 'unregister';

export type WorkspaceMemoryRelocationChoice = 'retain' | 'clear';

export type WorkspaceMemoryErrorCode =
    | 'INVALID_INPUT'
    | 'SECRET_DETECTED'
    | 'POLICY_BLOCKED'
    | 'UNAVAILABLE'
    | 'SOURCE_UNCERTAIN'
    | 'CONFLICT'
    | 'CURSOR_STALE'
    | 'REVIEW_REQUIRED'
    | 'REVIEW_STALE'
    | 'CAPACITY'
    | 'UNSUPPORTED'
    | 'BUSY'
    | 'CANCELLED'
    | 'TIMEOUT'
    | 'DELIVERY_UNKNOWN'
    | 'STORAGE_FAILED'
    | 'EXPORT_INTERRUPTED';

export interface WorkspaceSnapshot {
    path: string | null;
    registrationId?: string | null;
    registrationEpoch?: string | null;
}

export type WorkspaceSnapshotClassification = 'legacy' | 'unassigned' | 'bound' | 'uncertain';

export interface BriefBody {
    overview?: string;
    objectives?: string;
    constraints?: string;
    conventions?: string;
    terminology?: string;
    success?: string;
}

export interface DecisionBody {
    statement: string;
    rationale?: string;
}

export interface KnowledgeBody {
    text: string;
}

export interface HandoverBody {
    completed?: string;
    inProgress?: string;
    decisions?: string;
    blockers?: string;
    nextStep?: string;
    relatedWork?: string;
    unverified?: string;
}

export interface WorkspaceMemoryBodyByKind {
    brief: BriefBody;
    decision: DecisionBody;
    knowledge: KnowledgeBody;
    handover: HandoverBody;
}

export type WorkspaceMemoryBody = WorkspaceMemoryBodyByKind[WorkspaceMemoryKind];

export interface WorkspaceMemorySourceInput {
    kind: WorkspaceMemorySourceKind;
    chatId?: string | null;
    messageId?: string | null;
    taskId?: string | null;
}

export interface WorkspaceMemoryResolvedSource {
    ordinal: number;
    kind: WorkspaceMemorySourceKind;
    availability: 'available' | 'unavailable';
    unavailableReason?:
        | 'deleted'
        | 'epoch_mismatch'
        | 'workspace_mismatch'
        | 'legacy_snapshot'
        | 'uncertain_provenance'
        | 'reassigned';
    capturedAt: string;
    chatId?: string;
    messageId?: string;
    taskId?: string;
}

export interface WorkspaceMemorySummary {
    id: string;
    kind: WorkspaceMemoryKind;
    status: WorkspaceMemoryStatus;
    title: string;
    origin: WorkspaceMemoryOrigin;
    version: number;
    sequence: number;
    createdAt: string;
    updatedAt: string;
}

export interface WorkspaceMemoryDetail extends WorkspaceMemorySummary {
    body: WorkspaceMemoryBody;
    successorId?: string;
    sources: WorkspaceMemoryResolvedSource[];
}

export interface WorkspaceMemoryListInput {
    workspaceId: string;
    kind?: WorkspaceMemoryKind;
    status?: WorkspaceMemoryStatus;
    query?: string;
    cursor?: string;
    limit?: number;
}

export interface WorkspaceMemoryListResult {
    revision: number;
    items: WorkspaceMemorySummary[];
    nextCursor?: string;
}

export interface WorkspaceMemoryOverview {
    revision: number;
    epoch: string;
    activeBrief: WorkspaceMemorySummary | null;
    latestHandover: WorkspaceMemorySummary | null;
    recentDecisions: WorkspaceMemorySummary[];
    entryCount: number;
}

export interface WorkspaceMemoryCommitResult {
    operation: WorkspaceMemoryOperation;
    revision: number;
    epoch: string;
    entryId?: string;
    version?: number;
    replayed: boolean;
}

export interface WorkspaceMemoryRelocationGuard {
    choice: WorkspaceMemoryRelocationChoice;
    expectedRevision: number;
    expectedOldPath: string;
    expectedNewPath: string;
    requestId?: string;
}

export interface WorkspaceMemoryUpdateOptions {
    memoryRelocation?: WorkspaceMemoryRelocationGuard;
}

export interface WorkspaceMemoryDeleteOptions {
    expectedRevision?: number;
    requestId?: string;
}

export interface WorkspaceMemoryCreateInput<K extends WorkspaceMemoryKind = WorkspaceMemoryKind> {
    workspaceId: string;
    requestId: string;
    entryId: string;
    kind: K;
    title: string;
    body: WorkspaceMemoryBodyByKind[K];
    origin?: WorkspaceMemoryOrigin;
    sources?: WorkspaceMemorySourceInput[];
    confirmUnassignedSource?: boolean;
}

export interface WorkspaceMemoryEditInput<K extends WorkspaceMemoryKind = WorkspaceMemoryKind> {
    workspaceId: string;
    requestId: string;
    entryId: string;
    expectedVersion: number;
    title: string;
    body: WorkspaceMemoryBodyByKind[K];
}

export interface WorkspaceMemoryReplaceDecisionInput {
    workspaceId: string;
    requestId: string;
    entryId: string;
    expectedVersion: number;
    successorId: string;
    title: string;
    body: DecisionBody;
    sources?: WorkspaceMemorySourceInput[];
    confirmUnassignedSource?: boolean;
}

export interface WorkspaceMemoryTransitionInput {
    workspaceId: string;
    requestId: string;
    entryId: string;
    expectedVersion: number;
}

export interface WorkspaceMemoryClearInput {
    workspaceId: string;
    requestId: string;
    expectedRevision: number;
}

export interface WorkspaceMemorySourceReference {
    workspaceId: string;
    entryId: string;
    kind: WorkspaceMemoryKind;
    title: string;
    status: WorkspaceMemoryStatus;
    ordinal: number;
}

export interface WorkspaceMemoryFailure {
    ok: false;
    code: WorkspaceMemoryErrorCode;
    message: string;
    retryable: boolean;
    currentRevision?: number;
    field?: string;
    reason?: string;
}

/**
 * Domain error carrying structured workspace memory failure metadata so callers and transactions fail cleanly.
 */
export class WorkspaceMemoryError extends Error {
    public readonly code: WorkspaceMemoryErrorCode;
    public readonly retryable: boolean;
    public readonly currentRevision?: number;
    public readonly field?: string;
    public readonly reason?: string;

    constructor(
        code: WorkspaceMemoryErrorCode,
        message: string,
        options: {
            retryable?: boolean;
            currentRevision?: number;
            field?: string;
            reason?: string;
            cause?: unknown;
        } = {},
    ) {
        super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
        this.name = 'WorkspaceMemoryError';
        this.code = code;
        this.retryable = options.retryable ?? false;
        this.currentRevision = options.currentRevision;
        this.field = options.field;
        this.reason = options.reason;
    }

    /**
     * Serializes the failure into a transport-safe payload without internal stack details or raw content.
     */
    public toFailure(): WorkspaceMemoryFailure {
        return {
            ok: false,
            code: this.code,
            message: this.message,
            retryable: this.retryable,
            ...(this.currentRevision !== undefined ? { currentRevision: this.currentRevision } : {}),
            ...(this.field !== undefined ? { field: this.field } : {}),
            ...(this.reason !== undefined ? { reason: this.reason } : {}),
        };
    }
}

export type WorkspaceMemoryApiResult<T> = { ok: true; data: T } | WorkspaceMemoryFailure;

export interface WorkspaceMemoryFeatureState {
    previewEnabled: boolean;
    tasksEnabled: boolean;
}

export interface WorkspaceMemoryTaskAttentionAvailable {
    available: true;
    total: number;
    pending: number;
    running: number;
    failed: number;
    blocked: number;
}

export type WorkspaceMemoryTaskAttention = WorkspaceMemoryTaskAttentionAvailable | { available: false };

export interface WorkspaceMemoryOverviewResponse {
    revision: number;
    epoch: string;
    reachable: boolean;
    activeBrief: WorkspaceMemorySummary | null;
    latestHandover: WorkspaceMemorySummary | null;
    recentDecisions: WorkspaceMemorySummary[];
    entryCount: number;
    taskAttention: WorkspaceMemoryTaskAttention;
    previewEnabled: boolean;
    supportedActions: string[];
}

export interface WorkspaceMemoryDetailResponse {
    revision: number;
    entry: WorkspaceMemoryDetail;
}

export interface WorkspaceMemoryCaptureRequest {
    workspaceId: string;
    chatId: string;
    messageId: string;
    range?: { start: number; end: number };
}

export interface WorkspaceMemoryCaptureResponse {
    captureId: string;
    expiresAt: string;
    candidateText: string;
    sourceLabel: string;
    requiresTargetConfirmation: boolean;
    role: 'user' | 'assistant';
}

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

export interface WorkspaceMemoryPrepareWriteRequest {
    workspaceId: string;
    requestId: string;
    change: WorkspaceMemoryChange;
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

export interface WorkspaceMemoryCommitRequest {
    workspaceId: string;
    requestId: string;
    ticket: string;
    change: WorkspaceMemoryChange;
}

export interface WorkspaceMemoryPrepareExportRequest {
    workspaceId: string;
    entryId?: string;
    expectedRevision: number;
}

export interface WorkspaceMemoryPrepareExportResponse {
    exportId: string;
    revision: number;
    itemCount: number;
    proposedFilename: string;
    expiresAt: string;
    scope: 'single' | 'all';
}

export interface WorkspaceMemoryDeliverExportRequest {
    exportId: string;
}

export type WorkspaceMemoryExportDeliveryResponse =
    | {
          mode: 'desktop';
          status: 'saved' | 'cancelled';
          bytesWritten?: number;
      }
    | {
          mode: 'http';
          status: 'ready';
          downloadToken: string;
          filename: string;
          expiresAt: string;
      };

export interface WorkspaceMemoryCancelRequest {
    handle: string;
}

export interface WorkspaceMemoryCancelResponse {
    status: 'cancelled' | 'alreadySettled' | 'abortRequested';
}

export interface WorkspaceMemoryWorkspaceRequest {
    workspaceId: string;
}

export interface WorkspaceMemoryDetailRequest {
    workspaceId: string;
    entryId: string;
}

export type WorkspaceMemoryFeatureStateResult = WorkspaceMemoryApiResult<WorkspaceMemoryFeatureState>;
export type WorkspaceMemoryOverviewApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryOverviewResponse>;
export type WorkspaceMemoryListApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryListResult>;
export type WorkspaceMemoryDetailApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryDetailResponse>;
export type WorkspaceMemoryCaptureApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryCaptureResponse>;
export type WorkspaceMemoryPrepareWriteApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryPrepareWriteResponse>;
export type WorkspaceMemoryCommitApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryCommitResult>;
export type WorkspaceMemoryPrepareExportApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryPrepareExportResponse>;
export type WorkspaceMemoryDeliverExportApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryExportDeliveryResponse>;
export type WorkspaceMemoryCancelApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryCancelResponse>;

export interface WorkspaceMemorySelectionRef {
    entryId: string;
    version: number;
}

export interface WorkspaceMemoryDraftTaskEvidence {
    taskId: string;
    title: string;
    status: string;
}

export interface WorkspaceMemoryPrepareDraftRequest {
    workspaceId: string;
    kind: 'brief' | 'handover';
    sources: Array<{
        chatId: string;
        messageId: string;
        range?: { start: number; end: number };
    }>;
    modelIdentifier: string;
    personaId?: string;
}

export interface WorkspaceMemoryPrepareDraftResponse {
    reviewId: string;
    expiresAt: string;
    kind: 'brief' | 'handover';
    providerDisplayName: string;
    modelIdentifier: string;
    endpointIdentity: string;
    destinationClass: 'local' | 'remote' | 'unknown';
    sourceExcerpts: Array<{ chatId: string; messageId: string; role: string; text: string }>;
    omissions: Array<{ chatId?: string; messageId?: string; reason: string }>;
    warnings: string[];
    estimatedInputTokens: number;
    maxInputTokens: number;
}

export interface WorkspaceMemoryGenerateDraftRequest {
    reviewId: string;
    operationId: string;
}

export interface WorkspaceMemoryGenerateDraftResponse {
    draftId: string;
    expiresAt: string;
    kind: 'brief' | 'handover';
    title: string;
    body: BriefBody | HandoverBody;
    evidenceTaskIds: string[];
    unresolvedItems: string[];
    warnings: string[];
    structured: boolean;
}

export interface WorkspaceMemoryPrepareTurnRequest {
    workspaceId: string;
    chatId: string;
    userMessageId: string;
    text: string;
    modelIdentifier: string;
    personaId?: string;
    reasoningEffort?: 'low' | 'medium' | 'high' | null;
    mode: 'new' | 'continue';
    preferredHandoverId?: string;
    selection?: WorkspaceMemorySelectionRef[];
}

export interface WorkspaceMemoryPrepareTurnResponse {
    reviewId: string;
    expiresAt: string;
    revision: number;
    epoch: string;
    providerDisplayName: string;
    endpointIdentity: string;
    modelIdentifier: string;
    destinationClass: 'local' | 'remote' | 'unknown';
    warnings: string[];
    referenceBlock: string;
    blockBytes: number;
    estimatedTokens: number;
    maxMemoryTokens: number;
    remainingTokens: number;
    included: Array<{ id: string; kind: WorkspaceMemoryKind; title: string; version: number }>;
    omitted: Array<{ id: string; kind?: WorkspaceMemoryKind; title?: string; version?: number; reason: string }>;
    toolFreeDisclosed: boolean;
    supported: boolean;
    unsupportedReason?: string;
}

export type WorkspaceMemoryPrepareDraftApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryPrepareDraftResponse>;
export type WorkspaceMemoryGenerateDraftApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryGenerateDraftResponse>;
export type WorkspaceMemoryPrepareTurnApiResult = WorkspaceMemoryApiResult<WorkspaceMemoryPrepareTurnResponse>;

