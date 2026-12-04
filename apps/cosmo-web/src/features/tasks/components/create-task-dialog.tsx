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
import { type FormEvent, useState } from 'react';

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
function CreateTaskForm({
    onCancel,
    onSubmit,
    isSubmitting = false,
    providers,
    agents,
}: Omit<CreateTaskDialogProps, 'open' | 'onOpenChange'> & { onCancel: () => void }) {
    const { data: workspaces = [] } = useGetWorkspacesQuery();
    const [scheduleStart, setScheduleStart] = useState(false);
    const [startTime, setStartTime] = useState('');
    const [scheduleError, setScheduleError] = useState(false);
    const [title, setTitle] = useState('');
    const [description, setDescription] = useState('');
    const [workspaceId, setWorkspaceId] = useState<string | null>(null);
    const [workspacePath, setWorkspacePath] = useState('');
    const [useManualPath, setUseManualPath] = useState(false);
    const [executionChoice, setExecutionChoice] = useState<string | null>(null);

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
        execution &&
        Boolean(
            title.trim() &&
                description.trim() &&
                (targetWorkspaceId || targetPath) &&
                (!scheduleStart || startTime) &&
                !isSubmitting,
        );

    // Keep the draft available until the caller closes the dialog after a successful create.
    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (!canSubmit) return;

        const scheduledAt = scheduleStart ? new Date(startTime) : undefined;
        if (scheduledAt && !(scheduledAt.getTime() > Date.now())) {
            setScheduleError(true);
            return;
        }

        await onSubmit({
            ...(scheduledAt && { scheduledAt: scheduledAt }),
            title: title.trim(),
            description: description.trim(),
            workspaceId: targetWorkspaceId ?? undefined,
            workspacePath: targetPath,
            ...execution,
        });
    };

    return (
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
            <DialogHeader className="shrink-0 px-6 pt-6 pb-4 pr-16">
                <DialogTitle>Create task</DialogTitle>
                <DialogDescription className="sr-only">
                    Add instructions and choose where and how the task will run.
                </DialogDescription>
            </DialogHeader>

            <div className="min-h-0 space-y-4 overflow-y-auto px-6 py-1">
                <div className="space-y-2">
                    <label htmlFor="task-title" className="text-sm font-medium">
                        Title
                    </label>
                    <Input
                        id="task-title"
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
                    <label htmlFor="task-description" className="text-sm font-medium">
                        Instructions
                    </label>
                    <Textarea
                        id="task-description"
                        placeholder="Describe what to do and how to verify it."
                        value={description}
                        onChange={(event) => {
                            return setDescription(event.target.value);
                        }}
                        required
                        className="min-h-24 resize-y"
                        data-testid="task-description-input"
                    />
                </div>

                <fieldset className="min-w-0 space-y-2">
                    <legend className="mb-2 text-sm font-medium">Workspace</legend>
                    {useManualPath ? (
                        <Input
                            id="task-workspace"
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
                </fieldset>

                <fieldset className="min-w-0">
                    <legend className="mb-2 text-sm font-medium">Run with</legend>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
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
                <div className="space-y-2 pb-1">
                    <label className="flex items-center gap-2 text-sm font-medium">
                        <input
                            type="checkbox"
                            className="size-4 accent-primary"
                            checked={scheduleStart}
                            onChange={(event) => {
                                setScheduleStart(event.target.checked);
                                setScheduleError(false);
                            }}
                        />
                        Schedule start
                    </label>
                    {scheduleStart && (
                        <>
                            <label htmlFor="task-start-time" className="sr-only">
                                Start date and time
                            </label>
                            <Input
                                id="task-start-time"
                                type="datetime-local"
                                value={startTime}
                                onChange={(event) => {
                                    setStartTime(event.target.value);
                                    setScheduleError(false);
                                }}
                                required
                                aria-invalid={scheduleError}
                                aria-describedby="task-start-time-hint"
                            />
                            <p id="task-start-time-hint" className="text-xs text-muted-foreground">
                                {Intl.DateTimeFormat().resolvedOptions().timeZone}
                            </p>
                            {scheduleError && (
                                <p role="alert" className="text-xs text-destructive">
                                    Choose a future date and time.
                                </p>
                            )}
                        </>
                    )}
                </div>
            </div>

            <DialogFooter className="mx-6 mt-4 shrink-0 border-t py-4">
                <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
                    Cancel
                </Button>
                <Button type="submit" disabled={!canSubmit} data-testid="submit-create-task">
                    {isSubmitting ? 'Creating…' : scheduleStart ? 'Schedule task' : 'Create task'}
                </Button>
            </DialogFooter>
        </form>
    );
}
