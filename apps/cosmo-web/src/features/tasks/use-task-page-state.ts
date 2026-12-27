/** Owns the Tasks page state and delegates persistence and feedback to feature mutations. */
'use client';

import { useGetAcpAgentsQuery } from '@/features/acp-agents/acp-agents-api';
import { useGetProvidersQuery } from '@/features/providers/providers-api';
import {
    useCancelTaskMutation,
    useCloseTaskMutation,
    useCreateTaskCommentMutation,
    useCreateTaskMutation,
    useExecuteTaskMutation,
    useGetTaskCommentsQuery,
    useGetTaskQuery,
    useGetTasksQuery,
    useLinkTasksMutation,
    useOverrideTaskStatusMutation,
    useUnlinkTaskMutation,
    useUpdateTaskMutation,
} from '@/features/tasks/tasks-api';
import type { Task, TaskCreateInput, TaskUpdateInput } from 'core/dto';
import { useEffect, useMemo, useState } from 'react';

export type TaskStatusFilter = 'all' | 'active' | 'done' | 'failed' | 'closed';

/** Compose filtered task data, selection and user actions for TasksView. */
export function useTaskPageState() {
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<TaskStatusFilter>('all');
    const [selectedTaskId, setSelectedTaskId] = useState<string | null>(
        /** Read an optional deep-linked task on initial mount. */ () => {
            return typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('task');
        },
    );
    const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
    const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
    const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false);

    useEffect(
        /** Subscribe to task navigation events while the page is mounted. */ () => {
            /** Select the task identified by a navigation event. */
            const select = (event: Event) => {
                if (event instanceof CustomEvent && typeof event.detail === 'string') setSelectedTaskId(event.detail);
            };
            window.addEventListener('cosmo-select-task', select);
            return /** Release the page navigation listener on unmount. */ () => {
                return window.removeEventListener('cosmo-select-task', select);
            };
        },
        [],
    );
    // Queries
    const { data: allTasks = [], isLoading: isTasksLoading } = useGetTasksQuery({
        includeClosed: true,
    });
    const { data: selectedTask, isLoading: isTaskLoading } = useGetTaskQuery(selectedTaskId);
    const { data: comments = [], isLoading: isCommentsLoading } = useGetTaskCommentsQuery(selectedTaskId);
    const { data: providers = [] } = useGetProvidersQuery();
    const { data: agents = [] } = useGetAcpAgentsQuery();

    // Mutations
    const [createTaskMutation, { isLoading: isCreating }] = useCreateTaskMutation();
    const [updateTaskMutation, { isLoading: isUpdating }] = useUpdateTaskMutation();
    const [closeTaskMutation, { isLoading: isClosing }] = useCloseTaskMutation();
    const [overrideStatusMutation, { isLoading: isOverriding }] = useOverrideTaskStatusMutation();
    const [linkTasksMutation, { isLoading: isLinking }] = useLinkTasksMutation();
    const [unlinkTaskMutation, { isLoading: isUnlinking }] = useUnlinkTaskMutation();
    const [executeTaskMutation, { isLoading: isExecuting }] = useExecuteTaskMutation();
    const [cancelTaskMutation, { isLoading: isCancelling }] = useCancelTaskMutation();
    const [createCommentMutation, { isLoading: isPostingComment }] = useCreateTaskCommentMutation();

    // Filtering
    const filteredTasks = useMemo(
        /** Apply the active search and lifecycle filters to the cached collection. */ () => {
            const query = searchQuery.trim().toLowerCase();
            return allTasks.filter(
                /** Test one task against the selected filters. */ (task) => {
                    if (statusFilter === 'active' && !['not_started', 'in_progress'].includes(task.status)) {
                        return false;
                    }
                    if (statusFilter === 'done' && task.status !== 'done') {
                        return false;
                    }
                    if (statusFilter === 'failed' && !['failed', 'cancelled'].includes(task.status)) {
                        return false;
                    }
                    if (statusFilter === 'closed' && task.status !== 'closed') {
                        return false;
                    }
                    if (statusFilter === 'all' && task.status === 'closed') {
                        // By default 'all' shows active, done, failed, cancelled, but not soft-closed unless explicitly selected
                        return false;
                    }

                    if (query.length > 0) {
                        const matchTitle = task.title.toLowerCase().includes(query);
                        const matchDesc = task.description.toLowerCase().includes(query);
                        const matchWorkspace = task.workspacePath.toLowerCase().includes(query);
                        return matchTitle || matchDesc || matchWorkspace;
                    }

                    return true;
                },
            );
        },
        [allTasks, searchQuery, statusFilter],
    );

    // Keep task preview hidden until the user selects a task.
    const effectiveSelectedTaskId = useMemo(
        /** Keep details closed when the selected task has disappeared. */ () => {
            if (
                selectedTaskId &&
                allTasks.some(
                    /** Check whether the selected identifier still exists. */ (t) => {
                        return t.id === selectedTaskId;
                    },
                )
            ) {
                return selectedTaskId;
            }
            return null;
        },
        [selectedTaskId, allTasks],
    );

    // Available tasks for linking (cannot link to self, closed tasks, or tasks already linked to another predecessor)
    const linkCandidates = useMemo(
        /** Compute valid follow-up candidates from current links. */ () => {
            if (!effectiveSelectedTaskId) {
                return [];
            }
            const alreadyLinkedTargetIds = new Set(
                allTasks
                    .filter(
                        /** Exclude the selected task from occupied link targets. */ (t) => {
                            return t.id !== effectiveSelectedTaskId && Boolean(t.nextTaskId);
                        },
                    )
                    .map(
                        /** Collect each occupied target identifier. */ (t) => {
                            return t.nextTaskId as string;
                        },
                    ),
            );

            return allTasks.filter(
                /** Exclude closed, selected and occupied targets. */ (t) => {
                    return (
                        t.id !== effectiveSelectedTaskId && t.status !== 'closed' && !alreadyLinkedTargetIds.has(t.id)
                    );
                },
            );
        },
        [allTasks, effectiveSelectedTaskId],
    );

    /** Persist the dialog input and start immediately when requested. */
    const handleCreateTask = async (input: TaskCreateInput) => {
        const result = await createTaskMutation(input);
        if ('data' in result && result.data) {
            setSelectedTaskId(result.data.id);
            setIsCreateDialogOpen(false);
            if (input.schedule?.mode === 'once_now') {
                await executeTaskMutation(result.data.id);
            }
        }
    };

    /** Save edits for the selected task and apply its run schedule. */
    const handleUpdateTask = async (updates: TaskUpdateInput) => {
        if (!effectiveSelectedTaskId) {
            return;
        }
        const result = await updateTaskMutation({ id: effectiveSelectedTaskId, updates: updates });
        if ('data' in result) {
            setIsEditDialogOpen(false);
            if (updates.schedule?.mode === 'once_now') {
                await executeTaskMutation(effectiveSelectedTaskId);
            }
        }
    };

    /** Soft-close the selected task. */
    const handleCloseTask = async () => {
        if (!effectiveSelectedTaskId) {
            return;
        }
        await closeTaskMutation(effectiveSelectedTaskId);
    };

    /** Save a manual override for the dragged task or the selected detail task. */
    const handleOverrideStatus = async (status: Task['status'], id = effectiveSelectedTaskId) => {
        if (!id) {
            return;
        }
        await overrideStatusMutation({ id: id, status: status });
    };

    /** Save the chosen follow-up and dismiss the dialog on success. */
    const handleLinkTask = async (targetTaskId: string) => {
        if (!effectiveSelectedTaskId) {
            return;
        }
        const result = await linkTasksMutation({
            sourceTaskId: effectiveSelectedTaskId,
            targetTaskId: targetTaskId,
        });
        if ('data' in result) {
            setIsLinkDialogOpen(false);
        }
    };

    /** Remove the selected follow-up link. */
    const handleUnlinkTask = async () => {
        if (!effectiveSelectedTaskId) {
            return;
        }
        await unlinkTaskMutation(effectiveSelectedTaskId);
    };

    /** Request execution of the selected task. */
    const handleExecuteTask = async () => {
        if (!effectiveSelectedTaskId) {
            return;
        }
        await executeTaskMutation(effectiveSelectedTaskId);
    };

    /** Request cancellation of the selected execution. */
    const handleCancelTask = async () => {
        if (!effectiveSelectedTaskId) {
            return;
        }
        await cancelTaskMutation(effectiveSelectedTaskId);
    };

    /** Save a nonempty human comment on the selected task. */
    const handleAddComment = async (content: string) => {
        if (!effectiveSelectedTaskId || !content.trim()) {
            return;
        }
        await createCommentMutation({
            taskId: effectiveSelectedTaskId,
            input: {
                authorType: 'human',
                authorLabel: 'User',
                content: content.trim(),
            },
        });
    };

    return {
        // Data
        tasks: filteredTasks,
        allTasks: allTasks,
        selectedTask: selectedTask,
        selectedTaskId: effectiveSelectedTaskId,
        comments: comments,
        providers: providers,
        agents: agents,
        linkCandidates: linkCandidates,

        // Loading states
        isTasksLoading: isTasksLoading,
        isTaskLoading: isTaskLoading,
        isCommentsLoading: isCommentsLoading,
        isCreating: isCreating,
        isUpdating: isUpdating,
        isClosing: isClosing,
        isOverriding: isOverriding,
        isLinking: isLinking,
        isUnlinking: isUnlinking,
        isExecuting: isExecuting,
        isCancelling: isCancelling,
        isPostingComment: isPostingComment,

        // Search & Filter
        searchQuery: searchQuery,
        setSearchQuery: setSearchQuery,
        statusFilter: statusFilter,
        setStatusFilter: setStatusFilter,
        setSelectedTaskId: setSelectedTaskId,

        // Dialog controls
        isCreateDialogOpen: isCreateDialogOpen,
        setIsCreateDialogOpen: setIsCreateDialogOpen,
        isEditDialogOpen: isEditDialogOpen,
        setIsEditDialogOpen: setIsEditDialogOpen,
        isLinkDialogOpen: isLinkDialogOpen,
        setIsLinkDialogOpen: setIsLinkDialogOpen,

        // Handlers
        handleCreateTask: handleCreateTask,
        handleUpdateTask: handleUpdateTask,
        handleCloseTask: handleCloseTask,
        handleOverrideStatus: handleOverrideStatus,
        handleLinkTask: handleLinkTask,
        handleUnlinkTask: handleUnlinkTask,
        handleExecuteTask: handleExecuteTask,
        handleCancelTask: handleCancelTask,
        handleAddComment: handleAddComment,
    };
}
