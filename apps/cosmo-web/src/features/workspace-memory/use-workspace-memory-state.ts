'use client';

import type { WorkspaceMemoryKind, WorkspaceMemoryStatus } from 'core/types/workspace-memory';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface WorkspaceMemoryPanelFilters {
    kind?: WorkspaceMemoryKind;
    status?: WorkspaceMemoryStatus;
    query: string;
    cursor?: string;
}

/**
 * Manages isolated UI state per workspace memory panel and rejects stale async completions across switches.
 */
export function useWorkspaceMemoryState(workspaceId: string | null) {
    const [kind, setKind] = useState<WorkspaceMemoryKind | undefined>(undefined);
    const [status, setStatus] = useState<WorkspaceMemoryStatus | undefined>('active');
    const [searchInput, setSearchInput] = useState('');
    const [query, setQuery] = useState('');
    const [cursor, setCursor] = useState<string | undefined>(undefined);
    const [cursorHistory, setCursorHistory] = useState<Array<string | undefined>>([]);
    const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);

    const generationRef = useRef(0);
    const activeWorkspaceRef = useRef<string | null>(workspaceId);

    // Bump generation and reset scoped selections whenever the workspace changes.
    useEffect(() => {
        if (activeWorkspaceRef.current !== workspaceId) {
            generationRef.current += 1;
            activeWorkspaceRef.current = workspaceId;
            setSelectedEntryId(null);
            setCursor(undefined);
            setCursorHistory([]);
            setSearchInput('');
            setQuery('');
            setKind(undefined);
            setStatus('active');
        }
    }, [workspaceId]);

    // Debounce literal search queries so fast typing does not flood RPC calls.
    useEffect(() => {
        const timer = setTimeout(() => {
            setQuery((prev) => {
                if (prev !== searchInput) {
                    setCursor(undefined);
                    setCursorHistory([]);
                    return searchInput;
                }
                return prev;
            });
        }, 180);
        return () => {
            clearTimeout(timer);
        };
    }, [searchInput]);

    /**
     * Captures a monotonic token bound to the current workspace so late responses can be ignored.
     */
    const captureGeneration = useCallback(() => {
        return {
            generation: generationRef.current,
            workspaceId: activeWorkspaceRef.current,
        };
    }, []);

    /**
     * Verifies a previously captured token still matches the active workspace panel.
     */
    const isCurrentGeneration = useCallback((token: { generation: number; workspaceId: string | null }) => {
        return token.generation === generationRef.current && token.workspaceId === activeWorkspaceRef.current;
    }, []);

    const updateKind = useCallback((next: WorkspaceMemoryKind | undefined) => {
        setKind(next);
        setCursor(undefined);
        setCursorHistory([]);
    }, []);

    const updateStatus = useCallback((next: WorkspaceMemoryStatus | undefined) => {
        setStatus(next);
        setCursor(undefined);
        setCursorHistory([]);
    }, []);

    const resetFilters = useCallback(() => {
        setKind(undefined);
        setStatus('active');
        setSearchInput('');
        setQuery('');
        setCursor(undefined);
        setCursorHistory([]);
    }, []);

    const goToNextPage = useCallback(
        (nextCursor: string) => {
            setCursorHistory((prev) => {
                return [...prev, cursor];
            });
            setCursor(nextCursor);
        },
        [cursor],
    );

    const goToPreviousPage = useCallback(() => {
        setCursorHistory((prev) => {
            if (prev.length === 0) {
                setCursor(undefined);
                return prev;
            }
            const nextHistory = prev.slice(0, -1);
            setCursor(prev[prev.length - 1]);
            return nextHistory;
        });
    }, []);

    const resetPagination = useCallback(() => {
        setCursor(undefined);
        setCursorHistory([]);
    }, []);

    return {
        kind: kind,
        status: status,
        searchInput: searchInput,
        query: query,
        cursor: cursor,
        hasPreviousPage: cursorHistory.length > 0,
        selectedEntryId: selectedEntryId,
        setSearchInput: setSearchInput,
        setSelectedEntryId: setSelectedEntryId,
        updateKind: updateKind,
        updateStatus: updateStatus,
        resetFilters: resetFilters,
        goToNextPage: goToNextPage,
        goToPreviousPage: goToPreviousPage,
        resetPagination: resetPagination,
        captureGeneration: captureGeneration,
        isCurrentGeneration: isCurrentGeneration,
    };
}
