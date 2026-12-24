/** Exercises task orchestration with isolated provider and persistence doubles. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Task, TaskComment } from 'core/dto';
import { setCoreLogger } from 'core/platform/CoreLogger';
import type { McpClientManager } from 'core/services/McpClientManager';
import type { ModelProviderService } from 'core/services/ModelProviderService';
import type { TaskCommentService } from 'core/services/TaskCommentService';
import type { TaskService } from 'core/services/TaskService';
import type { WorkspaceService } from 'core/services/WorkspaceService';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AcpAgentRuntimeService } from '../AcpAgentRuntimeService';
import { TaskExecutionService } from '../TaskExecutionService';
import { WorkspaceExecutionLockService } from '../WorkspaceExecutionLockService';

/** Share provider spies with the module mock. */
const ai = vi.hoisted(() => {
    return {
        streamText: vi.fn(),
        /** Expose the requested step limit for assertions. */
        stepCountIs: vi.fn((count: number) => {
            return `steps:${count}`;
        }),
        /** Retain the tool implementation for direct invocation. */
        tool: vi.fn((config: unknown) => {
            return config;
        }),
    };
});

/** Substitute the runtime dependency for isolated tests. */
vi.mock('ai', () => {
    return {
        /** Simulate the SDK stream and last-step text independently. */
        streamText: (options: unknown) => {
            const result = ai.streamText(options);
            return {
                /** Yield response chunks before the final summary resolves. */
                fullStream: (async function* () {
                    yield* (await result).parts ?? [];
                })(),
                /** Expose final text only when requested by the worker. */
                get text() {
                    return result.then(
                        /** Extract the last step. */ (value: { text: string }) => {
                            return value.text;
                        },
                    );
                },
            };
        },
        stepCountIs: ai.stepCountIs,
        tool: ai.tool,
    };
});

const testLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
};

