/** Runs workspace tasks and routes transient response text. Core owns durable task records. */
import { TaskOutput } from './TaskOutput';
import type { NotificationRepository } from 'core/repositories/NotificationRepository';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { streamText, stepCountIs, tool, type ToolSet } from 'ai';
import type { Task } from 'core/dto';
import { getCoreLogger } from 'core/platform/CoreLogger';
import { McpClientManager } from 'core/services/McpClientManager';
import { ModelProviderService } from 'core/services/ModelProviderService';
import { SkillService } from 'core/services/SkillService';
import { TaskCommentService } from 'core/services/TaskCommentService';
import { TaskService } from 'core/services/TaskService';
import { WorkspaceService } from 'core/services/WorkspaceService';
import { CORETYPES } from 'core/types/types';
import { isProtectedRoot } from 'core/utils/pathSecurity';
import { inject, injectable } from 'inversify';
import { TYPES } from '../types';
import { AcpAgentRuntimeService } from './AcpAgentRuntimeService';
import { buildAgentSkillInstructions } from './agentSkillInstructions';
import {
    TASK_COMPLETION_INSTRUCTIONS,
    TASK_COMPLETION_TOOL_DESCRIPTION,
    type TaskVerdict,
    taskVerdictSchema,
} from './TaskCompletion';
import { WorkspaceBusyError, WorkspaceExecutionLockService } from './WorkspaceExecutionLockService';

const MAX_UPSTREAM_CONTEXT_CHARS = 8000; // ~2,000 tokens per Section 4.9

@injectable()
export class TaskExecutionService {
    // Canonical workspace path -> active { taskId, executionId }
    private readonly activeWorkspaces = new Map<
        string,
        { canonicalPath: string; taskId: string; executionId: string }
    >();
    private readonly activeAbortControllers = new Map<string, { controller: AbortController; executionId: string }>();

    private readonly output = new TaskOutput();

    /** Start a fresh controller view only while this process owns the run. */
    public openOutput(taskId: string): string | null {
        const active = this.activeAbortControllers.get(taskId);
        return active ? this.output.open(taskId, active.executionId) : null;
    }

    /** Drain or release an existing view without affecting task execution. */
    public readOutput(taskId: string, id: string, close: boolean): string | null {
        return this.output.read(taskId, id, this.activeAbortControllers.get(taskId)?.executionId, close);
    }

    /** Supply runtime dependencies for background execution. */
    constructor(
        @inject(CORETYPES.TaskService)
        private readonly taskService: TaskService,
        @inject(CORETYPES.TaskCommentService)
        private readonly taskCommentService: TaskCommentService,
        @inject(CORETYPES.ModelProviderService)
        private readonly modelProviderService: ModelProviderService,
        @inject(CORETYPES.McpClientManager)
        private readonly mcpClientManager: McpClientManager,
        @inject(TYPES.AcpAgentRuntimeService)
        private readonly acpAgentRuntimeService: AcpAgentRuntimeService,
        @inject(TYPES.WorkspaceExecutionLockService)
        private readonly workspaceLockService: WorkspaceExecutionLockService,
        @inject(CORETYPES.WorkspaceService)
        private readonly workspaceService: WorkspaceService,
        @inject(CORETYPES.SkillService)
        private readonly skillService: SkillService,
        @inject(CORETYPES.NotificationRepository) private readonly notices?: NotificationRepository,
    ) {}

    /** Verify workspace existence, prevent forbidden root access, and acquire mutual exclusion. */
    public validateAndLockWorkspace(
        workspacePath: string,
        taskId: string,
        executionId: string = crypto.randomUUID(),
        abortSignal?: AbortSignal,
        allowConcurrent = false,
    ): string {
        if (!fs.existsSync(workspacePath)) {
            throw new Error(`Workspace path does not exist: ${workspacePath}`);
        }

        const resolvedPath = path.resolve(workspacePath);
        if (isProtectedRoot(resolvedPath)) {
            throw new Error(
                `Targeting sensitive system directory or credential root is not permitted: ${workspacePath}`,
            );
        }

        let canonicalPath: string;
        try {
            canonicalPath = fs.realpathSync(resolvedPath);
        } catch {
            canonicalPath = resolvedPath;
        }

        if (isProtectedRoot(canonicalPath)) {
            throw new Error(
                `Targeting sensitive system directory or credential root is not permitted: ${workspacePath}`,
            );
        }

        try {
            this.workspaceLockService.acquireLease(canonicalPath, 'task', taskId, abortSignal, allowConcurrent);
        } catch (err) {
            if (err instanceof WorkspaceBusyError) {
                getCoreLogger().warn('Workspace collision rejected:', {
                    taskId: taskId,
                    activeOwner: err.ownerId,
                    activeType: err.ownerType,
                    canonicalPath: canonicalPath,
                });
                throw new Error(
                    `Workspace is currently busy running ${err.ownerType === 'task' ? 'Task ' : 'Chat '}${err.ownerId}.`,
                );
            }
            throw err;
        }

        this.activeWorkspaces.set(taskId, { canonicalPath: canonicalPath, taskId: taskId, executionId: executionId });
        return canonicalPath;
    }

