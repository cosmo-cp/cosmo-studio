/** Displays filtered tasks across layouts and delegates task actions to page state. */
'use client';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { startOfMonth } from 'date-fns';
import { TaskBoard, TaskCalendar } from './task-layouts';
import { TaskStatusBadge } from '@/features/tasks/components/task-status-badge';
import type { TaskStatusFilter } from '@/features/tasks/use-task-page-state';
import type { Task } from 'core/dto';
import { formatTaskSchedule } from 'core/types/taskSchedule';
import { CalendarClock, FolderGit2, Link2, Plus, Search } from 'lucide-react';
import React from 'react';

interface TaskListProps {
    tasks: Task[];
    selectedTaskId: string | null;
    isExpanded?: boolean;
    onMoveTask?: (status: Task['status'], id: string) => Promise<void>;
    isMovingTask?: boolean;
    searchQuery: string;
    statusFilter: TaskStatusFilter;
    onSearchChange: (query: string) => void;
    onStatusFilterChange: (filter: TaskStatusFilter) => void;
    onSelectTask: (taskId: string) => void;
    onOpenCreateDialog: () => void;
}

const filterOptions: { label: string; value: TaskStatusFilter }[] = [
    { label: 'All', value: 'all' },
    { label: 'Active', value: 'active' },
    { label: 'Done', value: 'done' },
    { label: 'Failed', value: 'failed' },
    { label: 'Closed', value: 'closed' },
];

/** Render the chosen layout using the shared filters and parent actions. */
export function TaskList({
    tasks,
    selectedTaskId,
    isExpanded = true,
    onMoveTask,
    isMovingTask,
    searchQuery,
    statusFilter,
    onSearchChange,
    onStatusFilterChange,
    onSelectTask,
    onOpenCreateDialog,
}: TaskListProps) {
    const [mode, setMode] = React.useState<'List' | 'Kanban' | 'Calendar'>('List');
    const [month, setMonth] = React.useState(
        /** Initialize the calendar to the current month. */ () => {
            return startOfMonth(new Date());
        },
    );
    const layout = { tasks: tasks, selectedTaskId: selectedTaskId, onSelectTask: onSelectTask };
    return (
        <div
            className={`min-h-0 flex-col h-full bg-card/40 ${
                isExpanded
                    ? 'flex flex-1 min-w-0'
                    : mode === 'List'
                      ? 'hidden @3xl/main:flex border-r border-border w-80 shrink-0'
                      : 'hidden'
            }`}
        >
            {/* Header & New Task button */}
            <div className="p-4 border-b border-border flex items-center justify-between gap-2">
                <div>
                    <h2 className="text-lg font-semibold tracking-tight">Tasks</h2>
                </div>
                <Button size="sm" onClick={onOpenCreateDialog} className="gap-1.5" data-testid="create-task-btn">
                    <Plus className="size-4" />
                    <span>New Task</span>
                </Button>
            </div>

            {/* Search Input */}
            <div className="p-3 border-b border-border/60">
                <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground pointer-events-none" />
                    <Input
                        type="text"
                        placeholder="Search tasks or workspace..."
                        value={searchQuery}
                        onChange={
                            /** Forward the new search text. */ (e) => {
                                return onSearchChange(e.target.value);
                            }
                        }
                        className="pl-8 text-xs h-9 bg-background"
                        data-testid="task-search-input"
                    />
                </div>

                {/* Filter Pills */}
                <div className="flex items-center gap-1 mt-2.5 overflow-x-auto pb-1 scrollbar-none">
                    {filterOptions.map(
                        /** Render a selectable filter pill. */ (opt) => {
                            const isActive = statusFilter === opt.value;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={
                                        /** Apply the chosen status filter. */ () => {
                                            return onStatusFilterChange(opt.value);
                                        }
                                    }
                                    className={`text-xs px-2.5 py-1 rounded-full border transition-colors whitespace-nowrap cursor-pointer ${
                                        isActive
                                            ? 'bg-primary text-primary-foreground border-primary font-medium'
                                            : 'bg-background hover:bg-muted text-muted-foreground border-border'
                                    }`}
                                    data-testid={`filter-${opt.value}`}
                                >
                                    {opt.label}
                                </button>
                            );
                        },
                    )}
                </div>
            </div>

            <div className="flex gap-1 border-b p-2">
                {(['List', 'Kanban', 'Calendar'] as const).map(
                    /** Render a layout selector. */ (view) => {
                        return (
                            <Button
                                key={view}
                                size="sm"
                                variant={mode === view ? 'secondary' : 'ghost'}
                                aria-pressed={mode === view}
                                onClick={
                                    /** Switch to this layout. */ () => {
                                        return setMode(view);
                                    }
                                }
                            >
                                {view}
                            </Button>
                        );
                    },
                )}
            </div>
            <div key={mode} className="min-h-0 flex-1 overflow-auto" data-testid="task-results-scroll">
                {mode === 'Kanban' ? (
                    <TaskBoard {...layout} onMoveTask={onMoveTask} isMovingTask={isMovingTask} />
                ) : mode === 'Calendar' ? (
                    <TaskCalendar {...layout} month={month} onMonthChange={setMonth} />
                ) : (
                    <div className="p-3 space-y-2">
                        {tasks.length === 0 ? (
                            <div className="py-12 text-center text-muted-foreground text-xs">
                                No tasks found matching your criteria.
                            </div>
                        ) : (
                            tasks.map(
                                /** Render each matching list card. */ (task) => {
                                    const isSelected = task.id === selectedTaskId;
                                    return (
                                        <Card
                                            key={task.id}
                                            className={`relative gap-0 p-3 cursor-pointer transition-all border text-left rounded-lg ${
                                                isSelected
                                                    ? 'border-primary/80 bg-accent/60 shadow-xs ring-1 ring-primary/40'
                                                    : 'border-border/70 hover:border-border hover:bg-accent/20 bg-background'
                                            }`}
                                        >
                                            <div className="flex items-start justify-between gap-2 mb-1.5">
                                                <h3 className="text-sm font-medium line-clamp-1 text-foreground">
                                                    <button
                                                        type="button"
                                                        onClick={
                                                            /** Open details for this card. */ () => {
                                                                return onSelectTask(task.id);
                                                            }
                                                        }
                                                        data-testid={`task-item-${task.id}`}
                                                        className="text-left after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring"
                                                    >
                                                        {task.title}
                                                    </button>
                                                </h3>
                                                <TaskStatusBadge status={task.status} />
                                            </div>

                                            <p className="text-xs text-muted-foreground line-clamp-1 mb-1">
                                                {task.description}
                                            </p>

                                            <div className="flex items-center justify-between text-[11px] text-muted-foreground  gap-2">
                                                <div
                                                    className="flex items-center gap-1.5 truncate max-w-[170px]"
                                                    title={task.workspacePath}
                                                >
                                                    <FolderGit2 className="size-3 shrink-0" />
                                                    <span className="truncate">
                                                        {task.workspacePath.split('/').filter(Boolean).pop() ||
                                                            task.workspacePath}
                                                    </span>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    {task.schedule && (
                                                        <span
                                                            title={formatTaskSchedule(task.schedule)}
                                                            aria-label={formatTaskSchedule(task.schedule)}
                                                        >
                                                            <CalendarClock
                                                                className="size-3 text-primary"
                                                                aria-hidden="true"
                                                            />
                                                        </span>
                                                    )}
                                                    {task.nextTaskId && (
                                                        <span title="Linked to follow-up task">
                                                            <Link2 className="size-3 text-primary" />
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </Card>
                                    );
                                },
                            )
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
