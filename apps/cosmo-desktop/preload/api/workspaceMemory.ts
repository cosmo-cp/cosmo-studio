/** Generated WorkspaceMemoryApi transport surface. The controller owns validation and execution. */
import { ipcRenderer } from 'electron';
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
    WorkspaceMemoryPrepareDraftRequest,
    WorkspaceMemoryGenerateDraftRequest,
    WorkspaceMemoryPrepareTurnRequest,
} from 'core/types/workspace-memory';
import type { WorkspaceMemoryApi } from 'contracts/contracts/workspaceMemory';

export const workspaceMemoryApi: WorkspaceMemoryApi = {
    /** Returns Workspace Memory preview availability and Tasks flag status. */
    getFeatureState: () => {
        return ipcRenderer.invoke('workspaceMemory:getFeatureState');
    },
    /** Returns the workspace memory overview summary and live attention counts. */
    overview: (input: WorkspaceMemoryWorkspaceRequest) => {
        return ipcRenderer.invoke('workspaceMemory:overview', input);
    },
    /** Lists memory summaries using literal substring search and revision-bound pagination. */
    list: (input: WorkspaceMemoryListInput) => {
        return ipcRenderer.invoke('workspaceMemory:list', input);
    },
    /** Returns full entry details with freshly resolved source availability. */
    detail: (input: WorkspaceMemoryDetailRequest) => {
        return ipcRenderer.invoke('workspaceMemory:detail', input);
    },
    /** Prepares a reviewed capture preview from persisted visible message text. */
    capture: (input: WorkspaceMemoryCaptureRequest) => {
        return ipcRenderer.invoke('workspaceMemory:capture', input);
    },
    /** Validates a proposed memory or lifecycle mutation and issues a single-use ticket. */
    prepareWrite: (input: WorkspaceMemoryPrepareWriteRequest) => {
        return ipcRenderer.invoke('workspaceMemory:prepareWrite', input);
    },
    /** Commits a reviewed write ticket atomically with receipt-based idempotency. */
    commit: (input: WorkspaceMemoryCommitRequest) => {
        return ipcRenderer.invoke('workspaceMemory:commit', input);
    },
    /** Prepares a sanitized source-excerpt and destination preview before draft generation. */
    prepareDraft: (input: WorkspaceMemoryPrepareDraftRequest) => {
        return ipcRenderer.invoke('workspaceMemory:prepareDraft', input);
    },
    /** Executes a single tool-free AI-assisted draft generation against a reviewed destination. */
    generateDraft: (input: WorkspaceMemoryGenerateDraftRequest) => {
        return ipcRenderer.invoke('workspaceMemory:generateDraft', input);
    },
    /** Prepares a budgeted, exact reference block preview for a tool-free first text turn. */
    prepareTurn: (input: WorkspaceMemoryPrepareTurnRequest) => {
        return ipcRenderer.invoke('workspaceMemory:prepareTurn', input);
    },
    /** Prepares a revision-pinned Markdown export handle for one entry or the full collection. */
    prepareExport: (input: WorkspaceMemoryPrepareExportRequest) => {
        return ipcRenderer.invoke('workspaceMemory:prepareExport', input);
    },
    /** Delivers a prepared Markdown export through the active host sink. */
    deliverExport: (input: WorkspaceMemoryDeliverExportRequest) => {
        return ipcRenderer.invoke('workspaceMemory:deliverExport', input);
    },
    /** Cancels an active review handle, ticket, draft, export, or generation operation. */
    cancel: (input: WorkspaceMemoryCancelRequest) => {
        return ipcRenderer.invoke('workspaceMemory:cancel', input);
    },
};
