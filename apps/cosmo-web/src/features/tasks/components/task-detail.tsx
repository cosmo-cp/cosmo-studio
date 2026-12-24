/** Presents selected task details and delegates task mutations to the page. */
'use client';

import { TaskLiveOutput } from './task-live-output';
import { Button } from '@/components/ui/button';

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import { taskStatuses } from './task-layouts';
import { TaskComments } from '@/features/tasks/components/task-comments';
import { TaskLinkCard } from '@/features/tasks/components/task-link-card';
import { TaskStatusBadge } from '@/features/tasks/components/task-status-badge';
import type { Task, TaskComment, TaskWithLinks } from 'core/dto';
import { formatTaskSchedule } from 'core/types/taskSchedule';
import {
    Archive,
    Bot,
    CalendarClock,
    Check,
    ChevronDown,
    Clock,
    Cpu,
    FolderGit2,
    Pencil,
    Play,
    SquareCheck,
    StopCircle,
    X,
} from 'lucide-react';
import React from 'react';

interface TaskDetailProps {
    task: TaskWithLinks | undefined;
    comments: TaskComment[];
    onExecute: () => Promise<void>;
    onCancel: () => Promise<void>;
    onDismiss?: () => void;
    onEdit?: () => void;
    onClose: () => Promise<void>;
    onOverrideStatus: (status: Task['status']) => Promise<void>;
    onSelectTask: (taskId: string) => void;
    onOpenLinkDialog: () => void;
    onUnlinkTask: () => Promise<void>;
    onAddComment: (content: string) => Promise<void>;
    isExecuting?: boolean;
    isCancelling?: boolean;
    isClosing?: boolean;
    isUnlinking?: boolean;
    isPostingComment?: boolean;
}