    /** Safely release workspace lock and abort controller only if executionId matches. */
    private releaseLock(canonicalPath: string, taskId: string, executionId: string): void {
        const activeLock = this.activeWorkspaces.get(taskId);
        if (activeLock && activeLock.executionId === executionId) {
            this.workspaceLockService.releaseLease(canonicalPath, taskId);
            this.activeWorkspaces.delete(taskId);
        }

        const activeAbort = this.activeAbortControllers.get(taskId);
        if (activeAbort && activeAbort.executionId === executionId) {
            this.activeAbortControllers.delete(taskId);
        }
    }

    /** Inspect if a workspace directory is currently locked by a running task. */
    public isWorkspaceActive(workspacePath: string): boolean {
        try {
            if (!fs.existsSync(workspacePath)) {
                return false;
            }
            const canonicalPath = fs.realpathSync(path.resolve(workspacePath));
            return this.workspaceLockService.isWorkspaceBusy(canonicalPath);
        } catch {
            return false;
        }
    }

    /** Launch non-blocking background task execution, returning the in-progress task immediately. */
    public async execute(taskId: string): Promise<Task> {
        const targetTask = await this.taskService.getById(taskId);
        if (!targetTask) {
            throw new Error(`Task ${taskId} does not exist.`);
        }

        let targetWorkspacePath = targetTask.workspacePath;
        let allowConcurrent = false;
        if (targetTask.workspaceId) {
            const ws = await this.workspaceService.get(targetTask.workspaceId);
            if (ws) {
                targetWorkspacePath = ws.canonicalPath;
                allowConcurrent = ws.allowConcurrentSessions;
            }
        }

        const executionId = crypto.randomUUID();
        const abortController = new AbortController();
        const canonicalPath = this.validateAndLockWorkspace(
            targetWorkspacePath,
            taskId,
            executionId,
            abortController.signal,
            allowConcurrent,
        );
        let inProgressTask: Task;
        try {
            inProgressTask = await this.taskService.updateStatus(taskId, 'in_progress');
        } catch (error) {
            this.releaseLock(canonicalPath, taskId, executionId);
            throw error;
        }

        this.activeAbortControllers.set(taskId, { controller: abortController, executionId: executionId });

        getCoreLogger().info('Starting task execution:', {
            taskId: targetTask.id,
            executionId: executionId,
            workspacePath: canonicalPath,
            runtime: targetTask.runtime,
            provider: targetTask.provider,
            modelId: targetTask.modelId,
        });

        // Fire asynchronous background execution without blocking the IPC response
        void this.runTask(targetTask, canonicalPath, executionId, abortController.signal);

        return inProgressTask;
    }

    /** Cancel an actively running task execution, aborting the process and releasing the workspace. */
    public async cancel(taskId: string): Promise<void> {
        const active = this.activeAbortControllers.get(taskId);
        if (active) {
            active.controller.abort();
            this.activeAbortControllers.delete(taskId);
        }

        // Immediately release workspace lock associated with this task execution
        for (const [key, lockInfo] of this.activeWorkspaces.entries()) {
            if (lockInfo.taskId === taskId && (!active || lockInfo.executionId === active.executionId)) {
                this.workspaceLockService.releaseLease(lockInfo.canonicalPath, taskId);
                this.activeWorkspaces.delete(key);
                break;
            }
        }

        const taskRecord = await this.taskService.getById(taskId);
        if (taskRecord && taskRecord.status === 'in_progress') {
            await this.taskService.overrideStatus(taskId, 'cancelled');
            await this.taskCommentService.createComment({
                taskId: taskId,
                authorType: 'system',
                authorLabel: 'Cosmo System',
                content: 'Task execution cancelled by user.',
            });
        }
    }

    /** Reset tasks left in progress during an ungraceful shutdown or crash. */
    public async reconcileInterruptedTasks(): Promise<void> {
        const interruptedTasks = await this.taskService.listByStatus('in_progress');
        if (interruptedTasks.length === 0) {
            return;
        }

        getCoreLogger().info(`Reconciling ${interruptedTasks.length} interrupted task(s)...`);

        for (const t of interruptedTasks) {
            await this.taskService.updateStatus(t.id, 'failed');
            await this.notices?.publish({ taskId: t.id }, t.updatedAt.toISOString(), 'interruptedError');
            await this.taskCommentService.createComment({
                taskId: t.id,
                authorType: 'system',
                authorLabel: 'Cosmo System',
                content: 'Task execution interrupted due to unexpected application shutdown or restart.',
                metadata: { interruptedAt: new Date().toISOString() },
            });
        }
    }

