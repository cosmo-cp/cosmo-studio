import { Button } from '@/components/ui/button';
import type { Task } from 'core/dto';
import { addMonths, eachDayOfInterval, endOfMonth, format, getDay, isToday } from 'date-fns';
import React from 'react';
import { TaskStatusBadge } from './task-status-badge';

interface LayoutProps {
    tasks: Task[];
    selectedTaskId: string | null;
    onSelectTask: (id: string) => void;
}

export const taskStatuses = ['not_started', 'in_progress', 'done', 'failed', 'cancelled', 'closed'] as const;

// Keep selection independent of execution and status changes.
function TaskTile({
    task,
    selectedTaskId,
    onSelectTask,
    compact,
}: Omit<LayoutProps, 'tasks'> & { task: Task; compact?: boolean }) {
    return (
        <button
            type="button"
            aria-pressed={selectedTaskId === task.id}
            onClick={() => {
                return onSelectTask(task.id);
            }}
            title={task.title}
            className="block w-full rounded-md border bg-card p-2 text-left text-xs shadow-xs hover:bg-accent aria-pressed:border-primary focus-visible:ring-2 focus-visible:ring-ring"
        >
            <span className="line-clamp-2 break-words font-medium">{task.title}</span>
            {compact ? (
                <span className="sr-only">{task.status.replaceAll('_', ' ')}</span>
            ) : (
                <span className="mt-2 block truncate text-muted-foreground">{task.workspacePath}</span>
            )}
        </button>
    );
}

// Keep the lifecycle order stable when filters empty a lane.
export function TaskBoard({ tasks, ...selection }: LayoutProps) {
    return (
        <div className="flex min-w-max gap-3 p-3">
            {taskStatuses.map((status) => {
                const group = tasks.filter((task) => {
                    return task.status === status;
                });
                return (
                    <section key={status} className="w-56 flex-1 space-y-2 rounded-lg bg-muted/50 p-2">
                        <h3 className="flex items-center justify-between text-xs text-muted-foreground">
                            <TaskStatusBadge status={status} />
                            {group.length}
                        </h3>
                        {group.map((task) => {
                            return <TaskTile key={task.id} task={task} {...selection} />;
                        })}
                    </section>
                );
            })}
        </div>
    );
}

// Use local dates for both serialized HTTP timestamps and desktop Dates.
export function TaskCalendar({
    tasks,
    month,
    onMonthChange,
    ...selection
}: LayoutProps & { month: Date; onMonthChange: (month: Date) => void }) {
    const byDate = new Map<string, Task[]>();
    for (const task of tasks) {
        const anchor = task.nextRunAt ?? task.createdAt;
        const key = new Date(anchor).toDateString();
        const group = byDate.get(key) ?? [];
        group.push(task);
        byDate.set(key, group);
    }
    return (
        <div className="p-3">
            <div className="sticky left-0 mb-3 flex flex-wrap items-center gap-1">
                <h3 aria-live="polite" className="mr-auto text-sm font-medium">
                    Tasks in {format(month, 'MMMM yyyy')}
                </h3>
                <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                        return onMonthChange(addMonths(month, -1));
                    }}
                >
                    Previous
                </Button>
                <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                        return onMonthChange(addMonths(month, 1));
                    }}
                >
                    Next
                </Button>
            </div>
            <div className="grid min-w-[42rem] grid-cols-7 gap-px overflow-hidden rounded-lg border bg-border">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => {
                    return (
                        <div key={day} className="bg-muted p-2 text-center text-xs">
                            {day}
                        </div>
                    );
                })}
                {eachDayOfInterval({ start: month, end: endOfMonth(month) }).map((day) => {
                    return (
                        <section
                            key={day.getDate()}
                            style={{ gridColumnStart: getDay(day) + 1 }}
                            className="min-h-24 space-y-1 bg-background p-1"
                        >
                            <h4
                                aria-current={isToday(day) ? 'date' : undefined}
                                className="w-fit rounded-full px-2 py-1 text-xs aria-[current=date]:bg-primary aria-[current=date]:text-primary-foreground"
                            >
                                {day.getDate()}
                            </h4>
                            {byDate.get(day.toDateString())?.map((task) => {
                                return <TaskTile key={task.id} task={task} compact {...selection} />;
                            })}
                        </section>
                    );
                })}
            </div>
        </div>
    );
}
