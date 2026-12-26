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
    WorkspaceMemoryPrepareDraftRequest,
    WorkspaceMemoryGenerateDraftRequest,
    WorkspaceMemoryPrepareTurnRequest,
    WorkspaceMemoryPrepareDraftApiResult,
    WorkspaceMemoryGenerateDraftApiResult,
    WorkspaceMemoryPrepareTurnApiResult,
} from 'core/types/workspace-memory';
import type { WorkspaceMemoryApi } from '../contracts/workspaceMemory';
import { callRpc } from './common';

export const workspaceMemoryHttpApi: WorkspaceMemoryApi = {
    /** Returns Workspace Memory preview availability and Tasks flag status. */
    getFeatureState: () => {
        return callRpc<WorkspaceMemoryFeatureStateResult>('workspaceMemory', 'getFeatureState', []);
    },
    /** Returns the workspace memory overview summary and live attention counts. */
    overview: (input: WorkspaceMemoryWorkspaceRequest) => {
        return callRpc<WorkspaceMemoryOverviewApiResult>('workspaceMemory', 'overview', [input]);
    },
    /** Lists memory summaries using literal substring search and revision-bound pagination. */
    list: (input: WorkspaceMemoryListInput) => {
        return callRpc<WorkspaceMemoryListApiResult>('workspaceMemory', 'list', [input]);
    },
    /** Returns full entry details with freshly resolved source availability. */
    detail: (input: WorkspaceMemoryDetailRequest) => {
        return callRpc<WorkspaceMemoryDetailApiResult>('workspaceMemory', 'detail', [input]);
    },
    /** Prepares a reviewed capture preview from persisted visible message text. */
    capture: (input: WorkspaceMemoryCaptureRequest) => {
        return callRpc<WorkspaceMemoryCaptureApiResult>('workspaceMemory', 'capture', [input]);
    },
    /** Validates a proposed memory or lifecycle mutation and issues a single-use ticket. */
    prepareWrite: (input: WorkspaceMemoryPrepareWriteRequest) => {
        return callRpc<WorkspaceMemoryPrepareWriteApiResult>('workspaceMemory', 'prepareWrite', [input]);
    },
    /** Commits a reviewed write ticket atomically with receipt-based idempotency. */
    commit: (input: WorkspaceMemoryCommitRequest) => {
        return callRpc<WorkspaceMemoryCommitApiResult>('workspaceMemory', 'commit', [input]);
    },
    /** Prepares a sanitized source-excerpt and destination preview before draft generation. */
    prepareDraft: (input: WorkspaceMemoryPrepareDraftRequest) => {
        return callRpc<WorkspaceMemoryPrepareDraftApiResult>('workspaceMemory', 'prepareDraft', [input]);
    },
    /** Executes a single tool-free AI-assisted draft generation against a reviewed destination. */
    generateDraft: (input: WorkspaceMemoryGenerateDraftRequest) => {
        return callRpc<WorkspaceMemoryGenerateDraftApiResult>('workspaceMemory', 'generateDraft', [input]);
    },
    /** Prepares a budgeted, exact reference block preview for a tool-free first text turn. */
    prepareTurn: (input: WorkspaceMemoryPrepareTurnRequest) => {
        return callRpc<WorkspaceMemoryPrepareTurnApiResult>('workspaceMemory', 'prepareTurn', [input]);
    },
    /** Prepares a revision-pinned Markdown export handle for one entry or the full collection. */
    prepareExport: (input: WorkspaceMemoryPrepareExportRequest) => {
        return callRpc<WorkspaceMemoryPrepareExportApiResult>('workspaceMemory', 'prepareExport', [input]);
    },
    /** Delivers a prepared Markdown export through the active host sink. */
    deliverExport: (input: WorkspaceMemoryDeliverExportRequest) => {
        return callRpc<WorkspaceMemoryDeliverExportApiResult>('workspaceMemory', 'deliverExport', [input]);
    },
    /** Cancels an active review handle, ticket, draft, export, or generation operation. */
    cancel: (input: WorkspaceMemoryCancelRequest) => {
        return callRpc<WorkspaceMemoryCancelApiResult>('workspaceMemory', 'cancel', [input]);
    },
};
