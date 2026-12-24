/** Exercises TaskSchedulerService slot claiming, recurring advancement, and failure recording. */
import type { Task } from 'core/dto';
import { setCoreLogger } from 'core/platform/CoreLogger';
import type { TaskCommentService } from 'core/services/TaskCommentService';
import type { TaskService } from 'core/services/TaskService';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TaskExecutionService } from '../TaskExecutionService';
import { TaskSchedulerService } from '../TaskSchedulerService';

const testLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
};

function makeTask(overrides: Partial<Task> = {}): Task {
    return {
        id: '11111111-1111-4111-8111-111111111111',
        organizationId: null,
        userId: null,
        title: 'Scheduled Task',
        description: 'Run scheduled work',
        status: 'not_started',
        workspacePath: '/workspace',
        workspaceId: null,
        runtime: 'model',
        provider: 'openai',
        modelId: 'gpt-4o',
        agentId: null,
        schedule: { mode: 'once_at', runAt: new Date(2027, 0, 10, 9, 0, 0, 0).toISOString() },
        nextRunAt: new Date(2027, 0, 10, 9, 0, 0, 0),
        nextTaskId: null,
        closedAt: null,
        createdAt: new Date('2027-01-01T00:00:00.000Z'),
        updatedAt: new Date('2027-01-01T00:00:00.000Z'),
        ...overrides,
    };
}

describe('TaskSchedulerService', () => {
    let taskService: {
        listDueScheduled: ReturnType<typeof vi.fn>;
        advanceSchedule: ReturnType<typeof vi.fn>;
    };
    let commentService: {
        createComment: ReturnType<typeof vi.fn>;
    };
    let executionService: {
        execute: ReturnType<typeof vi.fn>;
    };
    let scheduler: TaskSchedulerService;

    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        setCoreLogger(testLogger);
        taskService = {
            listDueScheduled: vi.fn().mockResolvedValue([]),
            advanceSchedule: vi.fn().mockResolvedValue(true),
        };
        commentService = {
            createComment: vi.fn().mockResolvedValue({}),
        };
        executionService = {
            execute: vi.fn().mockResolvedValue({}),
        };
        scheduler = new TaskSchedulerService(
            taskService as unknown as TaskService,
            commentService as unknown as TaskCommentService,
            executionService as unknown as TaskExecutionService,
        );
    });

    afterEach(() => {
        scheduler.stop();
        vi.useRealTimers();
    });

    it('clears nextRunAt and executes a due once_at task exactly once', async () => {
        const dueAt = new Date(2027, 0, 10, 9, 0, 0, 0);
        const task = makeTask({ nextRunAt: dueAt, schedule: { mode: 'once_at', runAt: dueAt.toISOString() } });
        taskService.listDueScheduled.mockResolvedValue([task]);

        scheduler.start(60_000);
        await vi.advanceTimersByTimeAsync(0);

        expect(taskService.advanceSchedule).toHaveBeenCalledWith(task.id, dueAt, null);
        expect(executionService.execute).toHaveBeenCalledWith(task.id);
    });

    it('advances recurring task past missed runs to the next future occurrence', async () => {
        // 2027-01-04 is Monday; host wakes up on Tuesday 2027-01-05 at 10:00.
        const dueAt = new Date(2027, 0, 4, 9, 0, 0, 0);
        const now = new Date(2027, 0, 5, 10, 0, 0, 0);
        const task = makeTask({
            nextRunAt: dueAt,
            schedule: {
                mode: 'recurring',
                time: '09:00',
                daysOfWeek: [1, 3, 5],
                startAt: new Date(2027, 0, 1, 0, 0, 0, 0).toISOString(),
                endAt: new Date(2027, 0, 31, 23, 59, 0, 0).toISOString(),
            },
        });
        taskService.listDueScheduled.mockResolvedValue([task]);

        // Start to mark active without firing timer tick on default clock, then call tick(now) directly.
        vi.setSystemTime(now);
        taskService.listDueScheduled.mockResolvedValueOnce([]);
        scheduler.start(60_000);
        await vi.advanceTimersByTimeAsync(0);

        taskService.listDueScheduled.mockResolvedValueOnce([task]);
        const launched = await scheduler.tick(now);

        expect(launched).toBe(1);
        expect(taskService.advanceSchedule).toHaveBeenCalledWith(
            task.id,
            dueAt,
            new Date(2027, 0, 6, 9, 0, 0, 0), // Wednesday
        );
        expect(executionService.execute).toHaveBeenCalledWith(task.id);
    });

    it('skips execution when another tick already claimed the slot', async () => {
        const dueAt = new Date(2027, 0, 10, 9, 0, 0, 0);
        taskService.listDueScheduled.mockResolvedValue([makeTask({ nextRunAt: dueAt })]);
        taskService.advanceSchedule.mockResolvedValue(false);

        scheduler.start(60_000);
        await vi.advanceTimersByTimeAsync(0);

        expect(executionService.execute).not.toHaveBeenCalled();
    });

    it('records a system comment when starting a scheduled run fails', async () => {
        const dueAt = new Date(2027, 0, 10, 9, 0, 0, 0);
        const task = makeTask({ nextRunAt: dueAt });
        taskService.listDueScheduled.mockResolvedValue([task]);
        executionService.execute.mockRejectedValue(new Error('Workspace is currently busy'));

        scheduler.start(60_000);
        await vi.advanceTimersByTimeAsync(0);

        expect(commentService.createComment).toHaveBeenCalledWith(
            expect.objectContaining({
                taskId: task.id,
                authorType: 'system',
                content: 'Scheduled run failed to start: Workspace is currently busy',
            }),
        );
    });

    it('ignores ticks when stopped and prevents duplicate intervals on repeated start', async () => {
        expect(await scheduler.tick(new Date())).toBe(0);
        scheduler.start(60_000);
        scheduler.start(60_000);
        await vi.advanceTimersByTimeAsync(0);
        expect(taskService.listDueScheduled).toHaveBeenCalledTimes(1);
        scheduler.stop();
        expect(await scheduler.tick(new Date())).toBe(0);
    });
});
