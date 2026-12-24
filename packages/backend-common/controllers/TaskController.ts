/** Validates local task RPC requests and delegates execution and storage to services. */
import type {
    Task,
    TaskComment,
    TaskCommentInput,
    TaskCreateInput,
    TaskListFilter,
    TaskUpdateInput,
    TaskWithLinks,
} from 'core/dto';
import { TaskCommentService } from 'core/services/TaskCommentService';
import { TaskService } from 'core/services/TaskService';
import { CORETYPES } from 'core/types/types';
import { inject, injectable } from 'inversify';
import { z } from 'zod';
import { IpcController, IpcHandler } from '../ipc/Decorators';
import { confirmTaskReview } from '../services/TaskManagement';
import { TaskExecutionService } from '../services/TaskExecutionService';
import { TYPES } from '../types';
import { Controller } from './Controller';

const taskStatusEnumSchema = z.enum(['not_started', 'in_progress', 'done', 'failed', 'cancelled', 'closed']);

const taskListFilterSchema = z.object({
    status: taskStatusEnumSchema.optional(),
    includeClosed: z.boolean().optional(),
});

const isoTimestampSchema = z.string().refine(
    /** Ensure schedule timestamps parse cleanly across runtimes. */ (value) => {
        return !Number.isNaN(new Date(value).getTime());
    },
    { message: 'Timestamp must be a valid ISO date and time' },
);

const taskScheduleSchema = z.discriminatedUnion('mode', [
    z.strictObject({
        mode: z.literal('once_now'),
    }),
    z.strictObject({
        mode: z.literal('once_at'),
        runAt: isoTimestampSchema,
    }),
    z
        .strictObject({
            mode: z.literal('recurring'),
            time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must use 24-hour HH:mm format'),
            daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
            startAt: isoTimestampSchema,
            endAt: isoTimestampSchema,
        })
        .refine(
            /** Require a positive recurrence window. */ (data) => {
                return new Date(data.endAt).getTime() > new Date(data.startAt).getTime();
            },
            {
                message: 'End date and time must be after start date and time',
                path: ['endAt'],
            },
        ),
]);

const taskCreateSchema = z
    .strictObject({
        requestId: z.uuid().optional(),
        title: z.string().trim().min(1),
        description: z.string().trim().min(1),
        workspacePath: z.string().optional(),
        workspaceId: z.string().uuid().optional().nullable(),
        runtime: z.enum(['model', 'agent']).optional(),
        provider: z.string().optional().nullable(),
        modelId: z.string().optional().nullable(),
        agentId: z.string().uuid().optional().nullable(),
        schedule: taskScheduleSchema.optional().nullable(),
    })
    .refine(
        /** Require a resolvable workspace on standalone tasks. */
        (data) => {
            return Boolean(data.workspaceId) || Boolean(data.workspacePath && data.workspacePath.trim().length > 0);
        },
        {
            message: 'Either workspaceId or non-empty workspacePath must be provided',
            path: ['workspacePath'],
        },
    );

const planSchema = z
    .array(
        taskCreateSchema.refine(
            /** Require complete runtime choices and keep plan creation unscheduled. */ (item) => {
                if (item.schedule) return false;
                if (!item.requestId || !item.workspaceId || !item.workspacePath) return false;
                if (item.runtime === 'agent') return Boolean(item.agentId && !item.provider && !item.modelId);
                return Boolean(
                    item.runtime === 'model' && item.provider?.trim() && item.modelId?.trim() && !item.agentId,
                );
            },
        ),
    )
    .min(2)
    .max(10);

const taskUpdateSchema = z.strictObject({
    title: z.string().trim().min(1).optional(),
    description: z.string().optional(),
    workspacePath: z.string().optional(),
    workspaceId: z.string().uuid().optional().nullable(),
    runtime: z.enum(['model', 'agent']).optional(),
    provider: z.string().optional().nullable(),
    modelId: z.string().optional().nullable(),
    agentId: z.string().uuid().optional().nullable(),
    schedule: taskScheduleSchema.optional().nullable(),
});

const commentCreateSchema = z.object({
    authorType: z.enum(['human', 'agent', 'system']).default('human'),
    authorLabel: z.string().min(1).default('User'),
    content: z.string().min(1),
    metadata: z.record(z.string(), z.unknown()).optional(),
});

@injectable()
@IpcController('task')
export class TaskController implements Controller {
    /** Bind shared services for validated local requests. */
    constructor(
        @inject(CORETYPES.TaskService)
        private readonly taskService: TaskService,
        @inject(CORETYPES.TaskCommentService)
        private readonly taskCommentService: TaskCommentService,
        @inject(TYPES.TaskExecutionService)
        private readonly taskExecutionService: TaskExecutionService,
    ) {}

