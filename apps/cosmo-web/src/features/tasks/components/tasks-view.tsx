/** Composes the Tasks page from feature state and presentation components. */
'use client';

import { CreateTaskDialog, EditTaskDialog } from '@/features/tasks/components/create-task-dialog';
import { LinkTaskDialog } from '@/features/tasks/components/link-task-dialog';
import { TaskDetail } from '@/features/tasks/components/task-detail';
import { TaskList } from '@/features/tasks/components/task-list';
import { useTaskPageState } from '@/features/tasks/use-task-page-state';

import React from 'react';

/** Connect page actions to the list, details and dialogs. */
export function TasksView() {
    const {
        tasks,
        selectedTask,
        selectedTaskId,
        comments,
        providers,
        agents,
        linkCandidates,

        isOverriding,
        isCreating,
        isUpdating,
        isClosing,
        isLinking,
        isUnlinking,
        isExecuting,
        isCancelling,
        isPostingComment,

        searchQuery,
        setSearchQuery,
        statusFilter,
        setStatusFilter,
        setSelectedTaskId,

        isCreateDialogOpen,
        setIsCreateDialogOpen,
        isEditDialogOpen,
        setIsEditDialogOpen,
        isLinkDialogOpen,
        setIsLinkDialogOpen,

        handleCreateTask,
        handleUpdateTask,
        handleCloseTask,
        handleOverrideStatus,
        handleLinkTask,
        handleUnlinkTask,
        handleExecuteTask,
        handleCancelTask,
        handleAddComment,
    } = useTaskPageState();
    const hasSelectedTask = Boolean(selectedTask);

    /** Return to the current layout when details are dismissed. */
    function dismissDetails() {
        setSelectedTaskId(null);
    }

    return (
        <div
            data-current-task={selectedTask?.id}
            className="flex flex-1 min-h-0 w-full h-full overflow-hidden bg-background"
        >
            {/* Left Column: Tasks List */}
            <TaskList
                tasks={tasks}
                selectedTaskId={selectedTaskId}
                onMoveTask={handleOverrideStatus}
                isMovingTask={isOverriding}
                isExpanded={!hasSelectedTask}
                searchQuery={searchQuery}
                statusFilter={statusFilter}
                onSearchChange={setSearchQuery}
                onStatusFilterChange={setStatusFilter}
                onSelectTask={setSelectedTaskId}
                onOpenCreateDialog={
                    /** Open the task creation form. */ () => {
                        return setIsCreateDialogOpen(true);
                    }
                }
            />

            {/* Right Column: Selected Task Detail */}
            {hasSelectedTask ? (
                <div className="flex min-w-0 flex-1 flex-col">
                    <TaskDetail
                        task={selectedTask}
                        onDismiss={dismissDetails}
                        onEdit={
                            /** Open the selected task for editing. */ () => {
                                return setIsEditDialogOpen(true);
                            }
                        }
                        comments={comments}
                        onExecute={handleExecuteTask}
                        onCancel={handleCancelTask}
                        onClose={handleCloseTask}
                        onOverrideStatus={handleOverrideStatus}
                        onSelectTask={setSelectedTaskId}
                        onOpenLinkDialog={
                            /** Show available follow-up tasks. */ () => {
                                return setIsLinkDialogOpen(true);
                            }
                        }
                        onUnlinkTask={handleUnlinkTask}
                        onAddComment={handleAddComment}
                        isExecuting={isExecuting}
                        isCancelling={isCancelling}
                        isClosing={isClosing}
                        isUnlinking={isUnlinking}
                        isPostingComment={isPostingComment}
                    />
                </div>
            ) : null}

            {/* Create Task Dialog */}
            <CreateTaskDialog
                open={isCreateDialogOpen}
                onOpenChange={setIsCreateDialogOpen}
                onSubmit={handleCreateTask}
                isSubmitting={isCreating}
                providers={providers}
                agents={agents}
            />

            {/* Edit Task Dialog */}
            <EditTaskDialog
                open={isEditDialogOpen}
                onOpenChange={setIsEditDialogOpen}
                task={selectedTask}
                onSubmit={handleUpdateTask}
                isSubmitting={isUpdating}
                providers={providers}
                agents={agents}
            />

            {/* Link Follow-up Task Dialog */}
            <LinkTaskDialog
                open={isLinkDialogOpen}
                onOpenChange={setIsLinkDialogOpen}
                candidates={linkCandidates}
                onLink={handleLinkTask}
                isLinking={isLinking}
            />
        </div>
    );
}
