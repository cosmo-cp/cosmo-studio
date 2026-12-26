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
