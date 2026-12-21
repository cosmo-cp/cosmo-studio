'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { UIMessage } from 'ai';
import type { ChatTaskResult, Task } from 'core/dto';
import { Button } from '@/components/ui/button';
import { TaskOutcome } from './task-plan';
import { useConfirmReviewMutation } from '../tasks-api';

// Ignore unrelated stream metadata and never accept tool text as a review.
export function assistantTasks(message?: UIMessage) {
    if (message?.role !== 'assistant') return;
    const result = (message.metadata as { taskResult?: ChatTaskResult } | undefined)?.taskResult;
    if (result?.requestId && Array.isArray(result.tasks)) return result;
}

// Keep review controls in view while long instructions scroll independently.
export function TaskResults({
    result,
    onClose,
    onReviewed,
    onChoose,
}: {
    result: ChatTaskResult;
    onClose: () => void;
    onReviewed?: () => void;
    onChoose: (id: string) => void;
}) {
    const [confirm, { isLoading }] = useConfirmReviewMutation();
    const [saved, setSaved] = useState<Task>();
    const [failed, setFailed] = useState(false);
    const change = saved ? undefined : result.change;
    const label =
        change && 'close' in change ? 'Close task' : change && 'comment' in change ? 'Add comment' : 'Save changes';
    const tasks = saved ? [{ id: saved.id, title: saved.title, status: saved.status }] : result.tasks;
    // Only the opaque review ID is sent to the backend.
    async function submit() {
        const response = await confirm(result.requestId);
        if ('data' in response && response.data) {
            setSaved(response.data);
            onReviewed?.();
        } else setFailed(true);
    }
    return (
        <section
            aria-label="Workspace tasks"
            className="mb-3 rounded-xl border bg-card p-4 text-sm text-card-foreground"
        >
            <div className="max-h-[32dvh] space-y-3 overflow-auto break-words">
                {saved ? (
                    <strong role="status">Task updated</strong>
                ) : (
                    <p className="text-muted-foreground">{result.notice}</p>
                )}
                {tasks.map((task) => {
                    return (
                        <div key={task.id} className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <Link
                                    className="min-w-0 font-medium underline underline-offset-4"
                                    href={'/tasks?task=' + encodeURIComponent(task.id)}
                                >
                                    {task.title}
                                </Link>
                                <span className="text-muted-foreground">{task.status.replaceAll('_', ' ')}</span>
                                {!saved && !change && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                            onChoose(task.id);
                                        }}
                                    >
                                        Choose
                                    </Button>
                                )}
                            </div>
                            {!change && 'description' in task && task.status !== 'not_started' && (
                                <TaskOutcome id={task.id} />
                            )}
                            {'description' in task &&
                                (change ? (
                                    <details>
                                        <summary className="cursor-pointer text-xs font-medium text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring">
                                            Current instructions
                                        </summary>
                                        <p className="whitespace-pre-wrap text-muted-foreground">{task.description}</p>
                                    </details>
                                ) : (
                                    <p className="whitespace-pre-wrap text-muted-foreground">{task.description}</p>
                                ))}
                        </div>
                    );
                })}
                {change && (
                    <div className="space-y-1 whitespace-pre-wrap rounded-lg bg-muted p-3">
                        {'close' in change ? (
                            'Change status to closed'
                        ) : 'comment' in change ? (
                            <>
                                <strong>New comment</strong>
                                <p>{change.comment}</p>
                            </>
                        ) : (
                            <>
                                {change.title && (
                                    <>
                                        <strong>New title</strong>
                                        <p>{change.title}</p>
                                    </>
                                )}
                                {change.description && (
                                    <>
                                        <strong>New instructions</strong>
                                        <p>{change.description}</p>
                                    </>
                                )}
                            </>
                        )}
                    </div>
                )}
            </div>
            {failed && <p role="alert">Check the linked task and request a fresh review before trying again.</p>}
            <div className="mt-3 flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" disabled={isLoading} onClick={onClose}>
                    {change && !failed ? 'Cancel' : 'Dismiss'}
                </Button>
                {change && !failed && (
                    <Button type="button" disabled={isLoading} onClick={submit}>
                        {label}
                    </Button>
                )}
            </div>
        </section>
    );
}
