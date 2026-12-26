/** Generated WorkspaceMemoryApi transport surface. The controller owns validation and execution. */
import type {
    WorkspaceMemoryWorkspaceRequest,
    WorkspaceMemoryListInput,
    WorkspaceMemoryDetailRequest,
    WorkspaceMemoryCaptureRequest,
    WorkspaceMemoryPrepareWriteRequest,
    WorkspaceMemoryCommitRequest,
    WorkspaceMemoryPrepareExportRequest,
    WorkspaceMemoryDeliverExportRequest,
    WorkspaceMemoryCancelRequest,
    WorkspaceMemoryFeatureStateResult,
    WorkspaceMemoryOverviewApiResult,
    WorkspaceMemoryListApiResult,
    WorkspaceMemoryDetailApiResult,
    WorkspaceMemoryCaptureApiResult,
    WorkspaceMemoryPrepareWriteApiResult,
    WorkspaceMemoryCommitApiResult,
    WorkspaceMemoryPrepareExportApiResult,
    WorkspaceMemoryDeliverExportApiResult,
    WorkspaceMemoryCancelApiResult,
} from 'core/types/workspace-memory';

export interface WorkspaceMemoryApi {
    /** Returns Workspace Memory preview availability and Tasks flag status. */
    getFeatureState(): Promise<WorkspaceMemoryFeatureStateResult>;
    /** Returns the workspace memory overview summary and live attention counts. */
    overview(input: WorkspaceMemoryWorkspaceRequest): Promise<WorkspaceMemoryOverviewApiResult>;
    /** Lists memory summaries using literal substring search and revision-bound pagination. */
    list(input: WorkspaceMemoryListInput): Promise<WorkspaceMemoryListApiResult>;
    /** Returns full entry details with freshly resolved source availability. */
    detail(input: WorkspaceMemoryDetailRequest): Promise<WorkspaceMemoryDetailApiResult>;
    /** Prepares a reviewed capture preview from persisted visible message text. */
    capture(input: WorkspaceMemoryCaptureRequest): Promise<WorkspaceMemoryCaptureApiResult>;
    /** Validates a proposed memory or lifecycle mutation and issues a single-use ticket. */
    prepareWrite(input: WorkspaceMemoryPrepareWriteRequest): Promise<WorkspaceMemoryPrepareWriteApiResult>;
    /** Commits a reviewed write ticket atomically with receipt-based idempotency. */
    commit(input: WorkspaceMemoryCommitRequest): Promise<WorkspaceMemoryCommitApiResult>;
    /** Prepares a revision-pinned Markdown export handle for one entry or the full collection. */
    prepareExport(input: WorkspaceMemoryPrepareExportRequest): Promise<WorkspaceMemoryPrepareExportApiResult>;
    /** Delivers a prepared Markdown export through the active host sink. */
    deliverExport(input: WorkspaceMemoryDeliverExportRequest): Promise<WorkspaceMemoryDeliverExportApiResult>;
    /** Cancels an active review handle, ticket, draft, export, or generation operation. */
    cancel(input: WorkspaceMemoryCancelRequest): Promise<WorkspaceMemoryCancelApiResult>;
}