/** Compose shared actions for the selected task across all task layouts. */
export function TaskDetail({
    task,
    comments,
    onExecute,
    onCancel,
    onDismiss,
    onEdit,
    onClose,
    onOverrideStatus,
    onSelectTask,
    onOpenLinkDialog,
    onUnlinkTask,
    onAddComment,
    isExecuting = false,
    isCancelling = false,
    isClosing = false,
    isUnlinking = false,
    isPostingComment = false,
}: TaskDetailProps) {
    if (!task) {
        return (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-background">
                <SquareCheck className="size-12 text-muted-foreground/40 mb-3" />
                <h3 className="text-base font-medium text-foreground">No Task Selected</h3>
                <p className="text-xs text-muted-foreground max-w-sm mt-1">
                    Select a task from the list or create a new task to view instructions and execution status.
                </p>
            </div>
        );
    }

    const isRunning = task.status === 'in_progress';

    // Format timestamps
    const createdAtStr = task.createdAt ? new Date(task.createdAt).toLocaleString() : null;
    const updatedAtStr = task.updatedAt ? new Date(task.updatedAt).toLocaleString() : null;
    const nextRunAtStr = task.nextRunAt ? new Date(task.nextRunAt).toLocaleString() : null;

    return (
        <div className="flex-1 flex flex-col h-full bg-background overflow-hidden">
            {/* Top Action Bar */}
            <div className="p-4 border-b border-border flex flex-wrap items-center justify-between gap-3 bg-card/20 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                    <h2
                        title={task.title}
                        className="text-lg font-semibold line-clamp-2 [overflow-wrap:anywhere] text-foreground"
                    >
                        {task.title}
                    </h2>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                type="button"
                                disabled={isRunning}
                                className="cursor-pointer focus-visible:ring-2 focus-visible:ring-ring flex shrink-0 items-center gap-1 group"
                                title="Change status"
                            >
                                <TaskStatusBadge status={task.status} />
                                {!isRunning && (
                                    <ChevronDown className="size-3 text-muted-foreground opacity-60 group-hover:opacity-100" />
                                )}
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-44">
                            {taskStatuses.map(
                                /** Offer one status override per known state. */ (status) => {
                                    return (
                                        <DropdownMenuItem
                                            key={status}
                                            onClick={
                                                /** Request the selected override through the parent. */ () => {
                                                    return onOverrideStatus(status);
                                                }
                                            }
                                            className="text-xs"
                                        >
                                            <TaskStatusBadge status={status} />
                                            {status === task.status && (
                                                <Check className="ml-auto size-4" aria-label="Current status" />
                                            )}
                                        </DropdownMenuItem>
                                    );
                                },
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>

                {/* Primary Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                    <TaskLiveOutput key={task.id} taskId={task.id} running={isRunning} />
                    {isRunning ? (
                        <Button
                            size="sm"
                            variant="destructive"
                            onClick={onCancel}
                            disabled={isCancelling}
                            className="text-xs h-8 gap-1.5"
                            data-testid="cancel-task-btn"
                        >
                            <StopCircle className="size-3.5" />
                            <span>{isCancelling ? 'Cancelling...' : 'Cancel Run'}</span>
                        </Button>
                    ) : (
                        <Button
                            size="sm"
                            onClick={onExecute}
                            disabled={isExecuting || task.status === 'closed'}
                            className="text-xs h-8 gap-1.5"
                            data-testid="execute-task-btn"
                        >
                            <Play className="size-3.5 fill-current" />
                            <span>{isExecuting ? 'Starting...' : 'Run Task'}</span>
                        </Button>
                    )}

                    {onEdit && task.status !== 'closed' && (
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={onEdit}
                            disabled={isRunning}
                            className="text-xs h-8 gap-1.5"
                            data-testid="edit-task-btn"
                        >
                            <Pencil className="size-3.5" aria-hidden="true" />
                            <span>Edit</span>
                        </Button>
                    )}

                    {task.status !== 'closed' && (
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={onClose}
                            disabled={isRunning || isClosing}
                            className="text-xs h-8 gap-1.5 text-muted-foreground hover:text-foreground"
                        >
                            <Archive className="size-3.5" />
                            <span>Close task</span>
                        </Button>
                    )}
                    {onDismiss && (
                        <Button variant="ghost" size="sm" onClick={onDismiss}>
                            <X aria-hidden="true" />
                            Close view
                        </Button>
                    )}
                </div>
            </div>

            {/* Scrollable Main Content */}
            <div data-testid="task-detail-scroll" className="min-h-0 flex-1 overflow-auto p-6">
                <div className="mx-auto max-w-4xl space-y-5">
                    <section className="space-y-2">
                        <h3 className="text-sm font-semibold">Instructions</h3>
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{task.description}</p>
                    </section>
                    <div className="flex flex-wrap gap-x-5 gap-y-2 border-y py-3 text-xs">
                        <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                            <FolderGit2 className="size-4 shrink-0 text-primary" />
                            <span className="font-medium text-foreground">Workspace:</span>
                            <span className="font-mono truncate" title={task.workspacePath}>
                                {task.workspacePath}
                            </span>
                        </div>

                        <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                            {task.runtime === 'agent' ? (
                                <>
                                    <Bot className="size-4 shrink-0 text-primary" />
                                    <span className="font-medium text-foreground">ACP Agent:</span>
                                    <span className="font-mono truncate">{task.agentId || 'Default Agent'}</span>
                                </>
                            ) : (
                                <>
                                    <Cpu className="size-4 shrink-0 text-primary" />
                                    <span className="font-medium text-foreground">Model:</span>
                                    <span className="font-mono truncate">
                                        {task.provider ? `${task.provider} / ` : ''}
                                        {task.modelId || 'Default Model'}
                                    </span>
                                </>
                            )}
                        </div>

                        <div
                            className="flex flex-wrap items-center gap-2 text-muted-foreground"
                            data-testid="task-schedule-summary"
                        >
                            <CalendarClock className="size-4 shrink-0 text-primary" aria-hidden="true" />
                            <span className="font-medium text-foreground">Schedule:</span>
                            <span>{formatTaskSchedule(task.schedule)}</span>
                            {nextRunAtStr && <span>• Next run {nextRunAtStr}</span>}
                        </div>

                        {createdAtStr && (
                            <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                                <Clock className="size-4 shrink-0" />
                                <span>Created {createdAtStr}</span>
                                {updatedAtStr && <span>• Updated {updatedAtStr}</span>}
                            </div>
                        )}
                    </div>

                    {/* Pipeline Execution Linking Slot */}
                    <TaskLinkCard
                        task={task}
                        onSelectTask={onSelectTask}
                        onOpenLinkDialog={onOpenLinkDialog}
                        onUnlinkTask={onUnlinkTask}
                        isUnlinking={isUnlinking}
                    />

                    {/* Comments & Audit Trail */}
                    <TaskComments
                        comments={comments}
                        onAddComment={onAddComment}
                        isPosting={isPostingComment}
                        disabled={isRunning}
                    />
                </div>
            </div>
        </div>
    );
}
