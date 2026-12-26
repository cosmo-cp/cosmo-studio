'use client';

import type { BackendCacheHelpers } from '@/lib/store/backend-hooks';
import { useBackendMutation, useBackendQuery } from '@/lib/store/backend-hooks';
import { getHttpSessionId } from 'contracts/http-api/common';
import type {
    WorkspaceMemoryApiResult,
    WorkspaceMemoryCancelRequest,
    WorkspaceMemoryCaptureRequest,
    WorkspaceMemoryCommitRequest,
    WorkspaceMemoryDeliverExportRequest,
    WorkspaceMemoryFailure,
    WorkspaceMemoryGenerateDraftRequest,
    WorkspaceMemoryListInput,
    WorkspaceMemoryPrepareDraftRequest,
    WorkspaceMemoryPrepareExportRequest,
    WorkspaceMemoryPrepareTurnRequest,
    WorkspaceMemoryPrepareWriteRequest,
} from 'core/types/workspace-memory';

const apiBase = process.env.NEXT_PUBLIC_COSMO_API_BASE ?? '/api';

export const workspaceMemoryKeys = {
    all: ['workspace-memory'] as const,
    featureState: () => {
        return ['workspace-memory', 'feature-state'] as const;
    },
    workspace: (workspaceId: string) => {
        return ['workspace-memory', 'ws', workspaceId] as const;
    },
    overview: (workspaceId: string | null) => {
        return ['workspace-memory', 'ws', workspaceId ?? '', 'overview'] as const;
    },
    list: (input: WorkspaceMemoryListInput | null) => {
        return [
            'workspace-memory',
            'ws',
            input?.workspaceId ?? '',
            'list',
            input?.kind ?? '',
            input?.status ?? '',
            input?.query ?? '',
            input?.cursor ?? '',
            input?.limit ?? 25,
        ] as const;
    },
    detail: (workspaceId: string | null, entryId: string | null) => {
        return ['workspace-memory', 'ws', workspaceId ?? '', 'detail', entryId ?? ''] as const;
    },
};

/**
 * Revalidates all cached queries scoped to a single workspace without disturbing other panels.
 */
export async function revalidateWorkspaceMemory(
    revalidateMatching: BackendCacheHelpers['revalidateMatching'],
    workspaceId: string,
): Promise<void> {
    await revalidateMatching((key) => {
        return Array.isArray(key) && key[0] === 'workspace-memory' && key[1] === 'ws' && key[2] === workspaceId;
    });
}

/**
 * Translates structured backend failures into concise, actionable renderer messages.
 */
export function formatWorkspaceMemoryFailure(failure: WorkspaceMemoryFailure): string {
    switch (failure.code) {
        case 'SECRET_DETECTED':
            return `Possible secret detected${failure.field ? ` in ${failure.field}` : ''}. Remove credentials or tokens before saving.`;
        case 'CONFLICT':
            return 'This memory changed elsewhere. Refresh and review the latest version before retrying.';
        case 'CURSOR_STALE':
            return 'The list changed while paging. Returned to the first page.';
        case 'REVIEW_REQUIRED':
            return 'Review and confirm this change before continuing.';
        case 'REVIEW_STALE':
            return 'This review expired or no longer matches the current state. Prepare a new review.';
        case 'SOURCE_UNCERTAIN':
            return failure.message || 'Message workspace ownership is uncertain. Create a manual entry instead.';
        case 'POLICY_BLOCKED':
            return failure.message || 'Blocked by safety guardrails.';
        case 'EXPORT_INTERRUPTED':
            return 'Export was interrupted before finishing. No memory entries were removed.';
        default:
            return failure.message || `Memory operation failed (${failure.code}).`;
    }
}

/**
 * Unwraps a WorkspaceMemoryApiResult or throws a descriptive error string for callers.
 */
export function unwrapWorkspaceMemoryResult<T>(result: WorkspaceMemoryApiResult<T>): T {
    if (result.ok) {
        return result.data;
    }
    throw new Error(formatWorkspaceMemoryFailure(result));
}

/**
 * Fetches server-side Workspace Memory preview and Tasks flag status.
 */
export function useWorkspaceMemoryFeatureStateQuery(enabled = true) {
    return useBackendQuery(
        workspaceMemoryKeys.featureState(),
        (appDataSource) => {
            return appDataSource.workspaceMemory.getFeatureState();
        },
        { skip: !enabled },
    );
}

/**
 * Fetches the workspace memory overview, active brief, latest handover, and live task attention counts.
 */
export function useWorkspaceMemoryOverviewQuery(workspaceId: string | null, enabled = true) {
    return useBackendQuery(
        workspaceMemoryKeys.overview(workspaceId),
        (appDataSource) => {
            if (!workspaceId) {
                return Promise.reject(new Error('Workspace ID is required.'));
            }
            return appDataSource.workspaceMemory.overview({ workspaceId: workspaceId });
        },
        { skip: !enabled || !workspaceId },
    );
}

/**
 * Lists paginated workspace memory entries using literal substring search.
 */
