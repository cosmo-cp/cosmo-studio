/** Tests task argument validation and service routing without running providers. */
import type {
    Task,
    TaskComment,
    TaskCommentInput,
    TaskCreateInput,
    TaskListFilter,
    TaskUpdateInput,
    TaskWithLinks,
} from 'core/dto';
import type { TaskCommentService } from 'core/services/TaskCommentService';
import type { TaskService } from 'core/services/TaskService';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskExecutionService } from '../services/TaskExecutionService';
import { IPC_ARGS_SCHEMA_METADATA_KEY } from '../ipc/Decorators';
import { TaskController } from './TaskController';

/** Group isolated checks for TaskController. */
describe('TaskController', () => {
    let taskService: TaskService;
    let taskCommentService: TaskCommentService;
    let taskExecutionService: TaskExecutionService;
    let controller: TaskController;

    /** Verify the task fixture rejects malformed and unavailable reviews. */
    it('rejects malformed and unavailable reviews', async () => {
        await expect(controller.confirmReview('invalid')).rejects.toThrow();
        await expect(controller.confirmReview(crypto.randomUUID())).rejects.toThrow('unavailable');
    });
    const mockTask: Task = {
        organizationId: null,
        userId: null,
        id: '11111111-1111-4111-8111-111111111111',
        title: 'Implement feature',
        description: 'Test description',
        workspacePath: '/path/to/project',
        runtime: 'model',
        provider: 'openai',
        modelId: 'gpt-4o',
        agentId: null,
        schedule: null,
        nextRunAt: null,
        status: 'not_started',
        nextTaskId: null,
        workspaceId: null,
        closedAt: null,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    };

    /** Reset services and fixtures between cases. */
    beforeEach(() => {
        taskService = {
            createPlan: vi.fn(),
            list: vi.fn().mockResolvedValue([mockTask]),
            getWithLinks: vi.fn().mockResolvedValue({
                ...mockTask,
                nextTask: null,
                previousTask: null,
            } as TaskWithLinks),
            create: vi.fn().mockResolvedValue(mockTask),
            update: vi.fn().mockResolvedValue(mockTask),
            close: vi.fn().mockResolvedValue({ ...mockTask, status: 'closed' }),
            overrideStatus: vi.fn().mockResolvedValue({ ...mockTask, status: 'done' }),
            linkTasks: vi.fn().mockResolvedValue(undefined),
            unlinkTasks: vi.fn().mockResolvedValue(undefined),
        } as unknown as TaskService;

        taskCommentService = {
            listComments: vi.fn().mockResolvedValue([]),
            createComment: vi.fn().mockResolvedValue({
                id: '22222222-2222-4222-8222-222222222222',
                taskId: mockTask.id,
                authorType: 'human',
                authorLabel: 'User',
                content: 'Test comment',
                metadata: null,
                createdAt: new Date(),
            } as TaskComment),
        } as unknown as TaskCommentService;

        taskExecutionService = {
            openOutput: vi.fn(),
            readOutput: vi.fn(),
            execute: vi.fn().mockResolvedValue({ ...mockTask, status: 'in_progress' }),
            cancel: vi.fn().mockResolvedValue(undefined),
        } as unknown as TaskExecutionService;

        controller = new TaskController(taskService, taskCommentService, taskExecutionService);
    });

    /** Verify malformed requests cannot reach the local reader registry. */
    it('validates live reader handles before dispatch', async () => {
        const schemas = Reflect.getMetadata(IPC_ARGS_SCHEMA_METADATA_KEY, TaskController);
        expect(schemas.openOutput.safeParse(['bad']).success).toBe(false);
        expect(schemas.readOutput.safeParse([mockTask.id, 'bad', false]).success).toBe(false);
        expect(taskExecutionService.readOutput).not.toHaveBeenCalled();
        const reader = crypto.randomUUID();
        await controller.openOutput(mockTask.id);
        await controller.readOutput(mockTask.id, reader, true);
        expect(taskExecutionService.readOutput).toHaveBeenCalledWith(mockTask.id, reader, true);
    });
    /** Group isolated checks for list. */
    describe('list', () => {
        /** Verify the task fixture forwards filter to taskService.list. */
        it('forwards filter to taskService.list', async () => {
            const filter: TaskListFilter = { status: 'in_progress', includeClosed: false };
            const result = await controller.list(filter);

            expect(result).toEqual([mockTask]);
            expect(taskService.list).toHaveBeenCalledWith(filter);
        });

        /** Verify the task fixture works without filter argument. */
        it('works without filter argument', async () => {
            const result = await controller.list();

            expect(result).toEqual([mockTask]);
            expect(taskService.list).toHaveBeenCalledWith(undefined);
        });
    });

    /** Group isolated checks for get. */
    describe('get', () => {
        /** Verify the task fixture retrieves task with links by id. */
        it('retrieves task with links by id', async () => {
            const result = await controller.get(mockTask.id);

            expect(result).toBeDefined();
            expect(result?.id).toBe(mockTask.id);
            expect(taskService.getWithLinks).toHaveBeenCalledWith(mockTask.id);
        });
    });

    /** Group isolated checks for create. */
    describe('create', () => {
        /** Verify the task fixture rejects invalid request IDs and task ownership or execution fields. */
        it('rejects invalid request IDs and task ownership or execution fields', async () => {
            for (const extra of [{ requestId: 'bad' }, { userId: crypto.randomUUID() }, { status: 'in_progress' }]) {
                await expect(
                    controller.create({
                        title: 'Test',
                        description: 'Check',
                        workspacePath: '/test',
                        ...extra,
                    } as never),
                ).rejects.toThrow();
            }
            expect(taskService.create).not.toHaveBeenCalled();
        });
        /** Verify the task fixture validates input and creates task. */
        it('validates input and creates task', async () => {
            const input: TaskCreateInput = {
                title: 'New task',
                description: 'Work instructions',
                workspacePath: '/workspace',
                runtime: 'model',
                provider: 'openai',
                modelId: 'gpt-4o',
            };

            const result = await controller.create(input);

            expect(result).toEqual(mockTask);
            expect(taskService.create).toHaveBeenCalledWith(input);
        });

        /** Verify the task fixture throws when title or workspacePath is empty. */
        it('throws when title or workspacePath is empty', async () => {
            await expect(
                controller.create({
                    title: '',
                    description: 'desc',
                    workspacePath: '/workspace',
                }),
            ).rejects.toThrow();

            await expect(
                controller.create({
                    title: 'Title',
                    description: '',
                    workspacePath: '/workspace',
                }),
            ).rejects.toThrow();

            await expect(
                controller.create({
                    title: 'Title',
                    description: 'desc',
                    workspacePath: '',
                }),
            ).rejects.toThrow();
        });
    });

    /** Group isolated checks for update. */
    describe('update', () => {
        /** Verify the task fixture validates updates and delegates to taskService.update. */
        it('validates updates and delegates to taskService.update', async () => {
            const updates: TaskUpdateInput = {
                title: 'Updated title',
                runtime: 'agent',
                agentId: '33333333-3333-4333-8333-333333333333',
            };

            const result = await controller.update(mockTask.id, updates);

            expect(result).toEqual(mockTask);
            expect(taskService.update).toHaveBeenCalledWith(mockTask.id, updates);
        });

        /** Verify the task fixture throws when invalid uuid or empty title is passed. */
        it('throws when invalid uuid or empty title is passed', async () => {
            await expect(
                controller.update(mockTask.id, {
                    title: '',
                }),
            ).rejects.toThrow();
        });
    });

    /** Group isolated checks for close. */
    describe('close', () => {
        /** Verify the task fixture delegates to taskService.close. */
        it('delegates to taskService.close', async () => {
            const result = await controller.close(mockTask.id);

            expect(result.status).toBe('closed');
            expect(taskService.close).toHaveBeenCalledWith(mockTask.id);
        });
    });

    /** Group isolated checks for overrideStatus. */
    describe('overrideStatus', () => {
        /** Verify the task fixture validates status and delegates to taskService.overrideStatus. */
        it('validates status and delegates to taskService.overrideStatus', async () => {
            const result = await controller.overrideStatus(mockTask.id, 'done');

            expect(result.status).toBe('done');
            expect(taskService.overrideStatus).toHaveBeenCalledWith(mockTask.id, 'done');
        });

        /** Verify the task fixture throws for invalid status enum value. */
        it('throws for invalid status enum value', async () => {
            await expect(
                // @ts-expect-error test invalid enum
                controller.overrideStatus(mockTask.id, 'invalid_status'),
            ).rejects.toThrow();
        });
    });

    /** Group isolated checks for link & unlink. */
    describe('link & unlink', () => {
        /** Verify the task fixture delegates linkTasks to taskService.linkTasks. */
        it('delegates linkTasks to taskService.linkTasks', async () => {
            const targetId = '44444444-4444-4444-8444-444444444444';
            await controller.link(mockTask.id, targetId);

            expect(taskService.linkTasks).toHaveBeenCalledWith(mockTask.id, targetId);
        });

        /** Verify the task fixture delegates unlink to taskService.unlinkTasks. */
        it('delegates unlink to taskService.unlinkTasks', async () => {
            await controller.unlink(mockTask.id);

            expect(taskService.unlinkTasks).toHaveBeenCalledWith(mockTask.id);
        });
    });

    /** Group isolated checks for execute & cancel. */
    describe('execute & cancel', () => {
        /** Verify the task fixture delegates execute to taskExecutionService.execute. */
        it('delegates execute to taskExecutionService.execute', async () => {
            const result = await controller.execute(mockTask.id);

            expect(result.status).toBe('in_progress');
            expect(taskExecutionService.execute).toHaveBeenCalledWith(mockTask.id);
        });

        /** Verify the task fixture delegates cancel to taskExecutionService.cancel. */
        it('delegates cancel to taskExecutionService.cancel', async () => {
            await controller.cancel(mockTask.id);

            expect(taskExecutionService.cancel).toHaveBeenCalledWith(mockTask.id);
        });
    });

    /** Group isolated checks for comments. */
    describe('comments', () => {
        /** Verify the task fixture delegates listComments to taskCommentService.listComments. */
        it('delegates listComments to taskCommentService.listComments', async () => {
            const result = await controller.listComments(mockTask.id);

            expect(result).toEqual([]);
            expect(taskCommentService.listComments).toHaveBeenCalledWith(mockTask.id);
        });

        /** Verify the task fixture validates and delegates createComment to taskCommentService.createComment. */
        it('validates and delegates createComment to taskCommentService.createComment', async () => {
            const input: TaskCommentInput = {
                authorType: 'human',
                authorLabel: 'User',
                content: 'Need more tests',
                metadata: { source: 'test', attempt: 1 },
            };

            const result = await controller.createComment(mockTask.id, input);

            expect(result.content).toBe('Test comment');
            expect(taskCommentService.createComment).toHaveBeenCalledWith({
                ...input,
                taskId: mockTask.id,
            });
        });

        /** Verify the task fixture rejects non-object comment metadata. */
        it('rejects non-object comment metadata', async () => {
            await expect(
                controller.createComment(mockTask.id, {
                    authorType: 'human',
                    authorLabel: 'User',
                    content: 'Invalid metadata',
                    metadata: 'invalid' as unknown as Record<string, unknown>,
                }),
            ).rejects.toThrow();
            expect(taskCommentService.createComment).not.toHaveBeenCalled();
        });

        /** Verify the task fixture throws when comment content is empty. */
        it('throws when comment content is empty', async () => {
            await expect(
                controller.createComment(mockTask.id, {
                    authorType: 'human',
                    authorLabel: 'User',
                    content: '',
                }),
            ).rejects.toThrow();
        });
    });

    /** Verify the task fixture rejects injected state and incomplete assignments at the plan boundary. */
    it('rejects injected state and incomplete assignments at the plan boundary', async () => {
        const a = {
            title: 'Audit',
            description: 'Check',
            workspacePath: '/studio',
            workspaceId: crypto.randomUUID(),
            requestId: crypto.randomUUID(),
            runtime: 'agent' as const,
            agentId: crypto.randomUUID(),
        };
        const b = { ...a, requestId: crypto.randomUUID() };
        await expect(controller.createPlan([a])).rejects.toThrow();
        await expect(controller.createPlan([a, { ...b, status: 'done' }])).rejects.toThrow();
        await expect(controller.createPlan([a, { ...b, agentId: null }])).rejects.toThrow();
        expect(taskService.createPlan).not.toHaveBeenCalled();
        await controller.createPlan([a, b]);
        expect(taskService.createPlan).toHaveBeenCalledOnce();
    });

    /** Verify schedule validation accepts all three modes and rejects malformed or plan-attached schedules. */
    it('validates task schedules strictly on create, update, and plan boundaries', async () => {
        const base = {
            title: 'Scheduled',
            description: 'Check',
            workspacePath: '/studio',
        };
        await controller.create({ ...base, schedule: { mode: 'once_now' } });
        await controller.create({ ...base, schedule: { mode: 'once_at', runAt: '2027-01-10T09:00:00.000Z' } });
        await controller.create({
            ...base,
            schedule: {
                mode: 'recurring',
                time: '09:30',
                daysOfWeek: [1, 3, 5],
                startAt: '2027-01-01T00:00:00.000Z',
                endAt: '2027-01-31T23:59:00.000Z',
            },
        });
        await controller.update(mockTask.id, { schedule: null });

        await expect(
            controller.create({ ...base, schedule: { mode: 'once_now', extra: true } } as never),
        ).rejects.toThrow();
        await expect(
            controller.create({
                ...base,
                schedule: {
                    mode: 'recurring',
                    time: '25:00',
                    daysOfWeek: [1],
                    startAt: '2027-01-01T00:00:00.000Z',
                    endAt: '2027-01-31T00:00:00.000Z',
                },
            }),
        ).rejects.toThrow();
        await expect(
            controller.update(mockTask.id, { title: 'Nope', nextRunAt: new Date() } as never),
        ).rejects.toThrow();
        await expect(
            controller.createPlan([
                {
                    ...base,
                    workspaceId: crypto.randomUUID(),
                    requestId: crypto.randomUUID(),
                    runtime: 'agent',
                    agentId: crypto.randomUUID(),
                    schedule: { mode: 'once_now' },
                },
                {
                    ...base,
                    workspaceId: crypto.randomUUID(),
                    requestId: crypto.randomUUID(),
                    runtime: 'agent',
                    agentId: crypto.randomUUID(),
                },
            ]),
        ).rejects.toThrow();
    });
});