    /** Build task prompt encapsulating upstream context within XML delimiters. */
    private async assemblePrompt(currentTask: Task): Promise<string> {
        const withLinks = await this.taskService.getWithLinks(currentTask.id);
        const upstreamTask = withLinks?.previousTask;

        if (!upstreamTask) {
            return currentTask.description;
        }

        // Retrieve upstream summary comments
        const upstreamComments = await this.taskCommentService.listComments(upstreamTask.id);
        const lastAgentComment = [...upstreamComments].reverse().find(
            /** Select only the latest agent outcome for handoff. */ (c) => {
                return c.authorType === 'agent';
            },
        );

        const upstreamSummary = lastAgentComment?.content ?? 'No outcome summary recorded.';

        let upstreamContext = `### Upstream Task: ${upstreamTask.title}\n${upstreamTask.description}\n\n### Upstream Outcome Summary\n${upstreamSummary}`;
        if (upstreamContext.length > MAX_UPSTREAM_CONTEXT_CHARS) {
            upstreamContext = `${upstreamContext.slice(0, MAX_UPSTREAM_CONTEXT_CHARS)}... [truncated]`;
        }

        return [
            '## Task Instructions',
            currentTask.description,
            '',
            '<upstream_task_context>',
            upstreamContext,
            '</upstream_task_context>',
        ].join('\n');
    }

