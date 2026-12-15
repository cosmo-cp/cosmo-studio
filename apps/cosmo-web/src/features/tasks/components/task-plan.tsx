'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { Task, TaskCreateInput, AcpAgentView, ProviderWithModels } from 'core/dto';
import { Button } from '@/components/ui/button';
import { useSavePlan, useStartPlan, useGetTaskQuery, useGetTaskCommentsQuery } from '../tasks-api';
import type { ChatDraft } from './chat-task-card';
import { CreateTaskForm } from './create-task-dialog';

// Keep worker output local to the review surface and out of model messages.
export function TaskOutcome({ id }: { id: string }) {
    const { data: notes } = useGetTaskCommentsQuery(id);
    const latest = notes?.findLast((note) => {
        return note.authorType !== 'human';
    });
    return latest ? <p className="whitespace-pre-wrap text-sm">{latest.content}</p> : null;
}

// Poll the existing Tasks cache so background handoffs remain visible.
function Progress({ step }: { step: Task }) {
    const { data } = useGetTaskQuery(step.id);
    return (
        <div>
            <Link className="underline" href={'/tasks?task=' + step.id}>
                {step.title}
            </Link>
            <span role="status"> · {(data ?? step).status.replaceAll('_', ' ')}</span>
            {data && data.status !== 'not_started' && <TaskOutcome id={step.id} />}
        </div>
    );
}

// Keep assignments editable until the complete sequence has been reviewed.
export function TaskPlan({
    steps,
    workspaceId,
    choice,
    providers,
    agents,
    onClose,
}: {
    steps: ChatDraft[];
    workspaceId: string | null;
    choice: string | null;
    providers: ProviderWithModels[];
    agents: AcpAgentView[];
    onClose: () => void;
}) {
    const [index, setIndex] = useState(0);
    const [inputs, setInputs] = useState<TaskCreateInput[]>([]);
    const [saved, setSaved] = useState<Task[]>();
    const [started, setStarted] = useState(false);
    const [save, saving] = useSavePlan();
    const [start, starting] = useStartPlan();
    const busy = saving.isLoading || starting.isLoading;
    const step = steps[index];
    const previous = inputs[index];
    const selected = previous
        ? previous.agentId
            ? 'agent:' + previous.agentId
            : previous.provider + ':' + previous.modelId
        : choice;
    // Keep save and execution on distinct actions.
    async function commit() {
        const response = await save(inputs);
        if ('data' in response && response.data) setSaved(response.data);
    }
    async function run() {
        if (!saved) return;
        const response = await start(saved);
        if ('data' in response && response.data) setStarted(true);
    }
    return (
        <section
            aria-label="Task sequence"
            className="mb-3 max-h-[48dvh] overflow-auto rounded-xl border bg-card text-card-foreground"
        >
            {step ? (
                <CreateTaskForm
                    key={step.requestId}
                    planStep={'Step ' + (index + 1) + ' of ' + steps.length}
                    initial={{
                        title: previous?.title ?? step.title,
                        description: previous?.description ?? step.description,
                        workspaceId: previous?.workspaceId ?? workspaceId,
                        choice: selected,
                    }}
                    agents={agents}
                    providers={providers}
                    isSubmitting={false}
                    onCancel={onClose}
                    onSubmit={async (input) => {
                        const updated = inputs.slice();
                        updated[index] = { ...input, requestId: step.requestId };
                        setInputs(updated);
                        setIndex(updated.length === steps.length ? steps.length : index + 1);
                    }}
                />
            ) : (
                <div className="p-4 text-sm">
                    <h3 className="font-semibold">{saved ? 'Saved sequence' : 'Review sequence'}</h3>
                    <p className="text-muted-foreground">
                        Starting authorizes all steps in order. Each runs only after the previous step succeeds. Workers
                        may change files and use credits.
                    </p>
                    <ol className="my-3 list-decimal space-y-3 pl-5">
                        {inputs.map((item, i) => {
                            return (
                                <li className="break-words" key={item.requestId}>
                                    {saved ? <Progress step={saved[i]} /> : <strong>{item.title}</strong>}
                                    <p className="text-muted-foreground">
                                        {item.workspacePath} ·{' '}
                                        {item.agentId
                                            ? (agents.find((agent) => {
                                                  return agent.id === item.agentId;
                                              })?.name ?? item.agentId)
                                            : item.provider + ' / ' + item.modelId}
                                    </p>
                                    <details>
                                        <summary className="cursor-pointer">Instructions</summary>
                                        <p className="whitespace-pre-wrap">{item.description}</p>
                                    </details>
                                    {!saved && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={busy}
                                            onClick={() => {
                                                setIndex(i);
                                            }}
                                        >
                                            Edit step {i + 1}
                                        </Button>
                                    )}
                                </li>
                            );
                        })}
                    </ol>
                    <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t bg-card py-2">
                        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
                            {saved ? 'Dismiss' : 'Cancel'}
                        </Button>
                        {!saved ? (
                            <Button type="button" disabled={busy} onClick={commit}>
                                Save sequence
                            </Button>
                        ) : (
                            !started && (
                                <Button key="start" type="button" disabled={busy} onClick={run}>
                                    Start sequence
                                </Button>
                            )
                        )}
                    </div>
                </div>
            )}
        </section>
    );
}
