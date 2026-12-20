'use client';

import { IntelligenceSelector } from '@/components/intelligence-selector';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { WorkspaceSelector } from '@/components/workspace-selector';
import { useGetWorkspacesQuery } from '@/features/workspaces/workspaces-api';
import type { AcpAgentView, ProviderWithModels, TaskCreateInput } from 'core/dto';
import { type FormEvent, useId, useState } from 'react';

interface CreateTaskDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (input: TaskCreateInput) => Promise<void>;
    isSubmitting?: boolean;
    providers: ProviderWithModels[];
    agents: AcpAgentView[];
}

// Tie the form draft to the lifetime of the open dialog.
export function CreateTaskDialog({ open, onOpenChange, ...formProps }: CreateTaskDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] min-h-0 grid-rows-[minmax(0,1fr)] overflow-hidden p-0 sm:max-w-lg">
                {open && (
                    <CreateTaskForm
                        {...formProps}
                        onCancel={() => {
                            return onOpenChange(false);
                        }}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

// Resolve the draft into the task API payload using the currently available choices.
export function CreateTaskForm({
    planStep,
    initial,
    onCancel,
    onSubmit,
    isSubmitting = false,
    providers,
    agents,
}: Omit<CreateTaskDialogProps, 'open' | 'onOpenChange'> & {
    onCancel: () => void;
    planStep?: string;
    initial?: { title: string; description: string; workspaceId: string | null; choice: string | null };
}) {
    const { data: workspaces = [] } = useGetWorkspacesQuery();
    const prefix = useId();
    const [title, setTitle] = useState(initial?.title ?? '');
    const [description, setDescription] = useState(initial?.description ?? '');
    const [workspaceId, setWorkspaceId] = useState<string | null>(initial?.workspaceId ?? null);
    const [workspacePath, setWorkspacePath] = useState('');
    const [useManualPath, setUseManualPath] = useState(false);
    const [executionChoice, setExecutionChoice] = useState<string | null>(initial?.choice ?? null);

    const models = providers.flatMap((provider) => {
        return provider.models.map((model) => {
            return {
                value: `${provider.name}:${model.modelId}`,
                provider: provider.name,
                modelId: model.modelId,
                label: model.name || model.modelId,
            };
        });
    });
    const enabledAgents = agents.filter((agent) => {
        return agent.enabled;
    });
    const defaultChoice = models[0]?.value ?? (enabledAgents[0] ? `agent:${enabledAgents[0].id}` : null);
    const selectedChoice = executionChoice ?? defaultChoice;
    const agent = enabledAgents.find((candidate) => {
        return `agent:${candidate.id}` === selectedChoice;
    });
    const model = models.find((candidate) => {
        return candidate.value === selectedChoice;
    });

    const manualPath = workspacePath.trim();
    const matchedWorkspace = workspaces.find((workspace) => {
        return workspace.canonicalPath === manualPath || workspace.rawPath === manualPath;
    });
    const targetWorkspaceId = useManualPath ? matchedWorkspace?.id : workspaceId;
    const targetPath = useManualPath
        ? manualPath
        : (workspaces.find((workspace) => {
              return workspace.id === workspaceId;
          })?.canonicalPath ?? '');
    const execution = agent
        ? { runtime: 'agent' as const, provider: null, modelId: null, agentId: agent.id }
        : model && { runtime: 'model' as const, provider: model.provider, modelId: model.modelId, agentId: null };
    const canSubmit =
        execution && Boolean(title.trim() && description.trim() && (targetWorkspaceId || targetPath) && !isSubmitting);

    // Keep the draft available until the caller closes the dialog after a successful create.
    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!canSubmit) return;

        await onSubmit({
            title: title.trim(),
            description: description.trim(),
            workspaceId: targetWorkspaceId ?? undefined,
            workspacePath: targetPath,
            ...execution,
        });
    };

    return (
        <form onSubmit={handleSubmit} className="@container flex min-h-0 flex-col">
            {initial ? (
                <div className="px-4 pt-3 pb-1">
                    <h3 className="font-semibold">{planStep ?? 'Review task'}</h3>
                    <p className="text-sm text-muted-foreground">
                        {planStep
                            ? 'Choose a saved workspace and worker. Nothing is saved until final review.'
                            : 'Saving creates the task. Run it separately.'}
                    </p>
                </div>
            ) : (
                <DialogHeader className="shrink-0 px-6 pt-6 pb-4 pr-16">
                    <DialogTitle>Create task</DialogTitle>
                    <DialogDescription className="sr-only">
                        Add instructions and choose where and how the task will run.
                    </DialogDescription>
                </DialogHeader>
            )}

            <div className="min-h-0 space-y-3 overflow-y-auto px-4 py-2">
                <div className="space-y-2">
                    <label htmlFor={prefix + '-task-title'} className="text-sm font-medium">
                        Title
                    </label>
                    <Input
                        id={prefix + '-task-title'}
                        placeholder="e.g., Add authentication middleware"
                        value={title}
                        onChange={(event) => {
                            return setTitle(event.target.value);
                        }}
                        required
                        data-testid="task-title-input"
                    />
                </div>

                <div className="space-y-2">
                    <label htmlFor={prefix + '-task-description'} className="text-sm font-medium">
                        Instructions
                    </label>
                    <Textarea
                        id={prefix + '-task-description'}
                        placeholder="Describe what to do and how to verify it."
                        value={description}
                        onChange={(event) => {
                            return setDescription(event.target.value);
                        }}
                        required
                        className={initial ? 'min-h-16 resize-y' : 'min-h-24 resize-y'}
                        data-testid="task-description-input"
                    />
                </div>

                <div className="grid gap-3 @lg:grid-cols-2">
                    <fieldset className="min-w-0">
                        <legend className="mb-2 text-sm font-medium">Workspace</legend>
                        {useManualPath ? (
                            <Input
                                id={prefix + '-task-workspace'}
                                aria-label="Workspace path"
                                placeholder="Enter a folder path"
                                value={workspacePath}
                                onChange={(event) => {
                                    return setWorkspacePath(event.target.value);
                                }}
                                required
                                data-testid="task-workspace-input"
                            />
                        ) : (
                            <WorkspaceSelector
                                value={workspaceId}
                                onChange={setWorkspaceId}
                                className="w-full justify-between"
                                placeholder="Select workspace"
                            />
                        )}
                        {!planStep && (
                            <Button
                                type="button"
                                variant="link"
                                className="h-auto px-0"
                                aria-expanded={useManualPath}
                                onClick={() => {
                                    return setUseManualPath(!useManualPath);
                                }}
                            >
                                {useManualPath ? 'Choose a saved workspace' : 'Enter a folder path'}
                            </Button>
                        )}
                    </fieldset>

                    <fieldset className="min-w-0">
                        <legend className="mb-2 text-sm font-medium">Run with</legend>
                        <div className="flex flex-wrap items-center justify-between gap-2 ">
                            <span className="min-w-0 break-all text-sm text-muted-foreground">
                                {agent?.name ?? model?.label ?? 'Choose a model or agent'}
                            </span>
                            <div className="flex gap-1 rounded-lg bg-muted p-1">
                                <IntelligenceSelector
                                    providers={providers}
                                    agents={agents}
                                    value={agent ? selectedChoice : (model?.value ?? null)}
                                    onChange={setExecutionChoice}
                                    showAddProvider
                                    showAddAgent
                                />
                            </div>
                        </div>
                    </fieldset>
                </div>
            </div>

            <DialogFooter
                className={
                    initial
                        ? 'sticky bottom-0 shrink-0 flex-row justify-end border-t bg-card px-4 py-2'
                        : 'mx-6 mt-4 shrink-0 border-t py-4'
                }
            >
                <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
                    Cancel
                </Button>
                <Button type="submit" disabled={!canSubmit} data-testid="submit-create-task">
                    {planStep ? 'Continue' : isSubmitting ? 'Creating…' : 'Create task'}
                </Button>
            </DialogFooter>
        </form>
    );
}
