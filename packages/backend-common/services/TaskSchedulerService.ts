/** Polls due scheduled tasks and launches execution after claiming each slot atomically. */
import { getCoreLogger } from 'core/platform/CoreLogger';
import { TaskCommentService } from 'core/services/TaskCommentService';
import { TaskService } from 'core/services/TaskService';
import { CORETYPES } from 'core/types/types';
import { computeNextRunAt } from 'core/types/taskSchedule';
import { inject, injectable } from 'inversify';
import { TYPES } from '../types';
import { TaskExecutionService } from './TaskExecutionService';

const DEFAULT_POLL_INTERVAL_MS = 15_000;

@injectable()
export class TaskSchedulerService {
    private timer: ReturnType<typeof setInterval> | null = null;
    private isTicking = false;
    private stopped = true;

    /** Bind persistence, audit comment, and execution services for scheduled runs. */
    constructor(
        @inject(CORETYPES.TaskService)
        private readonly taskService: TaskService,
        @inject(CORETYPES.TaskCommentService)
        private readonly taskCommentService: TaskCommentService,
        @inject(TYPES.TaskExecutionService)
        private readonly taskExecutionService: TaskExecutionService,
    ) {}

    /** Begin polling for due scheduled tasks and run an initial check immediately. */
    public start(intervalMs: number = DEFAULT_POLL_INTERVAL_MS): void {
        if (this.timer) {
            return;
        }
        this.stopped = false;
        getCoreLogger().info(`Starting task scheduler (interval: ${intervalMs}ms)`);
        this.timer = setInterval(() => {
            void this.tick();
        }, intervalMs);
        this.timer.unref?.();
        void this.tick();
    }

    /** Stop polling cleanly during application shutdown. */
    public stop(): void {
        this.stopped = true;
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
            getCoreLogger().info('Stopped task scheduler');
        }
    }

    /** Find due tasks, atomically claim each run slot, and trigger execution once. */
    public async tick(now: Date = new Date()): Promise<number> {
        if (this.isTicking || this.stopped) {
            return 0;
        }
        this.isTicking = true;
        let launched = 0;

        try {
            const dueTasks = await this.taskService.listDueScheduled(now);
            for (const dueTask of dueTasks) {
                if (this.stopped) {
                    break;
                }
                const dueAt = dueTask.nextRunAt ? new Date(dueTask.nextRunAt) : null;
                if (!dueAt || !dueTask.schedule || dueTask.schedule.mode === 'once_now') {
                    continue;
                }

                // Skip past missed occurrences if the host was asleep so we never burst stale runs.
                const reference = now.getTime() > dueAt.getTime() ? now : dueAt;
                const followingRunAt =
                    dueTask.schedule.mode === 'recurring'
                        ? computeNextRunAt(dueTask.schedule, { after: reference, inclusive: false })
                        : null;

                const claimed = await this.taskService.advanceSchedule(dueTask.id, dueAt, followingRunAt);
                if (!claimed) {
                    continue;
                }

                getCoreLogger().info('Triggering scheduled task execution:', {
                    taskId: dueTask.id,
                    mode: dueTask.schedule.mode,
                    dueAt: dueAt.toISOString(),
                    nextRunAt: followingRunAt?.toISOString() ?? null,
                });

                try {
                    await this.taskExecutionService.execute(dueTask.id);
                    launched++;
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    getCoreLogger().error(`Failed to start scheduled task ${dueTask.id}:`, error);
                    try {
                        await this.taskCommentService.createComment({
                            taskId: dueTask.id,
                            authorType: 'system',
                            authorLabel: 'Cosmo System',
                            content: `Scheduled run failed to start: ${message}`,
                            metadata: { scheduledFor: dueAt.toISOString(), error: message },
                        });
                    } catch (commentError) {
                        getCoreLogger().error(
                            `Failed to record schedule failure comment for task ${dueTask.id}:`,
                            commentError,
                        );
                    }
                }
            }
        } catch (error) {
            getCoreLogger().error('Task scheduler tick failed:', error);
        } finally {
            this.isTicking = false;
        }

        return launched;
    }
}