    /** Save a reviewed sequence without granting the tool execution access. @public */
    @IpcHandler('createPlan', z.tuple([planSchema]))
    public async createPlan(steps: TaskCreateInput[]): Promise<Task[]> {
        return this.taskService.createPlan(planSchema.parse(steps) as TaskCreateInput[]);
    }

    /** Resolve only a server-held proposal, never a client-provided patch. @public */
    @IpcHandler('confirmReview', z.tuple([z.uuid()]))
    public async confirmReview(requestId: string): Promise<Task> {
        return confirmTaskReview(requestId);
    }

    /** Provide filterable tasks list for the left panel in the tasks dashboard. @public */
    @IpcHandler('list', z.tuple([taskListFilterSchema.optional()]))
    public async list(filter?: TaskListFilter): Promise<Task[]> {
        return this.taskService.list(filter);
    }

    /** Retrieve detailed task attributes along with forward and reverse pipeline links. @public */
    @IpcHandler('get', z.tuple([z.string().uuid()]))
    public async get(id: string): Promise<TaskWithLinks | undefined> {
        return this.taskService.getWithLinks(id);
    }

    /** Persist a new task record with user-provided instructions and workspace directory. @public */
    @IpcHandler('create', z.tuple([taskCreateSchema]))
    public async create(input: TaskCreateInput): Promise<Task> {
        const parsed = taskCreateSchema.parse(input);
        return this.taskService.create(parsed as TaskCreateInput);
    }

    /** Modify task details, workspace location, or model assignments with in-progress protection. @public */
    @IpcHandler('update', z.tuple([z.string().uuid(), taskUpdateSchema]))
    public async update(id: string, updates: TaskUpdateInput): Promise<Task> {
        const parsed = taskUpdateSchema.parse(updates);
        return this.taskService.update(id, parsed as TaskUpdateInput);
    }

    /** Soft-close a task according to the permanent retention policy without hard deleting. @public */
    @IpcHandler('close', z.tuple([z.string().uuid()]))
    public async close(id: string): Promise<Task> {
        return this.taskService.close(id);
    }

    /** Allow user intervention to manually set or reset task status. @public */
    @IpcHandler('overrideStatus', z.tuple([z.string().uuid(), taskStatusEnumSchema]))
    public async overrideStatus(id: string, status: Task['status']): Promise<Task> {
        const parsedStatus = taskStatusEnumSchema.parse(status);
        return this.taskService.overrideStatus(id, parsedStatus);
    }

    /** Connect source task to target task sequentially with cycle prevention. @public */
    @IpcHandler('link', z.tuple([z.string().uuid(), z.string().uuid()]))
    public async link(sourceTaskId: string, targetTaskId: string): Promise<void> {
        return this.taskService.linkTasks(sourceTaskId, targetTaskId);
    }

    /** Sever the downstream link pointer from a task. @public */
    @IpcHandler('unlink', z.tuple([z.string().uuid()]))
    public async unlink(sourceTaskId: string): Promise<void> {
        return this.taskService.unlinkTasks(sourceTaskId);
    }

    /** Trigger non-blocking asynchronous execution using AI SDK or ACP coding agent. @public */
    @IpcHandler('execute', z.tuple([z.string().uuid()]))
    public async execute(taskId: string): Promise<Task> {
        return this.taskExecutionService.execute(taskId);
    }

    /** Allocate a transient reader for a running local task. @public */
    @IpcHandler('openOutput', z.tuple([z.string().uuid()]))
    public async openOutput(taskId: string): Promise<string | null> {
        return this.taskExecutionService.openOutput(taskId);
    }

    /** Drain or close one task-scoped reader for the renderer. @public */
    @IpcHandler('readOutput', z.tuple([z.string().uuid(), z.string().uuid(), z.boolean()]))
    public async readOutput(taskId: string, readerId: string, close: boolean): Promise<string | null> {
        return this.taskExecutionService.readOutput(taskId, readerId, close);
    }

    /** Cancel an actively running task and immediately release its workspace lock. @public */
    @IpcHandler('cancel', z.tuple([z.string().uuid()]))
    public async cancel(taskId: string): Promise<void> {
        return this.taskExecutionService.cancel(taskId);
    }

    /** Retrieve the chronological comments and outcome summaries for a task. @public */
    @IpcHandler('listComments', z.tuple([z.string().uuid()]))
    public async listComments(taskId: string): Promise<TaskComment[]> {
        return this.taskCommentService.listComments(taskId);
    }

    /** Append human notes or instructions to the task audit trail with secret scrubbing. @public */
    @IpcHandler('createComment', z.tuple([z.string().uuid(), commentCreateSchema]))
    public async createComment(taskId: string, input: TaskCommentInput): Promise<TaskComment> {
        const parsed = commentCreateSchema.parse(input);
        return this.taskCommentService.createComment({
            ...parsed,
            taskId: taskId,
        });
    }
}
