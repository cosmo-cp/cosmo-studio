'use client';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type {
    WorkspaceMemoryChange,
    WorkspaceMemoryDetail,
    WorkspaceMemoryKind,
    WorkspaceMemoryPrepareWriteResponse,
    WorkspaceMemoryStatus,
} from 'core/types/workspace-memory';
import {
    AlertCircle,
    Archive,
    ArchiveRestore,
    ChevronLeft,
    ChevronRight,
    Download,
    Edit,
    FileDown,
    GitCommitHorizontal,
    Loader2,
    Plus,
    RefreshCw,
    Search,
    Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useWorkspaceMemoryState } from '../use-workspace-memory-state';
import {
    formatWorkspaceMemoryFailure,
    redeemHttpWorkspaceMemoryExport,
    useCancelMemoryHandleMutation,
    useCommitMemoryWriteMutation,
    useDeliverMemoryExportMutation,
    usePrepareMemoryExportMutation,
    usePrepareMemoryWriteMutation,
    useWorkspaceMemoryDetailQuery,
    useWorkspaceMemoryListQuery,
    useWorkspaceMemoryOverviewQuery,
} from '../workspace-memory-api';
import {
    MEMORY_KIND_LABELS,
    MemoryBodyDisplay,
    MemoryKindBadge,
    MemoryOriginBadge,
    MemoryStatusBadge,
} from './memory-body-fields';
import { MemoryEntryDialog, type MemoryEntryDialogMode } from './memory-entry-dialog';

interface WorkspaceMemoryPanelProps {
    workspaceId: string;
    workspaceName?: string;
}

interface PendingLifecycleAction {
    requestId: string;
    change: WorkspaceMemoryChange;
    review: WorkspaceMemoryPrepareWriteResponse;
    label: string;
}

/**
 * Self-contained, workspace-scoped Workspace Memory management panel reusable on the main page and side panes.
 */
