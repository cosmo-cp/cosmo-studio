'use client';

import {
    useCheckAllReachabilityMutation,
    useCheckReachabilityMutation,
    useCreateWorkspaceMutation,
    useDeleteWorkspaceMutation,
    useGetWorkspacesQuery,
    usePickFolderMutation,
    useUpdateWorkspaceMutation,
} from '@/features/workspaces/workspaces-api';
import type { Workspace, WorkspaceReachabilityResult } from 'core/dto';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export function useWorkspacePageState() {
    const { data: workspaces = [], isLoading, error } = useGetWorkspacesQuery();
    const [createWorkspace, { isLoading: isCreating }] = useCreateWorkspaceMutation();
    const [updateWorkspace, { isLoading: isUpdating }] = useUpdateWorkspaceMutation();
    const [deleteWorkspace, { isLoading: isDeleting }] = useDeleteWorkspaceMutation();
    const [pickFolder, { isLoading: isPickingFolder }] = usePickFolderMutation();
    const [checkReachability] = useCheckReachabilityMutation();
    const [checkAllReachability] = useCheckAllReachabilityMutation();

    const checkAllRef = useRef(checkAllReachability);
    const checkSingleRef = useRef(checkReachability);

    useEffect(() => {
        checkAllRef.current = checkAllReachability;
    }, [checkAllReachability]);

    useEffect(() => {
        checkSingleRef.current = checkReachability;
    }, [checkReachability]);

    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [editingWorkspace, setEditingWorkspace] = useState<Workspace | null>(null);
    const [deletingWorkspace, setDeletingWorkspace] = useState<Workspace | null>(null);

    const [name, setName] = useState('');
    const [path, setPath] = useState('');
    const [allowConcurrentSessions, setAllowConcurrentSessions] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [copiedWorkspaceId, setCopiedWorkspaceId] = useState<string | null>(null);

    const [reachabilityMap, setReachabilityMap] = useState<Record<string, WorkspaceReachabilityResult>>({});
    const [isCheckingMap, setIsCheckingMap] = useState<Record<string, boolean>>({});
    const [isCheckingAll, setIsCheckingAll] = useState(false);

    const isSaving = isCreating || isUpdating;

    const resetForm = useCallback(() => {
        setName('');
        setPath('');
        setAllowConcurrentSessions(false);
        setErrorMessage(null);
        setEditingWorkspace(null);
    }, []);

    const openCreateDialog = useCallback(() => {
        resetForm();
        setIsDialogOpen(true);
    }, [resetForm]);

    const openEditDialog = useCallback((ws: Workspace) => {
        setEditingWorkspace(ws);
        setName(ws.name);
        setPath(ws.canonicalPath);
        setAllowConcurrentSessions(ws.allowConcurrentSessions ?? false);
        setErrorMessage(null);
        setIsDialogOpen(true);
    }, []);

    const closeDialog = useCallback(() => {
        setIsDialogOpen(false);
        resetForm();
    }, [resetForm]);

    const openDeleteDialog = useCallback((ws: Workspace) => {
        setDeletingWorkspace(ws);
    }, []);

    const closeDeleteDialog = useCallback(() => {
        setDeletingWorkspace(null);
    }, []);

    const handlePickFolder = useCallback(async () => {
        setErrorMessage(null);
        const res = await pickFolder(undefined as void);
        if ('data' in res && res.data) {
            setPath(res.data);
            if (!name.trim()) {
                const parts = res.data.split(/[/\\]/);
                const last = parts[parts.length - 1];
                if (last) setName(last);
            }
        }
    }, [name, pickFolder]);

    const handleCopyPath = useCallback(async (ws: Workspace) => {
        try {
            await navigator.clipboard.writeText(ws.canonicalPath);
            setCopiedWorkspaceId(ws.id);
            setTimeout(() => {
                setCopiedWorkspaceId((prev) => {
                    return prev === ws.id ? null : prev;
                });
            }, 2000);
        } catch {
            // ignore clipboard error
        }
    }, []);

    const canSave = useMemo(() => {
        return path.trim().length > 0 && !isSaving;
    }, [path, isSaving]);

    const saveWorkspace = useCallback(async () => {
        setErrorMessage(null);
        if (!path.trim()) {
            setErrorMessage('Folder path is required.');
            return;
        }

        if (editingWorkspace) {
            const res = await updateWorkspace({
                id: editingWorkspace.id,
                input: {
                    name: name.trim() || undefined,
                    path: path.trim() !== editingWorkspace.canonicalPath ? path.trim() : undefined,
                    allowConcurrentSessions: allowConcurrentSessions,
                },
            });
            if ('error' in res && res.error) {
                setErrorMessage(res.error);
                return;
            }
            if ('data' in res && res.data) {
                closeDialog();
            }
        } else {
            const res = await createWorkspace({
                name: name.trim() || undefined,
                path: path.trim(),
                allowConcurrentSessions: allowConcurrentSessions,
            });
            if ('error' in res && res.error) {
                setErrorMessage(res.error);
                return;
            }
            if ('data' in res && res.data) {
                closeDialog();
            }
        }
    }, [allowConcurrentSessions, closeDialog, createWorkspace, editingWorkspace, name, path, updateWorkspace]);

    const confirmDelete = useCallback(async () => {
        if (!deletingWorkspace) return;
        const res = await deleteWorkspace(deletingWorkspace.id);
        if ('data' in res && res.data) {
            closeDeleteDialog();
        }
    }, [closeDeleteDialog, deleteWorkspace, deletingWorkspace]);

    const refreshAllStatuses = useCallback(async () => {
        setIsCheckingAll(true);
        try {
            const res = await checkAllRef.current(undefined as void);
            if ('data' in res && res.data) {
                setReachabilityMap(res.data);
            }
        } finally {
            setIsCheckingAll(false);
        }
    }, []);

    const refreshWorkspaceStatus = useCallback(async (id: string) => {
        setIsCheckingMap((prev) => {
            return { ...prev, [id]: true };
        });
        try {
            const res = await checkSingleRef.current(id);
            if ('data' in res && res.data) {
                setReachabilityMap((prev) => {
                    return { ...prev, [id]: res.data };
                });
            }
        } finally {
            setIsCheckingMap((prev) => {
                return { ...prev, [id]: false };
            });
        }
    }, []);

    const checkedWorkspacesKeyRef = useRef<string>('');

    useEffect(() => {
        const key = workspaces
            .map((w) => {
                return w.id;
            })
            .sort()
            .join(',');
        if (key && key !== checkedWorkspacesKeyRef.current) {
            checkedWorkspacesKeyRef.current = key;
            void checkAllRef.current(undefined as void).then((res) => {
                if ('data' in res && res.data) {
                    setReachabilityMap(res.data);
                }
            });
        }
    }, [workspaces]);

    return {
        workspaces: workspaces,
        isLoading: isLoading,
        error: error,
        isDialogOpen: isDialogOpen,
        editingWorkspace: editingWorkspace,
        deletingWorkspace: deletingWorkspace,
        isDeleteDialogOpen: Boolean(deletingWorkspace),
        name: name,
        setName: setName,
        path: path,
        setPath: setPath,
        allowConcurrentSessions: allowConcurrentSessions,
        setAllowConcurrentSessions: setAllowConcurrentSessions,
        errorMessage: errorMessage,
        isSaving: isSaving,
        isDeleting: isDeleting,
        isPickingFolder: isPickingFolder,
        copiedWorkspaceId: copiedWorkspaceId,
        canSave: canSave,
        reachabilityMap: reachabilityMap,
        isCheckingAll: isCheckingAll,
        isCheckingMap: isCheckingMap,
        openCreateDialog: openCreateDialog,
        openEditDialog: openEditDialog,
        closeDialog: closeDialog,
        openDeleteDialog: openDeleteDialog,
        closeDeleteDialog: closeDeleteDialog,
        handlePickFolder: handlePickFolder,
        handleCopyPath: handleCopyPath,
        saveWorkspace: saveWorkspace,
        confirmDelete: confirmDelete,
        refreshAllStatuses: refreshAllStatuses,
        refreshWorkspaceStatus: refreshWorkspaceStatus,
    };
}
