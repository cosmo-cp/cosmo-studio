/** Renders board and calendar layouts from page data and delegates persistence to the caller. */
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

/** Open details on activation and expose native dragging only for eligible board cards. */
function TaskTile({
    task,
    selectedTaskId,
    onSelectTask,
    compact,
    onDragStart,
    onDragEnd,
}: Omit<LayoutProps, 'tasks'> & { task: Task; compact?: boolean } & Pick<
        React.ButtonHTMLAttributes<HTMLButtonElement>,
        'onDragStart' | 'onDragEnd'
    >) {
    return (
        <button
            type="button"
            draggable={Boolean(onDragStart)}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
            aria-pressed={selectedTaskId === task.id}
            onClick={
                /** Open the card with pointer or keyboard activation. */ () => {
                    return onSelectTask(task.id);
                }
            }
            title={task.title}
            className="block w-full [&[draggable=true]]:cursor-grab active:[&[draggable=true]]:cursor-grabbing rounded-md border bg-card p-2 text-left text-xs shadow-xs hover:bg-accent aria-pressed:border-primary focus-visible:ring-2 focus-visible:ring-ring"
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

const taskDragType = 'application/x-cosmo-kanban-task';

interface BoardProps extends LayoutProps {
    onMoveTask?: (status: Task['status'], id: string) => Promise<void>;
    isMovingTask?: boolean;
}

/** Group filtered cards by status and delegate accepted drops to the page mutation. */
export function TaskBoard({ tasks, onMoveTask, isMovingTask, ...selection }: BoardProps) {
    const [sourceId, setSourceId] = React.useState<string | null>(null);
    const [hovered, setHovered] = React.useState<Task['status'] | null>(null);
    const source = tasks.find(
        /** Resolve the current source after polling or filtering. */ (task) => {
            return task.id === sourceId;
        },
    );

    /** Clear local drag feedback on drop, Escape or a release outside the board. */
    function endDrag() {
        setSourceId(null);
        setHovered(null);
    }

    return (
        <div className="flex min-h-full min-w-max gap-3 p-3">
            {taskStatuses.map(
                /** Render each destination even when the current filter leaves it empty. */ (status) => {
                    const canDrop =
                        onMoveTask &&
                        !isMovingTask &&
                        source &&
                        source.status !== 'in_progress' &&
                        source.status !== status;
                    const group = tasks.filter(
                        /** Keep the shared query order within each column. */ (task) => {
                            return task.status === status;
                        },
                    );
                    return (
                        <section
                            key={status}
                            aria-label={status.replaceAll('_', ' ')}
                            onDragOver={
                                /** Enable native drop only for an eligible board drag. */ (event) => {
                                    if (canDrop && event.dataTransfer.types.includes(taskDragType)) {
                                        event.preventDefault();
                                        event.dataTransfer.dropEffect = 'move';
                                        setHovered(status);
                                    }
                                }
                            }
                            onDragLeave={
                                /** Retain feedback when crossing children within a column. */ (event) => {
                                    if (
                                        !event.currentTarget.contains(event.relatedTarget as Node | null) &&
                                        hovered === status
                                    )
                                        setHovered(null);
                                }
                            }
                            onDrop={
                                /** Recheck the payload and latest task state before saving the move. */ (event) => {
                                    if (canDrop && event.dataTransfer.getData(taskDragType) === source.id) {
                                        event.preventDefault();
                                        void onMoveTask(status, source.id);
                                    }
                                    endDrag();
                                }
                            }
                            className={`w-56 flex-1 space-y-2 rounded-lg bg-muted/50 p-2 ${canDrop && hovered === status ? 'outline-2 outline-dashed outline-primary -outline-offset-2' : ''}`}
                        >
                            <h3 className="flex items-center justify-between text-xs text-muted-foreground">
                                <TaskStatusBadge status={status} />
                                {group.length}
                            </h3>
                            {group.map(
                                /** Bind the drag source to this card without changing selection. */ (task) => {
                                    return (
                                        <TaskTile
                                            key={task.id}
                                            task={task}
                                            {...selection}
                                            onDragStart={
                                                onMoveTask && !isMovingTask && status !== 'in_progress'
                                                    ? /** Publish only the task ID for the duration of this native drag. */ (
                                                          event,
                                                      ) => {
                                                          event.dataTransfer.setData(taskDragType, task.id);
                                                          event.dataTransfer.effectAllowed = 'move';
                                                          setSourceId(task.id);
                                                      }
                                                    : undefined
                                            }
                                            onDragEnd={endDrag}
                                        />
                                    );
                                },
                            )}
                        </section>
                    );
                },
            )}
        </div>
    );
}

/** Render tasks on their local scheduled or creation date for the selected month. */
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
                    onClick={
                        /** Navigate to the previous month. */ () => {
                            return onMonthChange(addMonths(month, -1));
                        }
                    }
                >
                    Previous
                </Button>
                <Button
                    size="sm"
                    variant="outline"
                    onClick={
                        /** Navigate to the next month. */ () => {
                            return onMonthChange(addMonths(month, 1));
                        }
                    }
                >
                    Next
                </Button>
            </div>
            <div className="grid min-w-[42rem] grid-cols-7 gap-px overflow-hidden rounded-lg border bg-border">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(
                    /** Label each weekday column. */ (day) => {
                        return (
                            <div key={day} className="bg-muted p-2 text-center text-xs">
                                {day}
                            </div>
                        );
                    },
                )}
                {eachDayOfInterval({ start: month, end: endOfMonth(month) }).map(
                    /** Place each day under its weekday. */ (day) => {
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
                                {byDate.get(day.toDateString())?.map(
                                    /** Display selectable tasks in the date cell. */ (task) => {
                                        return <TaskTile key={task.id} task={task} compact {...selection} />;
                                    },
                                )}
                            </section>
                        );
                    },
                )}
            </div>
        </div>
    );
}