/** Group isolated checks for TaskExecutionService. */
describe('TaskExecutionService', () => {
    let service: TaskExecutionService;
    let mockTaskService: Record<keyof TaskService, ReturnType<typeof vi.fn>>;
    let mockTaskCommentService: Record<keyof TaskCommentService, ReturnType<typeof vi.fn>>;
    let mockModelProviderService: Record<keyof ModelProviderService, ReturnType<typeof vi.fn>>;
    let mockMcpClientManager: Record<keyof McpClientManager, ReturnType<typeof vi.fn>>;
    let mockAcpAgentRuntimeService: Record<keyof AcpAgentRuntimeService, ReturnType<typeof vi.fn>>;
    let workspaceLockService: WorkspaceExecutionLockService;
    let skills: { getAllSkills: ReturnType<typeof vi.fn> };
    let mockWorkspaceService: {
        get: ReturnType<typeof vi.fn>;
    };

    let tempWorkspaceDir: string;

    const publish = vi.fn();
    const sampleTask: Task = {
        organizationId: null,
        userId: null,
        id: '11111111-1111-1111-1111-111111111111',
        title: 'Build Module',
        description: 'Implement core functionality',
        status: 'not_started',
        workspacePath: '',
        workspaceId: null,
        runtime: 'model',
        provider: 'anthropic',
        modelId: 'claude-3-7-sonnet',
        agentId: null,
        schedule: null,
        nextRunAt: null,
        nextTaskId: null,
        closedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
    };

    /** Reset services and fixtures between cases. */
    beforeEach(() => {
        setCoreLogger(testLogger);
        tempWorkspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cosmo-task-test-'));

        mockTaskService = {
            list: vi.fn(),
            getById: vi.fn(),
            getWithLinks: vi.fn(),
            create: vi.fn(),
            update: vi.fn(),
            close: vi.fn(),
            overrideStatus: vi.fn(),
            linkTasks: vi.fn(),
            unlinkTasks: vi.fn(),
            updateStatus: vi.fn(),
            createPlan: vi.fn(),
            listByStatus: vi.fn(),
            listDueScheduled: vi.fn(),
            advanceSchedule: vi.fn(),
        };

        mockTaskCommentService = {
            listComments: vi.fn().mockResolvedValue([]),
            createComment: vi.fn(),
            getById: vi.fn(),
        };

        mockModelProviderService = {
            getModelProviderRegistry: vi.fn().mockResolvedValue({
                languageModel: vi.fn().mockReturnValue('mock-language-model'),
            }),
        } as unknown as Record<keyof ModelProviderService, ReturnType<typeof vi.fn>>;

        mockMcpClientManager = {
            getAllTools: vi.fn().mockResolvedValue({}),
        } as unknown as Record<keyof McpClientManager, ReturnType<typeof vi.fn>>;

        mockAcpAgentRuntimeService = {
            createProvider: vi.fn(),
        } as unknown as Record<keyof AcpAgentRuntimeService, ReturnType<typeof vi.fn>>;

        workspaceLockService = new WorkspaceExecutionLockService();
        mockWorkspaceService = {
            get: vi.fn().mockResolvedValue(undefined),
        };

        skills = { getAllSkills: vi.fn().mockResolvedValue([]) };
        service = new TaskExecutionService(
            mockTaskService as unknown as TaskService,
            mockTaskCommentService as unknown as TaskCommentService,
            mockModelProviderService as unknown as ModelProviderService,
            mockMcpClientManager as unknown as McpClientManager,
            mockAcpAgentRuntimeService as unknown as AcpAgentRuntimeService,
            workspaceLockService,
            mockWorkspaceService as unknown as WorkspaceService,
            skills as never,
            { publish: publish } as never,
        );
    });

    /** Restore resources after each case. */
    afterEach(() => {
        try {
            fs.rmSync(tempWorkspaceDir, { recursive: true, force: true });
        } catch {
            // Ignore cleanup errors
        }
        vi.clearAllMocks();
    });

    /** Group isolated checks for validateAndLockWorkspace and isWorkspaceActive. */
    describe('validateAndLockWorkspace and isWorkspaceActive', () => {
        /** Verify the task fixture throws if workspace path does not exist. */
        it('throws if workspace path does not exist', () => {
            const missing = path.join(tempWorkspaceDir, 'does-not-exist');
            /** Capture synchronous validation failures. */
            expect(() => {
                return service.validateAndLockWorkspace(missing, 'task-1');
            }).toThrow(`Workspace path does not exist: ${missing}`);
        });

        /** Verify the task fixture throws if workspace path targets protected system or credentials roots. */
        it('throws if workspace path targets protected system or credentials roots', () => {
            const forbiddenPaths = [
                path.resolve('/'),
                path.resolve('/etc'),
                path.resolve('/System'),
                path.resolve(os.homedir(), '.ssh'),
            ];

            for (const f of forbiddenPaths) {
                if (fs.existsSync(f)) {
                    /** Capture synchronous validation failures. */
                    expect(() => {
                        return service.validateAndLockWorkspace(f, 'task-1');
                    }).toThrow('Targeting sensitive system directory or credential root is not permitted');
                }
            }
        });

        /** Verify the task fixture locks workspace path and detects collision. */
        it('locks workspace path and detects collision', () => {
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(false);

            const lockedCanonical = service.validateAndLockWorkspace(tempWorkspaceDir, 'task-1');
            expect(lockedCanonical).toBe(fs.realpathSync(tempWorkspaceDir));
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(true);

            // Second attempt on the same workspace throws collision error
            /** Capture synchronous validation failures. */
            expect(() => {
                return service.validateAndLockWorkspace(tempWorkspaceDir, 'task-2');
            }).toThrow('Workspace is currently busy running Task task-1.');
        });

        /** Verify the task fixture tracks concurrent tasks until each execution releases its lease. */
        it('tracks concurrent tasks until each execution releases its lease', () => {
            const canonical = service.validateAndLockWorkspace(tempWorkspaceDir, 'task-1', 'run-1', undefined, true);
            service.validateAndLockWorkspace(tempWorkspaceDir, 'task-2', 'run-2', undefined, true);
            // @ts-expect-error exercising cleanup ownership
            service.releaseLock(canonical, 'task-1', 'run-1');
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(true);
            // @ts-expect-error exercising cleanup ownership
            service.releaseLock(canonical, 'task-2', 'run-2');
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(false);
        });

        /** Verify the task fixture preserves workspace lock when a stale execution attempts release with different executionId. */
        it('preserves workspace lock when a stale execution attempts release with different executionId', () => {
            const lockedCanonical = service.validateAndLockWorkspace(tempWorkspaceDir, 'task-1', 'token-1');
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(true);

            // Call releaseLock with a stale/different token
            // @ts-expect-error accessing private method for unit verification
            service.releaseLock(lockedCanonical, 'task-1', 'stale-token');

            // Lock must still be held by token-1
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(true);

            // Call releaseLock with matching token
            // @ts-expect-error accessing private method for unit verification
            service.releaseLock(lockedCanonical, 'task-1', 'token-1');
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(false);
        });

        /** Verify the task fixture returns false for isWorkspaceActive if path is non-existent or error thrown. */
        it('returns false for isWorkspaceActive if path is non-existent or error thrown', () => {
            expect(service.isWorkspaceActive('/non/existent/path/abc')).toBe(false);

            // Spy on realpathSync to throw error
            /** Exercise path resolution failure. */
            vi.spyOn(fs, 'realpathSync').mockImplementationOnce(() => {
                throw new Error('IO failure');
            });
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(false);
        });
    });

    /** Group isolated checks for reconcileInterruptedTasks. */
    describe('reconcileInterruptedTasks', () => {
        /** Verify the task fixture marks in_progress tasks as failed on recovery. */
        it('marks in_progress tasks as failed on recovery', async () => {
            const t1: Task = { ...sampleTask, id: 'task-crash-1', status: 'in_progress' };
            const t2: Task = { ...sampleTask, id: 'task-crash-2', status: 'in_progress' };
            mockTaskService.listByStatus.mockResolvedValue([t1, t2]);

            await service.reconcileInterruptedTasks();
            expect(publish).toHaveBeenCalledWith({ taskId: t1.id }, t1.updatedAt.toISOString(), 'interruptedError');

            expect(mockTaskService.updateStatus).toHaveBeenCalledWith('task-crash-1', 'failed');
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith('task-crash-2', 'failed');
            expect(mockTaskCommentService.createComment).toHaveBeenCalledTimes(2);
            expect(mockTaskCommentService.createComment).toHaveBeenCalledWith(
                expect.objectContaining({
                    taskId: 'task-crash-1',
                    authorType: 'system',
                    content: 'Task execution interrupted due to unexpected application shutdown or restart.',
                }),
            );
        });

        /** Verify the task fixture is a no-op if no tasks are in_progress. */
        it('is a no-op if no tasks are in_progress', async () => {
            mockTaskService.listByStatus.mockResolvedValue([]);
            await service.reconcileInterruptedTasks();
            expect(mockTaskService.updateStatus).not.toHaveBeenCalled();
            expect(mockTaskCommentService.createComment).not.toHaveBeenCalled();
        });
    });

    /** Group isolated checks for execute. */
    describe('execute', () => {
        /** Verify the task fixture throws if task does not exist. */
        it('throws if task does not exist', async () => {
            mockTaskService.getById.mockResolvedValue(undefined);
            await expect(service.execute('missing')).rejects.toThrow('Task missing does not exist.');
        });

        /** Verify the task fixture starts non-blocking execution and completes with model runtime. */
        it('starts non-blocking execution and completes with model runtime', async () => {
            const taskRecord: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue(taskRecord);
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return {
                    ...taskRecord,
                    status: status,
                };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskRecord,
                nextTask: null,
                previousTask: null,
            });

            /** Simulate provider behavior during this execution. */
            ai.streamText.mockImplementation(async (opts) => {
                // Call completeTask tool
                if (opts.tools?.completeTask?.execute) {
                    await opts.tools.completeTask.execute({
                        status: 'done',
                        summary: 'Created necessary files successfully.',
                    });
                }
                return { text: 'Assistant output text' };
            });

            // execute returns immediately with status in_progress
            const returned = await service.execute(taskRecord.id);
            expect(returned.status).toBe('in_progress');
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(true);

            // Wait a tick for the background promise to finish
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(mockTaskCommentService.createComment).toHaveBeenCalledWith(
                expect.objectContaining({
                    taskId: taskRecord.id,
                    authorType: 'agent',
                    content: 'Created necessary files successfully.',
                }),
            );
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith(taskRecord.id, 'done');
            // Workspace lock should be released
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(false);
        });

        /** Verify the task fixture resolves target directory from workspaceService when workspaceId is present. */
        it('resolves target directory from workspaceService when workspaceId is present', async () => {
            const wsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cosmo-ws-id-test-'));
            try {
                mockWorkspaceService.get.mockResolvedValue({
                    id: 'ws-test-id',
                    canonicalPath: fs.realpathSync(wsDir),
                });

                const taskWithWs: Task = {
                    organizationId: null,
                    userId: null,
                    ...sampleTask,
                    id: 'task-with-ws',
                    workspaceId: 'ws-test-id',
                    workspacePath: '/fallback/path',
                };
                mockTaskService.getById.mockResolvedValue(taskWithWs);
                mockTaskService.updateStatus.mockResolvedValue({ ...taskWithWs, status: 'in_progress' });
                mockTaskService.getWithLinks.mockResolvedValue({ ...taskWithWs, nextTask: null, previousTask: null });
                ai.streamText.mockResolvedValue({ text: 'Done' });

                await service.execute(taskWithWs.id);
                expect(mockWorkspaceService.get).toHaveBeenCalledWith('ws-test-id');
            } finally {
                fs.rmSync(wsDir, { recursive: true, force: true });
            }
        });

        /** Verify the task fails without advancing downstream when model finishes without calling completeTask tool. */
        it('marks task failed and blocks handoff when model finishes without calling completeTask tool', async () => {
            const taskRecord: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                workspacePath: tempWorkspaceDir,
                nextTaskId: 'downstream-blocked',
            };
            mockTaskService.getById.mockResolvedValue(taskRecord);
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return {
                    ...taskRecord,
                    status: status,
                };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskRecord,
                nextTask: null,
                previousTask: null,
            });

            ai.streamText.mockResolvedValue({
                parts: [
                    { type: 'reasoning-delta', text: 'hidden' },
                    { type: 'text-delta', text: 'visible' },
                ],
                text: 'Please approve the three design restrictions before I continue.',
            });

            expect(service.openOutput(taskRecord.id)).toBeNull();
            await service.execute(taskRecord.id);
            const reader = service.openOutput(taskRecord.id) as string;
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(service.readOutput(taskRecord.id, reader, false)).toBe('visible');
            expect(service.readOutput(taskRecord.id, reader, false)).toBeNull();
            expect(mockTaskCommentService.createComment).toHaveBeenCalledWith(
                expect.objectContaining({
                    taskId: taskRecord.id,
                    authorType: 'system',
                    authorLabel: 'Cosmo System',
                    content: expect.stringContaining('Please approve the three design restrictions before I continue.'),
                    metadata: expect.objectContaining({
                        status: 'failed',
                        reason: 'missing_verdict',
                        runtime: 'model',
                    }),
                }),
            );
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith(taskRecord.id, 'failed');
            expect(mockTaskService.updateStatus).not.toHaveBeenCalledWith(taskRecord.id, 'done');
            expect(mockTaskService.updateStatus).not.toHaveBeenCalledWith('downstream-blocked', 'in_progress');
            expect(publish).toHaveBeenCalledWith({ taskId: taskRecord.id }, expect.any(String), 'taskError');
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(false);
        });

        /** Verify empty output with no verdict records a clear failure without success text. */
        it('marks task failed with clear message when model returns empty output without a verdict', async () => {
            const taskRecord: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue(taskRecord);
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return { ...taskRecord, status: status };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskRecord,
                nextTask: null,
                previousTask: null,
            });
            ai.streamText.mockResolvedValue({ text: '   ' });

            await service.execute(taskRecord.id);
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(mockTaskCommentService.createComment).toHaveBeenCalledWith(
                expect.objectContaining({
                    taskId: taskRecord.id,
                    authorType: 'system',
                    content: expect.stringContaining('without an explicit completion verdict or output'),
                    metadata: expect.objectContaining({
                        status: 'failed',
                        reason: 'missing_verdict',
                    }),
                }),
            );
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith(taskRecord.id, 'failed');
            expect(publish).toHaveBeenCalledWith({ taskId: taskRecord.id }, expect.any(String), 'taskError');
        });

        /** Verify explicit failed verdict stops downstream handoff and records agent summary. */
        it('records explicit failed verdict and does not advance downstream task', async () => {
            const taskRecord: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                workspacePath: tempWorkspaceDir,
                nextTaskId: 'downstream-never',
            };
            mockTaskService.getById.mockResolvedValue(taskRecord);
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return { ...taskRecord, status: status };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskRecord,
                nextTask: null,
                previousTask: null,
            });
            ai.streamText.mockImplementation(async (opts) => {
                await opts.tools?.completeTask?.execute({
                    status: 'failed',
                    summary: 'Blocked waiting for user approval.',
                });
                return { text: 'Waiting for approval' };
            });

            await service.execute(taskRecord.id);
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(mockTaskCommentService.createComment).toHaveBeenCalledWith(
                expect.objectContaining({
                    taskId: taskRecord.id,
                    authorType: 'agent',
                    content: 'Blocked waiting for user approval.',
                    metadata: expect.objectContaining({ status: 'failed' }),
                }),
            );
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith(taskRecord.id, 'failed');
            expect(mockTaskService.updateStatus).not.toHaveBeenCalledWith('downstream-never', 'in_progress');
            expect(publish).toHaveBeenCalledWith({ taskId: taskRecord.id }, expect.any(String), 'taskError');
        });

        /** Verify invalid verdict payloads are rejected without recording completion. */
        it('rejects invalid completeTask payloads and marks task failed', async () => {
            const taskRecord: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue(taskRecord);
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return { ...taskRecord, status: status };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskRecord,
                nextTask: null,
                previousTask: null,
            });
            ai.streamText.mockImplementation(async (opts) => {
                await expect(
                    opts.tools?.completeTask?.execute({
                        status: 'done',
                        summary: '   ',
                    }),
                ).rejects.toThrow();
                return { text: 'Did not submit a valid verdict.' };
            });

            await service.execute(taskRecord.id);
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(mockTaskService.updateStatus).toHaveBeenCalledWith(taskRecord.id, 'failed');
        });

        /** Verify the task fixture executes ACP agent runtime, wires completion handler, and releases provider. */
        it('executes ACP agent runtime and releases provider', async () => {
            const cleanupFn = vi.fn();
            const providerMock = {
                languageModel: vi.fn().mockReturnValue('mock-acp-model'),
                tools: {},
                cleanup: cleanupFn,
            };
            mockAcpAgentRuntimeService.createProvider.mockResolvedValue(providerMock);

            const agentTask: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'agent-task-1',
                runtime: 'agent',
                agentId: '99999999-9999-9999-9999-999999999999',
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue(agentTask);
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return {
                    ...agentTask,
                    status: status,
                };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...agentTask,
                nextTask: null,
                previousTask: null,
            });

            skills.getAllSkills.mockResolvedValue([
                { name: 'alpha', description: 'A', path: '/skills/alpha', content: 'Skill body' },
            ]);
            ai.streamText.mockImplementation(async () => {
                const completionHandler = mockAcpAgentRuntimeService.createProvider.mock.calls[0][6] as (
                    input: unknown,
                ) => Promise<string>;
                await completionHandler({ status: 'done', summary: 'ACP agent completed and verified.' });
                return { text: 'ACP agent output' };
            });

            await service.execute(agentTask.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(mockAcpAgentRuntimeService.createProvider).toHaveBeenCalledWith(
                agentTask.agentId,
                fs.realpathSync(agentTask.workspacePath),
                agentTask.id,
                undefined,
                undefined,
                undefined,
                expect.any(Function),
            );
            expect(ai.streamText).toHaveBeenCalledWith(
                expect.objectContaining({
                    prompt: expect.stringContaining('Skill body'),
                    tools: {},
                }),
            );
            expect(ai.streamText.mock.calls[0][0].prompt).toContain('Call `completeTask` before finishing');
            expect(cleanupFn).toHaveBeenCalled();
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith(agentTask.id, 'done');
        });

        /** Verify ACP agent finishing without reporting a verdict is marked failed and does not advance downstream. */
        it('marks ACP agent task failed when it finishes without reporting a verdict', async () => {
            const cleanupFn = vi.fn();
            mockAcpAgentRuntimeService.createProvider.mockResolvedValue({
                languageModel: vi.fn().mockReturnValue('mock-acp-model'),
                tools: {},
                cleanup: cleanupFn,
            });

            const agentTask: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'agent-no-verdict',
                runtime: 'agent',
                agentId: '99999999-9999-9999-9999-999999999999',
                workspacePath: tempWorkspaceDir,
                nextTaskId: 'downstream-agent-blocked',
            };
            mockTaskService.getById.mockResolvedValue(agentTask);
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return { ...agentTask, status: status };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...agentTask,
                nextTask: null,
                previousTask: null,
            });
            ai.streamText.mockResolvedValue({ text: 'Waiting on your approval.' });

            await service.execute(agentTask.id);
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(cleanupFn).toHaveBeenCalled();
            expect(mockTaskCommentService.createComment).toHaveBeenCalledWith(
                expect.objectContaining({
                    taskId: agentTask.id,
                    authorType: 'system',
                    metadata: expect.objectContaining({
                        status: 'failed',
                        reason: 'missing_verdict',
                        runtime: 'agent',
                    }),
                }),
            );
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith(agentTask.id, 'failed');
            expect(mockTaskService.updateStatus).not.toHaveBeenCalledWith('downstream-agent-blocked', 'in_progress');
            expect(publish).toHaveBeenCalledWith({ taskId: agentTask.id }, expect.any(String), 'taskError');
        });

        /** Verify late ACP completion callback after abort is ignored cleanly. */
        it('ignores ACP task completion calls after cancellation', async () => {
            const cleanupFn = vi.fn();
            mockAcpAgentRuntimeService.createProvider.mockResolvedValue({
                languageModel: vi.fn().mockReturnValue('mock-acp-model'),
                tools: {},
                cleanup: cleanupFn,
            });

            const agentTask: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'agent-cancelled',
                runtime: 'agent',
                agentId: '99999999-9999-9999-9999-999999999999',
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue(agentTask);
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return { ...agentTask, status: status };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...agentTask,
                nextTask: null,
                previousTask: null,
            });

            let response = '';
            ai.streamText.mockImplementation(async () => {
                await service.cancel(agentTask.id);
                const completionHandler = mockAcpAgentRuntimeService.createProvider.mock.calls[0][6] as (
                    input: unknown,
                ) => Promise<string>;
                response = await completionHandler({ status: 'done', summary: 'Too late.' });
                return { text: 'Cancelled.' };
            });

            await service.execute(agentTask.id);
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(response).toBe('Task execution has already been cancelled.');
            expect(mockTaskService.updateStatus).not.toHaveBeenCalledWith(agentTask.id, 'done');
        });

        /** Verify the task fixture throws if ACP agent task has no agentId. */
        it('throws if ACP agent task has no agentId', async () => {
            const agentTaskNoId: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'agent-no-id',
                runtime: 'agent',
                agentId: null,
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue(agentTaskNoId);
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return {
                    ...agentTaskNoId,
                    status: status,
                };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...agentTaskNoId,
                nextTask: null,
                previousTask: null,
            });

            await service.execute(agentTaskNoId.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(mockTaskCommentService.createComment).toHaveBeenCalledWith(
                expect.objectContaining({
                    taskId: agentTaskNoId.id,
                    authorType: 'system',
                    content: expect.stringContaining('ACP Agent ID is required for agent runtime'),
                }),
            );
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith(agentTaskNoId.id, 'failed');
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(false);
        });

        /** Verify the task fixture handles execution failure and records system comment. */
        it('handles execution failure and records system comment', async () => {
            const taskRecord: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue(taskRecord);
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return {
                    ...taskRecord,
                    status: status,
                };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskRecord,
                nextTask: null,
                previousTask: null,
            });

            ai.streamText.mockRejectedValue(new Error('API quota exceeded'));

            await service.execute(taskRecord.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(mockTaskCommentService.createComment).toHaveBeenCalledWith(
                expect.objectContaining({
                    taskId: taskRecord.id,
                    authorType: 'system',
                    content: 'Task failed with error: API quota exceeded',
                }),
            );
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith(taskRecord.id, 'failed');
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(false);
        });

        /** Verify the task fixture assembles upstream task context within XML tags and truncates if large. */
        it('assembles upstream task context within XML tags and truncates if large', async () => {
            const upstreamTask: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'upstream-task-id',
                title: 'Task A (Upstream)',
                description: 'Generated files in repository',
            };

            const downstreamTask: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'downstream-task-id',
                title: 'Task B (Downstream)',
                description: 'Run verification tests',
                workspacePath: tempWorkspaceDir,
            };

            mockTaskService.getById.mockResolvedValue(downstreamTask);
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return {
                    ...downstreamTask,
                    status: status,
                };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...downstreamTask,
                nextTask: null,
                previousTask: upstreamTask,
            });

            // Huge summary comment to test truncation (> 8000 chars)
            const hugeSummary = 'X'.repeat(9000);
            mockTaskCommentService.listComments.mockResolvedValue([
                {
                    id: 'comment-1',
                    taskId: upstreamTask.id,
                    authorType: 'agent',
                    authorLabel: 'Agent',
                    content: hugeSummary,
                    createdAt: new Date(),
                } as TaskComment,
            ]);

            ai.streamText.mockResolvedValue({ text: 'All tests passed' });

            await service.execute(downstreamTask.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(ai.streamText).toHaveBeenCalledWith(
                expect.objectContaining({
                    prompt: expect.stringContaining('<upstream_task_context>'),
                }),
            );
            const promptArg = ai.streamText.mock.calls[0][0].prompt as string;
            expect(promptArg).toContain('### Upstream Task: Task A (Upstream)');
            expect(promptArg).toContain('... [truncated]');
            expect(promptArg).toContain('</upstream_task_context>');
        });

        /** Verify the task fixture advances sequential chain handoff on done without workspace collision. */
        it('advances sequential chain handoff on done without workspace collision', async () => {
            const taskA: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'task-chain-A',
                workspacePath: tempWorkspaceDir,
                nextTaskId: 'task-chain-B',
            };
            const taskB: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'task-chain-B',
                workspacePath: tempWorkspaceDir,
                nextTaskId: null,
                status: 'not_started',
            };

            /** Resolve the requested fixture by task ID. */
            mockTaskService.getById.mockImplementation(async (id: string) => {
                if (id === 'task-chain-A') return taskA;
                if (id === 'task-chain-B') return taskB;
                return undefined;
            });
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                if (id === 'task-chain-A') return { ...taskA, status: status };
                if (id === 'task-chain-B') return { ...taskB, status: status };
                return sampleTask;
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskA,
                nextTask: taskB,
                previousTask: null,
            });

            ai.streamText.mockImplementation(async (opts) => {
                await opts.tools?.completeTask?.execute({
                    status: 'done',
                    summary: 'Success',
                });
                return { text: 'Success' };
            });

            await service.execute(taskA.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 100);
            });

            // Verify task A completed
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith('task-chain-A', 'done');
            // Verify task B was triggered
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith('task-chain-B', 'in_progress');
        });

        /** Verify the task fixture advances sequential chain when follow-up task is linked mid-flight while task is in_progress. */
        it('advances sequential chain when follow-up task is linked mid-flight while task is in_progress', async () => {
            const taskA: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'task-midflight-A',
                workspacePath: tempWorkspaceDir,
                nextTaskId: null, // Initially not linked
            };
            const taskB: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'task-midflight-B',
                workspacePath: tempWorkspaceDir,
                nextTaskId: null,
                status: 'not_started',
            };

            let queryCount = 0;
            /** Resolve the requested fixture by task ID. */
            mockTaskService.getById.mockImplementation(async (id: string) => {
                if (id === 'task-midflight-A') {
                    queryCount++;
                    // First call is on execute(); subsequent call at completion reflects mid-flight link
                    if (queryCount > 1) {
                        return { ...taskA, nextTaskId: 'task-midflight-B' };
                    }
                    return taskA;
                }
                if (id === 'task-midflight-B') return taskB;
                return undefined;
            });
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                if (id === 'task-midflight-A') return { ...taskA, status: status };
                if (id === 'task-midflight-B') return { ...taskB, status: status };
                return sampleTask;
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskA,
                nextTask: null,
                previousTask: null,
            });

            ai.streamText.mockImplementation(async (opts) => {
                await opts.tools?.completeTask?.execute({
                    status: 'done',
                    summary: 'Success',
                });
                return { text: 'Success' };
            });

            await service.execute(taskA.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 100);
            });

            expect(mockTaskService.updateStatus).toHaveBeenCalledWith('task-midflight-A', 'done');
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith('task-midflight-B', 'in_progress');
        });

        /** Verify the task fixture isolates downstream handoff failure so upstream task remains done. */
        it('isolates downstream handoff failure so upstream task remains done', async () => {
            const taskA: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'task-handoff-A',
                workspacePath: tempWorkspaceDir,
                nextTaskId: 'task-handoff-B',
            };
            const taskB: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                id: 'task-handoff-B',
                title: 'Task Handoff B',
                workspacePath: '/invalid/nonexistent/workspace/dir',
                nextTaskId: null,
                status: 'not_started',
            };

            /** Resolve the requested fixture by task ID. */
            mockTaskService.getById.mockImplementation(async (id: string) => {
                if (id === 'task-handoff-A') return taskA;
                if (id === 'task-handoff-B') return taskB;
                return undefined;
            });
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                if (id === 'task-handoff-A') return { ...taskA, status: status };
                if (id === 'task-handoff-B') return { ...taskB, status: status };
                return sampleTask;
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskA,
                nextTask: taskB,
                previousTask: null,
            });

            ai.streamText.mockImplementation(async (opts) => {
                await opts.tools?.completeTask?.execute({
                    status: 'done',
                    summary: 'Task A succeeded completely.',
                });
                return { text: 'Task A succeeded completely.' };
            });

            await service.execute(taskA.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 100);
            });

            // Upstream task A should be marked done, NOT failed
            expect(mockTaskService.updateStatus).toHaveBeenCalledWith('task-handoff-A', 'done');
            expect(mockTaskService.updateStatus).not.toHaveBeenCalledWith('task-handoff-A', 'failed');

            // System comment should be created on Task A detailing the handoff failure
            expect(mockTaskCommentService.createComment).toHaveBeenCalledWith(
                expect.objectContaining({
                    taskId: 'task-handoff-A',
                    authorType: 'system',
                    content: expect.stringContaining('Pipeline handoff to downstream task "Task Handoff B" failed:'),
                }),
            );
        });
    });

    /** Group isolated checks for cancel. */
    describe('cancel', () => {
        /** Verify the task fixture aborts running task and transitions to cancelled. */
        it('aborts running task and transitions to cancelled', async () => {
            const taskRecord: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue({ ...taskRecord, status: 'in_progress' });
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return {
                    ...taskRecord,
                    status: status,
                };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskRecord,
                nextTask: null,
                previousTask: null,
            });

            // Long-running execution
            /** Simulate provider behavior during this execution. */
            ai.streamText.mockImplementation(async ({ abortSignal }: { abortSignal?: AbortSignal }) => {
                /** Keep generation pending until cancellation. */
                return new Promise((resolve, reject) => {
                    /** Reject the provider call when the run is cancelled. */
                    abortSignal?.addEventListener('abort', () => {
                        reject(new Error('Execution was aborted'));
                    });
                });
            });

            await service.execute(taskRecord.id);
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(true);

            await service.cancel(taskRecord.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(mockTaskService.overrideStatus).toHaveBeenCalledWith(taskRecord.id, 'cancelled');
            expect(mockTaskCommentService.createComment).toHaveBeenCalledWith(
                expect.objectContaining({
                    taskId: taskRecord.id,
                    authorType: 'system',
                    content: 'Task execution cancelled by user.',
                }),
            );
            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(false);
        });

        /** Verify the task fixture silently returns if aborted right after streamText finishes. */
        it('silently returns if aborted right after streamText finishes', async () => {
            const taskRecord: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue(taskRecord);
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return {
                    ...taskRecord,
                    status: status,
                };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskRecord,
                nextTask: null,
                previousTask: null,
            });

            /** Simulate provider behavior during this execution. */
            ai.streamText.mockImplementation(async () => {
                await service.cancel(taskRecord.id);
                return { text: 'Done' };
            });

            await service.execute(taskRecord.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            // Since it was aborted, status shouldn't be set to done
            expect(mockTaskService.updateStatus).not.toHaveBeenCalledWith(taskRecord.id, 'done');
        });

        /** Verify the task fixture logs and continues if recording failure throws an error. */
        it('logs and continues if recording failure throws an error', async () => {
            const taskRecord: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue(taskRecord);
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return {
                    ...taskRecord,
                    status: status,
                };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskRecord,
                nextTask: null,
                previousTask: null,
            });

            ai.streamText.mockRejectedValue('String error');
            mockTaskCommentService.createComment.mockRejectedValue(new Error('DB connection dead'));

            await service.execute(taskRecord.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(service.isWorkspaceActive(tempWorkspaceDir)).toBe(false);
        });

        /** Verify the task fixture catches error and silently returns if signal was aborted. */
        it('catches error and silently returns if signal was aborted', async () => {
            const taskRecord: Task = {
                organizationId: null,
                userId: null,
                ...sampleTask,
                status: 'in_progress',
                workspacePath: tempWorkspaceDir,
            };
            mockTaskService.getById.mockResolvedValue(taskRecord);
            /** Return the fixture with the requested status. */
            mockTaskService.updateStatus.mockImplementation(async (id, status) => {
                return {
                    ...taskRecord,
                    status: status,
                };
            });
            mockTaskService.getWithLinks.mockResolvedValue({
                ...taskRecord,
                nextTask: null,
                previousTask: null,
            });

            /** Simulate provider behavior during this execution. */
            ai.streamText.mockImplementation(async () => {
                await service.cancel(taskRecord.id);
                throw new Error('Aborted error from provider');
            });

            await service.execute(taskRecord.id);
            /** Allow the background worker to settle before assertions. */
            await new Promise((resolve) => {
                return setTimeout(resolve, 50);
            });

            expect(mockTaskService.overrideStatus).toHaveBeenCalledWith(taskRecord.id, 'cancelled');
        });
    });
});