    /** Background execution worker executing tools, updating database, and triggering downstream tasks. */
    private async runTask(
        currentTask: Task,
        canonicalPath: string,
        executionId: string,
        signal: AbortSignal,
    ): Promise<void> {
        let taskVerdict: TaskVerdict | null = null;
        let lockReleased = false;

        /** Validate and store the worker verdict only while this execution remains active. */
        const recordVerdict = async (input: unknown): Promise<string> => {
            if (signal.aborted) {
                return 'Task execution has already been cancelled.';
            }
            const parsed = taskVerdictSchema.parse(input);
            taskVerdict = parsed;
            return `Task status recorded as ${parsed.status}.`;
        };

        const completeTaskTool = tool({
            description: TASK_COMPLETION_TOOL_DESCRIPTION,
            inputSchema: taskVerdictSchema,
            /** Capture the model verdict for persistence after generation. */
            execute: async (input) => {
                return recordVerdict(input);
            },
        });

        try {
            const prompt = `${await this.assemblePrompt(currentTask)}\n\n${TASK_COMPLETION_INSTRUCTIONS}`;
            let finalOutputText = '';
            /** Consume both runtimes identically, propagating provider errors and preserving last-step summaries. */
            const generate = async (options: Parameters<typeof streamText>[0]) => {
                const result = streamText({
                    ...options,
                    /** Errors are handled by the worker without logging raw SDK payloads. */
                    onError: () => {
                        return undefined;
                    },
                });
                for await (const part of result.fullStream) {
                    if (part.type === 'error') throw part.error;
                    if (part.type === 'text-delta' && !signal.aborted) this.output.publish(executionId, part.text);
                }
                return signal.aborted ? '' : await result.text;
            };

            if (currentTask.runtime === 'agent') {
                if (!currentTask.agentId) {
                    throw new Error(`ACP Agent ID is required for agent runtime.`);
                }
                const skills = await buildAgentSkillInstructions(this.skillService);
                const provider = await this.acpAgentRuntimeService.createProvider(
                    currentTask.agentId,
                    canonicalPath,
                    currentTask.id,
                    undefined,
                    undefined,
                    undefined,
                    recordVerdict,
                );

                try {
                    finalOutputText = await generate({
                        model: provider.languageModel(),
                        prompt: skills ? `${skills}\n\n${prompt}` : prompt,
                        tools: (provider.tools ?? {}) as ToolSet,
                        stopWhen: stepCountIs(20),
                        abortSignal: signal,
                    });
                } finally {
                    provider.cleanup();
                }
            } else {
                const modelIdentifier = `${currentTask.provider}:${currentTask.modelId}`;
                const registry = await this.modelProviderService.getModelProviderRegistry();
                const mcpTools = await this.mcpClientManager.getAllTools();

                finalOutputText = await generate({
                    model: registry.languageModel(modelIdentifier as `${string}:${string}`),
                    prompt: prompt,
                    tools: {
                        ...mcpTools,
                        completeTask: completeTaskTool,
                    },
                    stopWhen: stepCountIs(20),
                    abortSignal: signal,
                });
            }

            if (signal.aborted) {
                return;
            }

            const recordedVerdict = taskVerdict as TaskVerdict | null;
            if (!recordedVerdict) {
                const outputPreview = finalOutputText.trim();
                const missingVerdictComment = outputPreview
                    ? `Task ended without an explicit completion verdict from the ${currentTask.runtime}. Marking as failed so downstream tasks do not run.\n\nLast output:\n${outputPreview}`
                    : `Task ended without an explicit completion verdict or output from the ${currentTask.runtime}. Marking as failed so downstream tasks do not run.`;

                getCoreLogger().warn('Task ended without explicit completion verdict:', {
                    taskId: currentTask.id,
                    executionId: executionId,
                    runtime: currentTask.runtime,
                });

                await this.taskCommentService.createComment({
                    taskId: currentTask.id,
                    authorType: 'system',
                    authorLabel: 'Cosmo System',
                    content: missingVerdictComment,
                    metadata: {
                        status: 'failed',
                        reason: 'missing_verdict',
                        runtime: currentTask.runtime,
                    },
                });

                await this.taskService.updateStatus(currentTask.id, 'failed');

                // Release lock before emitting settlement notification so retries are unblocked.
                this.releaseLock(canonicalPath, currentTask.id, executionId);
                lockReleased = true;

                await this.notices?.publish({ taskId: currentTask.id }, executionId, 'taskError');
                return;
            }

            const verdictStatus: 'done' | 'failed' = recordedVerdict.status;
            const verdictSummary: string = recordedVerdict.summary;

            await this.taskCommentService.createComment({
                taskId: currentTask.id,
                authorType: 'agent',
                authorLabel: currentTask.modelId ?? currentTask.agentId ?? 'AI Worker',
                content: verdictSummary,
                metadata: {
                    status: verdictStatus,
                    runtime: currentTask.runtime,
                },
            });

            await this.taskService.updateStatus(currentTask.id, verdictStatus);

            // Workspace lock release MUST happen before downstream handoff
            this.releaseLock(canonicalPath, currentTask.id, executionId);
            lockReleased = true;

            // Sequential chain handoff if task succeeded - refresh task record to capture any links added mid-flight
            if (verdictStatus === 'done') {
                const latestTask = await this.taskService.getById(currentTask.id);
                if (latestTask?.nextTaskId) {
                    const nextTask = await this.taskService.getById(latestTask.nextTaskId);
                    if (nextTask && nextTask.status === 'not_started') {
                        getCoreLogger().info(`Advancing pipeline: triggering downstream task ${nextTask.id}`);
                        try {
                            await this.execute(nextTask.id);
                            return;
                        } catch (downstreamError) {
                            getCoreLogger().error(
                                `Failed to trigger downstream task ${nextTask.id} from task ${currentTask.id}:`,
                                downstreamError,
                            );
                            const downstreamMessage =
                                downstreamError instanceof Error ? downstreamError.message : String(downstreamError);
                            await this.taskCommentService.createComment({
                                taskId: currentTask.id,
                                authorType: 'system',
                                authorLabel: 'Cosmo System',
                                content: `Pipeline handoff to downstream task "${nextTask.title}" failed: ${downstreamMessage}`,
                                metadata: {
                                    downstreamTaskId: nextTask.id,
                                    error: downstreamMessage,
                                },
                            });
                        }
                    }
                    await this.notices?.publish({ taskId: currentTask.id }, executionId, 'handoff');
                    return;
                }
            }
            await this.notices?.publish(
                { taskId: currentTask.id },
                executionId,
                verdictStatus === 'done' ? 'taskDone' : 'taskError',
            );
        } catch (error) {
            if (signal.aborted) {
                getCoreLogger().info(`Task ${currentTask.id} execution aborted.`);
                return;
            }

            getCoreLogger().error(`Error during task ${currentTask.id} execution:`, error);
            const errorMessage = error instanceof Error ? error.message : String(error);

            try {
                await this.taskCommentService.createComment({
                    taskId: currentTask.id,
                    authorType: 'system',
                    authorLabel: 'Cosmo System',
                    content: `Task failed with error: ${errorMessage}`,
                    metadata: { error: errorMessage },
                });
                await this.taskService.updateStatus(currentTask.id, 'failed');
                await this.notices?.publish({ taskId: currentTask.id }, executionId, 'taskError');
            } catch (persistErr) {
                getCoreLogger().error(`Failed to record failure status for task ${currentTask.id}:`, persistErr);
            }
        } finally {
            if (!lockReleased) {
                this.releaseLock(canonicalPath, currentTask.id, executionId);
            }
        }
    }
}
