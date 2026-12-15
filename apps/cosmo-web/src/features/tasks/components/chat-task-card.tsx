'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { UIMessage } from 'ai';
import type { AcpAgentView, ProviderWithModels } from 'core/dto';
import { useCreateTaskMutation } from '../tasks-api';
import { CreateTaskForm } from './create-task-dialog';

import { TaskPlan } from './task-plan';
export type ChatDraft = {
    followUps?: { title: string; description: string; requestId: string }[];
    requestId: string;
    title: string;
    description: string;
};
export const taskCommand = /^\/task(?:\s|$)/i;

// Keep the fallback local even when the provider is unavailable.
export function manualDraft(text: string, messages: UIMessage[]): ChatDraft {
    const last = messages.at(-1);
    const context = last?.parts
        .filter((part) => {
            return part.type === 'text';
        })
        .map((part) => {
            return part.text;
        })
        .join('\n');
    const description = text.trim().replace(taskCommand, '').trim() || context?.trim().slice(0, 16000) || '';
    return {
        requestId: crypto.randomUUID(),
        title: description.split('\n')[0].slice(0, 100),
        description: description,
    };
}

// Only accept a text proposal in assistant metadata.
export function assistantDraft(message?: UIMessage) {
    if (message?.role !== 'assistant') return;
    const draft = (message.metadata as { taskDraft?: Partial<ChatDraft> } | undefined)?.taskDraft;
    if (
        draft &&
        typeof draft.requestId === 'string' &&
        typeof draft.title === 'string' &&
        typeof draft.description === 'string'
    )
        return draft as ChatDraft;
}

// Scope mutation and confirmation state to the mounted proposal.
export function ChatTaskCard({
    draft,
    workspaceId,
    choice,
    providers,
    agents,
    onClose,
    onSaved,
}: {
    draft: ChatDraft;
    workspaceId: string | null;
    choice: string | null;
    providers: ProviderWithModels[];
    agents: AcpAgentView[];
    onSaved: (task: { id: string; title: string }) => void;
    onClose: () => void;
}) {
    const [create, { isLoading }] = useCreateTaskMutation();

    const [failed, setFailed] = useState(false);
    if (draft.followUps?.length)
        return (
            <TaskPlan
                steps={[draft, ...draft.followUps]}
                workspaceId={workspaceId}
                choice={choice}
                providers={providers}
                agents={agents}
                onClose={onClose}
            />
        );
    return (
        <section
            aria-label="Task review"
            className="mb-3 max-h-[48dvh] overflow-auto rounded-xl border bg-card text-card-foreground"
        >
            {failed && (
                <p role="alert" className="px-6 pt-3 text-sm text-destructive">
                    Could not save. Check the fields and try again.
                </p>
            )}
            <CreateTaskForm
                initial={{ ...draft, workspaceId: workspaceId, choice: choice }}
                agents={agents}
                providers={providers}
                onCancel={onClose}
                isSubmitting={isLoading}
                onSubmit={async (input) => {
                    const result = await create({ ...input, requestId: draft.requestId });
                    if ('data' in result && result.data) onSaved(result.data);
                    else setFailed(true);
                }}
            />
        </section>
    );
}

// Keep the receipt separate so a new command can immediately start another task.
export function TaskReceipt({ saved, onClose }: { saved: { title: string; id: string }; onClose: () => void }) {
    return (
        <div className="flex flex-wrap items-center gap-3 p-4 text-sm">
            <span className="min-w-0 break-words">Created · {saved.title}</span>
            <Link className="underline" href={'/tasks?task=' + saved.id}>
                View task
            </Link>
            <button type="button" onClick={onClose}>
                Dismiss
            </button>
        </div>
    );
}