export function WorkspaceMemoryPanel({ workspaceId, workspaceName }: WorkspaceMemoryPanelProps) {
    const state = useWorkspaceMemoryState(workspaceId);
    const overviewQuery = useWorkspaceMemoryOverviewQuery(workspaceId, true);
    const listQuery = useWorkspaceMemoryListQuery(
        {
            workspaceId: workspaceId,
            ...(state.kind ? { kind: state.kind } : {}),
            ...(state.status ? { status: state.status } : {}),
            ...(state.query.trim().length > 0 ? { query: state.query.trim() } : {}),
            ...(state.cursor ? { cursor: state.cursor } : {}),
            limit: 25,
        },
        true,
    );
    const detailQuery = useWorkspaceMemoryDetailQuery(
        workspaceId,
        state.selectedEntryId,
        Boolean(state.selectedEntryId),
    );

    const [prepareWrite, { isLoading: isPreparingAction }] = usePrepareMemoryWriteMutation();
    const [commitWrite, { isLoading: isCommittingAction }] = useCommitMemoryWriteMutation();
    const [prepareExport, { isLoading: isPreparingExport }] = usePrepareMemoryExportMutation();
    const [deliverExport, { isLoading: isDeliveringExport }] = useDeliverMemoryExportMutation();
    const [cancelHandle] = useCancelMemoryHandleMutation();

    const [entryDialogOpen, setEntryDialogOpen] = useState(false);
    const [entryDialogMode, setEntryDialogMode] = useState<MemoryEntryDialogMode>({ mode: 'create' });
    const [pendingAction, setPendingAction] = useState<PendingLifecycleAction | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [exportNotice, setExportNotice] = useState<string | null>(null);

    const overview = overviewQuery.data?.ok ? overviewQuery.data.data : null;
    const overviewFailure = overviewQuery.data && !overviewQuery.data.ok ? overviewQuery.data : null;
    const listResult = listQuery.data?.ok ? listQuery.data.data : null;
    const listFailure = listQuery.data && !listQuery.data.ok ? listQuery.data : null;
    const detail: WorkspaceMemoryDetail | null = detailQuery.data?.ok ? detailQuery.data.data.entry : null;
    const detailFailure = detailQuery.data && !detailQuery.data.ok ? detailQuery.data : null;

    // Reset transient errors and dialogs if workspace changes.
    useEffect(() => {
        void workspaceId;
        setEntryDialogOpen(false);
        setPendingAction(null);
        setActionError(null);
        setExportNotice(null);
    }, [workspaceId]);

    // If backend reports a stale pagination cursor, return cleanly to page 1.
    const { resetPagination } = state;
    useEffect(() => {
        if (listFailure?.code === 'CURSOR_STALE') {
            resetPagination();
            setActionError(formatWorkspaceMemoryFailure(listFailure));
        }
    }, [listFailure, resetPagination]);

    const openCreate = useCallback((initialKind?: WorkspaceMemoryKind) => {
        setActionError(null);
        setEntryDialogMode({ mode: 'create', initialKind: initialKind });
        setEntryDialogOpen(true);
    }, []);

    const openEdit = useCallback((entry: WorkspaceMemoryDetail) => {
        setActionError(null);
        setEntryDialogMode({ mode: 'edit', entry: entry });
        setEntryDialogOpen(true);
    }, []);

    const openReplace = useCallback((entry: WorkspaceMemoryDetail) => {
        setActionError(null);
        setEntryDialogMode({ mode: 'replace', entry: entry });
        setEntryDialogOpen(true);
    }, []);

    const requestLifecycleAction = useCallback(
        async (change: WorkspaceMemoryChange, label: string) => {
            const genToken = state.captureGeneration();
            setActionError(null);
            setExportNotice(null);
            const requestId = crypto.randomUUID();
            const res = await prepareWrite({
                workspaceId: workspaceId,
                requestId: requestId,
                change: change,
            });
            if (!state.isCurrentGeneration(genToken)) return;
            if ('error' in res) {
                setActionError(res.error);
                return;
            }
            if (!res.data.ok) {
                setActionError(formatWorkspaceMemoryFailure(res.data));
                return;
            }
            setPendingAction({
                requestId: requestId,
                change: change,
                review: res.data.data,
                label: label,
            });
        },
        [prepareWrite, state, workspaceId],
    );

    const confirmLifecycleAction = useCallback(async () => {
        if (!pendingAction) return;
        const genToken = state.captureGeneration();
        setActionError(null);
        const res = await commitWrite({
            workspaceId: workspaceId,
            requestId: pendingAction.requestId,
            ticket: pendingAction.review.ticket,
            change: pendingAction.change,
        });
        if (!state.isCurrentGeneration(genToken)) return;
        if ('error' in res) {
            setActionError(res.error);
            return;
        }
        if (!res.data.ok) {
            setActionError(formatWorkspaceMemoryFailure(res.data));
            if (res.data.code === 'REVIEW_STALE' || res.data.code === 'CONFLICT') {
                setPendingAction(null);
            }
            return;
        }
        if (pendingAction.change.action === 'delete' || pendingAction.change.action === 'clear') {
            state.setSelectedEntryId(null);
        }
        setPendingAction(null);
    }, [commitWrite, pendingAction, state, workspaceId]);

    const cancelLifecycleAction = useCallback(() => {
        if (pendingAction) {
            void cancelHandle({ handle: pendingAction.review.ticket });
        }
        setPendingAction(null);
    }, [cancelHandle, pendingAction]);

    const handleExport = useCallback(
        async (entryId?: string) => {
            if (!overview) return;
            const genToken = state.captureGeneration();
            setActionError(null);
            setExportNotice(null);

            const prepRes = await prepareExport({
                workspaceId: workspaceId,
                expectedRevision: overview.revision,
                ...(entryId ? { entryId: entryId } : {}),
            });
            if (!state.isCurrentGeneration(genToken)) return;
            if ('error' in prepRes) {
                setActionError(prepRes.error);
                return;
            }
            if (!prepRes.data.ok) {
                setActionError(formatWorkspaceMemoryFailure(prepRes.data));
                return;
            }

            const exportHandle = prepRes.data.data;
            const delRes = await deliverExport({ exportId: exportHandle.exportId });
            if (!state.isCurrentGeneration(genToken)) return;
            if ('error' in delRes) {
                setActionError(delRes.error);
                return;
            }
            if (!delRes.data.ok) {
                setActionError(formatWorkspaceMemoryFailure(delRes.data));
                return;
            }

            const delivery = delRes.data.data;
            if (delivery.mode === 'desktop') {
                if (delivery.status === 'saved') {
                    setExportNotice(
                        `Exported ${exportHandle.itemCount} ${exportHandle.itemCount === 1 ? 'entry' : 'entries'} to Markdown.`,
                    );
                } else {
                    setExportNotice('Export cancelled. No memory entries were changed.');
                }
                return;
            }

            try {
                await redeemHttpWorkspaceMemoryExport(delivery.downloadToken, delivery.filename);
                if (state.isCurrentGeneration(genToken)) {
                    setExportNotice(`Downloaded ${delivery.filename}.`);
                }
            } catch (error) {
                if (state.isCurrentGeneration(genToken)) {
                    setActionError(error instanceof Error ? error.message : 'Export download failed.');
                }
            }
        },
        [deliverExport, overview, prepareExport, state, workspaceId],
    );

    const isExporting = isPreparingExport || isDeliveringExport;

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-4">
            {/* Header */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-lg font-semibold">
                            {workspaceName ? `${workspaceName} Memory` : 'Workspace Memory'}
                        </h2>
                        {overview && (
                            <Badge variant={overview.reachable ? 'secondary' : 'outline'} className="text-xs">
                                {overview.reachable ? 'Folder ready' : 'Folder unavailable'}
                            </Badge>
                        )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Local brief, decisions, knowledge, and handovers stored in your Studio database.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                            void overviewQuery.refetch();
                            void listQuery.refetch();
                            if (state.selectedEntryId) {
                                void detailQuery.refetch();
                            }
                        }}
                    >
                        <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                        Refresh
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!overview || overview.entryCount === 0 || isExporting}
                        onClick={() => {
                            return void handleExport();
                        }}
                    >
                        <FileDown className="mr-1.5 size-3.5" aria-hidden="true" />
                        Export all
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        disabled={!overview || overview.entryCount === 0 || isPreparingAction}
                        onClick={() => {
                            if (!overview) return;
                            void requestLifecycleAction(
                                { action: 'clear', expectedRevision: overview.revision },
                                'Clear all workspace memory',
                            );
                        }}
                    >
                        <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
                        Clear all
                    </Button>
                    <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                            return openCreate();
                        }}
                    >
                        <Plus className="mr-1.5 size-3.5" aria-hidden="true" />
                        New entry
                    </Button>
                </div>
            </div>

            {(actionError || overviewFailure || listFailure) && (
                <Alert variant="destructive" role="alert">
                    <AlertCircle className="size-4" aria-hidden="true" />
                    <AlertDescription>
                        {actionError ||
                            (overviewFailure ? formatWorkspaceMemoryFailure(overviewFailure) : '') ||
                            (listFailure ? formatWorkspaceMemoryFailure(listFailure) : '')}
                    </AlertDescription>
                </Alert>
            )}

            {exportNotice && (
                <Alert>
                    <Download className="size-4" aria-hidden="true" />
                    <AlertDescription>{exportNotice}</AlertDescription>
                </Alert>
            )}

            {/* Overview cards */}
            {overview && (
                <div className="grid gap-3 md:grid-cols-3">
                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                Active Brief
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            {overview.activeBrief ? (
                                <button
                                    type="button"
                                    className="text-left text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => {
                                        return state.setSelectedEntryId(overview.activeBrief?.id ?? null);
                                    }}
                                >
                                    {overview.activeBrief.title}
                                </button>
                            ) : (
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs text-muted-foreground">No active brief yet.</span>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => {
                                            return openCreate('brief');
                                        }}
                                    >
                                        Add brief
                                    </Button>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                Latest Handover
                            </CardTitle>
                        </CardHeader>
                        <CardContent>
                            {overview.latestHandover ? (
                                <button
                                    type="button"
                                    className="text-left text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => {
                                        return state.setSelectedEntryId(overview.latestHandover?.id ?? null);
                                    }}
                                >
                                    {overview.latestHandover.title}
                                </button>
                            ) : (
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs text-muted-foreground">No handover saved yet.</span>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => {
                                            return openCreate('handover');
                                        }}
                                    >
                                        Add handover
                                    </Button>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    <Card>
                        <CardHeader className="pb-2">
                            <CardTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                Summary
                            </CardTitle>
                            <CardDescription className="text-xs">
                                {overview.entryCount} total · {overview.recentDecisions.length} recent decisions
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="text-xs">
                            {overview.taskAttention.available ? (
                                <div className="flex flex-wrap gap-2">
                                    <Badge variant="outline">Pending: {overview.taskAttention.pending}</Badge>
                                    <Badge variant="outline">Running: {overview.taskAttention.running}</Badge>
                                    <Badge variant="outline">Failed: {overview.taskAttention.failed}</Badge>
                                </div>
                            ) : (
                                <span className="text-muted-foreground">
                                    Task attention unavailable (Tasks disabled).
                                </span>
                            )}
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Filters */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                    <Search
                        className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                    />
                    <Input
                        aria-label="Search workspace memory"
                        placeholder="Search titles and content (literal match)..."
                        value={state.searchInput}
                        onChange={(e) => {
                            state.setSearchInput(e.target.value);
                        }}
                        className="pl-8"
                    />
                </div>
                <Select
                    value={state.kind ?? 'all'}
                    onValueChange={(value) => {
                        state.updateKind(value === 'all' ? undefined : (value as WorkspaceMemoryKind));
                    }}
                >
                    <SelectTrigger aria-label="Filter by kind" className="w-full sm:w-36">
                        <SelectValue placeholder="All kinds" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">All kinds</SelectItem>
                        <SelectItem value="brief">Brief</SelectItem>
                        <SelectItem value="decision">Decision</SelectItem>
                        <SelectItem value="knowledge">Knowledge</SelectItem>
                        <SelectItem value="handover">Handover</SelectItem>
                    </SelectContent>
                </Select>
                <Select
                    value={state.status ?? 'all'}
                    onValueChange={(value) => {
                        state.updateStatus(value === 'all' ? undefined : (value as WorkspaceMemoryStatus));
                    }}
                >
                    <SelectTrigger aria-label="Filter by status" className="w-full sm:w-36">
                        <SelectValue placeholder="All statuses" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="archived">Archived</SelectItem>
                        <SelectItem value="superseded">Superseded</SelectItem>
                        <SelectItem value="all">All statuses</SelectItem>
                    </SelectContent>
                </Select>
            </div>

            {/* Split list + detail view */}
            <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                {/* List column */}
                <Card className="flex min-h-0 flex-col">
                    <CardHeader className="pb-2">
                        <CardTitle className="text-sm">Entries</CardTitle>
                    </CardHeader>
                    <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
                        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
                            {listQuery.isLoading && !listResult ? (
                                <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                                    <Loader2 className="mr-2 size-3.5 animate-spin" aria-hidden="true" />
                                    Loading memory entries...
                                </div>
                            ) : listResult && listResult.items.length > 0 ? (
                                listResult.items.map((item) => {
                                    const selected = item.id === state.selectedEntryId;
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => {
                                                return state.setSelectedEntryId(item.id);
                                            }}
                                            aria-pressed={selected}
                                            className={`w-full rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                                selected ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                                            }`}
                                        >
                                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                                                <span className="truncate text-sm font-medium">{item.title}</span>
                                                <span className="text-[11px] text-muted-foreground">
                                                    v{item.version}
                                                </span>
                                            </div>
                                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                                <MemoryKindBadge kind={item.kind} />
                                                <MemoryStatusBadge status={item.status} />
                                                <MemoryOriginBadge origin={item.origin} />
                                            </div>
                                        </button>
                                    );
                                })
                            ) : (
                                <div className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
                                    No memory entries match the current filter.
                                </div>
                            )}
                        </div>

                        <div className="flex items-center justify-between border-t pt-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={!state.hasPreviousPage}
                                onClick={state.goToPreviousPage}
                            >
                                <ChevronLeft className="mr-1 size-3.5" aria-hidden="true" />
                                Previous
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={!listResult?.nextCursor}
                                onClick={() => {
                                    if (listResult?.nextCursor) {
                                        state.goToNextPage(listResult.nextCursor);
                                    }
                                }}
                            >
                                Next
                                <ChevronRight className="ml-1 size-3.5" aria-hidden="true" />
                            </Button>
                        </div>
                    </CardContent>
                </Card>

                {/* Detail column */}
                <Card className="flex min-h-0 flex-col">
                    <CardHeader className="pb-2">
                        <CardTitle className="text-sm">Details</CardTitle>
                    </CardHeader>
                    <CardContent className="min-h-0 flex-1 overflow-y-auto">
                        {!state.selectedEntryId ? (
                            <p className="py-8 text-center text-xs text-muted-foreground">
                                Select an entry to view details, provenance sources, and lifecycle actions.
                            </p>
                        ) : detailQuery.isLoading && !detail ? (
                            <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
                                <Loader2 className="mr-2 size-3.5 animate-spin" aria-hidden="true" />
                                Loading entry...
                            </div>
                        ) : detailFailure ? (
                            <Alert variant="destructive" role="alert">
                                <AlertCircle className="size-4" aria-hidden="true" />
                                <AlertDescription>{formatWorkspaceMemoryFailure(detailFailure)}</AlertDescription>
                            </Alert>
                        ) : detail ? (
                            <div className="space-y-4">
                                <div className="space-y-2">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <h3 className="text-base font-semibold break-words">{detail.title}</h3>
                                        <span className="text-xs text-muted-foreground">Version {detail.version}</span>
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        <MemoryKindBadge kind={detail.kind} />
                                        <MemoryStatusBadge status={detail.status} />
                                        <MemoryOriginBadge origin={detail.origin} />
                                    </div>
                                </div>

                                <div className="flex flex-wrap gap-2">
                                    {detail.status === 'active' && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => {
                                                return openEdit(detail);
                                            }}
                                        >
                                            <Edit className="mr-1.5 size-3.5" aria-hidden="true" />
                                            Edit
                                        </Button>
                                    )}
                                    {detail.kind === 'decision' && detail.status === 'active' && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => {
                                                return openReplace(detail);
                                            }}
                                        >
                                            <GitCommitHorizontal className="mr-1.5 size-3.5" aria-hidden="true" />
                                            Replace decision
                                        </Button>
                                    )}
                                    {detail.status === 'active' && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={isPreparingAction}
                                            onClick={() => {
                                                return void requestLifecycleAction(
                                                    {
                                                        action: 'archive',
                                                        entryId: detail.id,
                                                        expectedVersion: detail.version,
                                                    },
                                                    `Archive "${detail.title}"`,
                                                );
                                            }}
                                        >
                                            <Archive className="mr-1.5 size-3.5" aria-hidden="true" />
                                            Archive
                                        </Button>
                                    )}
                                    {detail.status === 'archived' && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={isPreparingAction}
                                            onClick={() => {
                                                return void requestLifecycleAction(
                                                    {
                                                        action: 'restore',
                                                        entryId: detail.id,
                                                        expectedVersion: detail.version,
                                                    },
                                                    `Restore "${detail.title}"`,
                                                );
                                            }}
                                        >
                                            <ArchiveRestore className="mr-1.5 size-3.5" aria-hidden="true" />
                                            Restore
                                        </Button>
                                    )}
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled={isExporting}
                                        onClick={() => {
                                            return void handleExport(detail.id);
                                        }}
                                    >
                                        <Download className="mr-1.5 size-3.5" aria-hidden="true" />
                                        Export
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="text-destructive hover:text-destructive"
                                        disabled={isPreparingAction}
                                        onClick={() => {
                                            return void requestLifecycleAction(
                                                {
                                                    action: 'delete',
                                                    entryId: detail.id,
                                                    expectedVersion: detail.version,
                                                },
                                                `Delete "${detail.title}"`,
                                            );
                                        }}
                                    >
                                        <Trash2 className="mr-1.5 size-3.5" aria-hidden="true" />
                                        Delete
                                    </Button>
                                </div>

                                <MemoryBodyDisplay kind={detail.kind} body={detail.body} />

                                <div className="space-y-2 border-t pt-3">
                                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                        Sources ({detail.sources.length})
                                    </p>
                                    {detail.sources.length === 0 ? (
                                        <p className="text-xs text-muted-foreground">
                                            Manual entry (no linked sources).
                                        </p>
                                    ) : (
                                        <ul className="space-y-1.5 text-xs">
                                            {detail.sources.map((src) => {
                                                return (
                                                    <li
                                                        key={`${src.ordinal}-${src.kind}`}
                                                        className="flex flex-wrap items-center justify-between gap-2 rounded border p-2"
                                                    >
                                                        <span>
                                                            {src.kind === 'chat_message'
                                                                ? 'Chat message'
                                                                : src.kind === 'task'
                                                                  ? 'Task'
                                                                  : 'Manual'}
                                                        </span>
                                                        <Badge
                                                            variant={
                                                                src.availability === 'available'
                                                                    ? 'secondary'
                                                                    : 'outline'
                                                            }
                                                            className="text-[11px]"
                                                        >
                                                            {src.availability === 'available'
                                                                ? 'Available'
                                                                : `Unavailable (${src.unavailableReason ?? 'unknown'})`}
                                                        </Badge>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                </div>

                                <p className="text-[11px] text-muted-foreground">
                                    {MEMORY_KIND_LABELS[detail.kind]} · Updated{' '}
                                    {new Date(detail.updatedAt).toLocaleString()}
                                </p>
                            </div>
                        ) : null}
                    </CardContent>
                </Card>
            </div>

            <MemoryEntryDialog
                open={entryDialogOpen}
                workspaceId={workspaceId}
                dialogMode={entryDialogMode}
                onOpenChange={setEntryDialogOpen}
                onSaved={(savedId) => {
                    if (savedId) {
                        state.setSelectedEntryId(savedId);
                    }
                }}
            />

            {/* Reviewed lifecycle action confirmation */}
            <Dialog
                open={Boolean(pendingAction)}
                onOpenChange={(open) => {
                    if (!open) cancelLifecycleAction();
                }}
            >
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>{pendingAction?.label}</DialogTitle>
                        <DialogDescription>
                            Confirm this reviewed change to workspace memory. Affected entries:{' '}
                            {pendingAction?.review.affectedCount ?? 0}.
                        </DialogDescription>
                    </DialogHeader>
                    {pendingAction?.review.nextLatestHandover && (
                        <p className="text-xs text-muted-foreground">
                            Next latest handover:{' '}
                            <span className="font-medium text-foreground">
                                {pendingAction.review.nextLatestHandover.title}
                            </span>
                        </p>
                    )}
                    {pendingAction && pendingAction.review.warnings.length > 0 && (
                        <ul className="list-disc pl-4 text-xs text-muted-foreground">
                            {pendingAction.review.warnings.map((warning) => {
                                return <li key={warning}>{warning}</li>;
                            })}
                        </ul>
                    )}
                    <DialogFooter className="gap-2">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={cancelLifecycleAction}
                            disabled={isCommittingAction}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant={
                                pendingAction?.change.action === 'delete' || pendingAction?.change.action === 'clear'
                                    ? 'destructive'
                                    : 'default'
                            }
                            onClick={() => {
                                return void confirmLifecycleAction();
                            }}
                            disabled={isCommittingAction}
                        >
                            {isCommittingAction && <Loader2 className="mr-2 size-4 animate-spin" aria-hidden="true" />}
                            Confirm
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