export function useWorkspaceMemoryListQuery(input: WorkspaceMemoryListInput | null, enabled = true) {
    return useBackendQuery(
        workspaceMemoryKeys.list(input),
        (appDataSource) => {
            if (!input?.workspaceId) {
                return Promise.reject(new Error('Workspace ID is required.'));
            }
            return appDataSource.workspaceMemory.list(input);
        },
        { skip: !enabled || !input?.workspaceId },
    );
}

/**
 * Loads full details and freshly resolved source availability for a single memory entry.
 */
export function useWorkspaceMemoryDetailQuery(workspaceId: string | null, entryId: string | null, enabled = true) {
    return useBackendQuery(
        workspaceMemoryKeys.detail(workspaceId, entryId),
        (appDataSource) => {
            if (!workspaceId || !entryId) {
                return Promise.reject(new Error('Workspace and entry IDs are required.'));
            }
            return appDataSource.workspaceMemory.detail({ workspaceId: workspaceId, entryId: entryId });
        },
        { skip: !enabled || !workspaceId || !entryId },
    );
}

/**
 * Prepares a reviewed message capture preview for the Remember flow.
 */
export function useCaptureMemoryMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to prepare message capture',
        run: (appDataSource, input: WorkspaceMemoryCaptureRequest) => {
            return appDataSource.workspaceMemory.capture(input);
        },
    });
}

/**
 * Validates a proposed memory or lifecycle change and obtains a single-use review ticket.
 */
export function usePrepareMemoryWriteMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to prepare memory change',
        run: (appDataSource, input: WorkspaceMemoryPrepareWriteRequest) => {
            return appDataSource.workspaceMemory.prepareWrite(input);
        },
    });
}

/**
 * Commits a previously reviewed write ticket and revalidates only the affected workspace cache.
 */
export function useCommitMemoryWriteMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to save memory change',
        run: (appDataSource, input: WorkspaceMemoryCommitRequest) => {
            return appDataSource.workspaceMemory.commit(input);
        },
        revalidate: async (arg, result, { revalidateMatching }) => {
            if (result.ok) {
                await revalidateWorkspaceMemory(revalidateMatching, arg.workspaceId);
            }
        },
    });
}

/**
 * Prepares a sanitized source excerpt and destination preview before draft generation.
 */
export function usePrepareMemoryDraftMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to prepare draft preview',
        run: (appDataSource, input: WorkspaceMemoryPrepareDraftRequest) => {
            return appDataSource.workspaceMemory.prepareDraft(input);
        },
    });
}

/**
 * Runs a single tool-free AI-assisted draft generation against a reviewed destination.
 */
export function useGenerateMemoryDraftMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to generate memory draft',
        run: (appDataSource, input: WorkspaceMemoryGenerateDraftRequest) => {
            return appDataSource.workspaceMemory.generateDraft(input);
        },
    });
}

/**
 * Prepares a budgeted exact reference block preview before a tool-free first text turn.
 */
export function usePrepareMemoryTurnMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to prepare memory context review',
        run: (appDataSource, input: WorkspaceMemoryPrepareTurnRequest) => {
            return appDataSource.workspaceMemory.prepareTurn(input);
        },
    });
}

/**
 * Prepares a revision-pinned Markdown export handle.
 */
export function usePrepareMemoryExportMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to prepare Markdown export',
        run: (appDataSource, input: WorkspaceMemoryPrepareExportRequest) => {
            return appDataSource.workspaceMemory.prepareExport(input);
        },
    });
}

/**
 * Delivers a prepared Markdown export through the active Electron or HTTP sink.
 */
export function useDeliverMemoryExportMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to deliver Markdown export',
        run: (appDataSource, input: WorkspaceMemoryDeliverExportRequest) => {
            return appDataSource.workspaceMemory.deliverExport(input);
        },
    });
}

/**
 * Cancels an active review handle, ticket, draft, export, or generation operation.
 */
export function useCancelMemoryHandleMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to cancel memory operation',
        run: (appDataSource, input: WorkspaceMemoryCancelRequest) => {
            return appDataSource.workspaceMemory.cancel(input);
        },
    });
}

/**
 * Redeems a single-use HTTP export token via same-origin POST and triggers a safe blob download.
 */
export async function redeemHttpWorkspaceMemoryExport(downloadToken: string, filename: string): Promise<void> {
    const base = apiBase.endsWith('/') ? apiBase.slice(0, -1) : apiBase;
    const response = await fetch(`${base}/workspace-memory/export/redeem`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'text/markdown',
            'x-cosmo-session': getHttpSessionId(),
        },
        body: JSON.stringify({ downloadToken: downloadToken }),
    });

    if (!response.ok) {
        let message = 'Export download failed or expired. No memory entries were removed.';
        try {
            const payload = (await response.json()) as { error?: string };
            if (payload.error) {
                message = payload.error;
            }
        } catch {
            // Keep default message when response body is not JSON.
        }
        throw new Error(message);
    }

    const markdown = await response.text();
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    try {
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = filename || 'workspace-memory.md';
        anchor.rel = 'noopener noreferrer';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}
