import { and, asc, desc, eq, inArray, isNotNull, lte, ne, type SQL } from 'drizzle-orm';
import { inject, injectable } from 'inversify';
import { DatabaseManager } from '../database/DatabaseManager';
import { task, taskComment } from '../database/schema/schema';
import { ChatTaskChange, Task, TaskCreateInput, TaskListFilter, TaskUpdateInput, TaskWithLinks } from '../dto';
import { areTaskSchedulesEqual } from '../types/taskSchedule';
import { CORETYPES } from '../types/types';

type InternalTaskCreateInput = TaskCreateInput & { nextRunAt?: Date | null };
type InternalTaskUpdateInput = TaskUpdateInput & { nextRunAt?: Date | null };

@injectable()
export class TaskRepository {
    private db;

    constructor(@inject(CORETYPES.DatabaseManager) databaseManager: DatabaseManager) {
        this.db = databaseManager.getInstance();
    }

    // Insert all self-referencing rows together. A partial retry must roll back.
    public async createPlan(steps: (TaskCreateInput & { requestId: string })[]): Promise<Task[]> {
        const ids = steps.map((item) => {
            return item.requestId;
        });
        if (new Set(ids).size !== ids.length) throw new Error('Duplicate step ID');
        const rows = steps.map(({ requestId, ...fields }, index) => {
            return { ...fields, id: requestId, status: 'not_started' as const, nextTaskId: ids[index + 1] ?? null };
        });
        return this.db.transaction(async (tx) => {
            const added = await tx.insert(task).values(rows).onConflictDoNothing().returning();
            if (added.length && added.length !== rows.length) throw new Error('Incomplete plan. Review saved tasks.');
            const saved = added.length ? added : await tx.select().from(task).where(inArray(task.id, ids));
            return rows.map((row) => {
                const match = saved.find((item) => {
                    return item.id === row.id;
                });
                if (
                    !match ||
                    Object.entries(row).some(([key, value]) => {
                        return match[key as keyof Task] !== value;
                    })
                )
                    throw new Error('Plan changed. Review saved tasks.');
                return match;
            });
        });
    }

    // Compare the reviewed values and commit any note under the same row lock.
    public async applyReviewedChange(snapshot: Task, change: ChatTaskChange, requestId: string): Promise<Task> {
        if (!snapshot.workspaceId || snapshot.status === 'in_progress' || snapshot.status === 'closed')
            throw new Error('Task is unavailable for changes.');
        const workspaceId = snapshot.workspaceId;
        return this.db.transaction(async (tx) => {
            const now = new Date(Math.max(Date.now(), snapshot.updatedAt.getTime() + 1));
            const fields =
                'close' in change
                    ? { status: 'closed' as const, closedAt: now }
                    : 'comment' in change
                      ? {}
                      : { title: change.title, description: change.description };
            const [saved] = await tx
                .update(task)
                .set({ ...fields, updatedAt: now })
                .where(
                    and(
                        eq(task.id, snapshot.id),
                        eq(task.workspaceId, workspaceId),
                        eq(task.workspacePath, snapshot.workspacePath),
                        eq(task.status, snapshot.status),
                        eq(task.updatedAt, snapshot.updatedAt),
                        eq(task.title, snapshot.title),
                        eq(task.description, snapshot.description),
                    ),
                )
                .returning();
            if (!saved) throw new Error('Task changed. Request a fresh review.');
            if ('comment' in change)
                await tx.insert(taskComment).values({
                    id: requestId,
                    taskId: saved.id,
                    authorType: 'human',
                    authorLabel: 'User',
                    content: change.comment,
                });
            return saved;
        });
    }

    // Retrieve tasks filtered by execution state and archive status for list rendering.
    public async list(filter?: TaskListFilter): Promise<Task[]> {
        const conditions: SQL[] = [];

        if (filter?.status) {
            conditions.push(eq(task.status, filter.status));
        }

        if (!filter?.includeClosed) {
            conditions.push(ne(task.status, 'closed'));
        }

        const query = this.db.select().from(task);
        if (conditions.length > 0) {
            return query.where(and(...conditions)).orderBy(desc(task.updatedAt));
        }

        return query.orderBy(desc(task.updatedAt));
    }

    // Locate a specific task by identifier for execution, updates, and linking.
    public async getById(id: string): Promise<Task | undefined> {
        const result = await this.db.select().from(task).where(eq(task.id, id)).limit(1);
        return result[0];
    }

    // Find any predecessor task that currently points to the target task as its downstream nextTaskId.
    public async getPredecessor(targetTaskId: string): Promise<Task | undefined> {
        const [result] = await this.db.select().from(task).where(eq(task.nextTaskId, targetTaskId)).limit(1);
        return result;
    }

    // Support bidirectional pipeline inspection in UI link cards without join tables.
    public async getWithLinks(id: string): Promise<TaskWithLinks | undefined> {
        const currentTask = await this.getById(id);
        if (!currentTask) {
            return undefined;
        }

        let nextTask: Task | null = null;
        if (currentTask.nextTaskId) {
            nextTask = (await this.getById(currentTask.nextTaskId)) ?? null;
        }

        const previousTaskResult = await this.getPredecessor(id);

        return {
            ...currentTask,
            nextTask: nextTask,
            previousTask: previousTaskResult ?? null,
        };
    }

    // Persist newly submitted user tasks ready for agent assignment or manual dispatch.
    public async create(data: InternalTaskCreateInput): Promise<Task> {
        const now = new Date();
        const { requestId, ...fields } = data;
        const insert = this.db.insert(task).values({
            ...fields,
            ...(requestId && { id: requestId }),
            createdAt: now,
            updatedAt: now,
        });
        const [createdTask] = await (requestId ? insert.onConflictDoNothing({ target: task.id }) : insert).returning();
        if (createdTask || !requestId) return createdTask;
        const saved = await this.getById(requestId);
        if (
            !saved ||
            saved.title !== fields.title ||
            saved.description !== fields.description ||
            saved.workspacePath !== fields.workspacePath ||
            saved.workspaceId !== (fields.workspaceId ?? null) ||
            saved.runtime !== (fields.runtime ?? 'model') ||
            saved.agentId !== (fields.agentId ?? null) ||
            saved.provider !== (fields.provider ?? null) ||
            saved.modelId !== (fields.modelId ?? null) ||
            !areTaskSchedulesEqual(saved.schedule, fields.schedule ?? null)
        )
            throw new Error('Task request already used for different content.');
        return saved;
    }

    // Modify task attributes, workspace target, or downstream pointers while refreshing timestamp.
    public async update(id: string, updates: InternalTaskUpdateInput): Promise<Task> {
        const [updatedTask] = await this.db
            .update(task)
            .set({
                ...updates,
                updatedAt: new Date(),
            })
            .where(eq(task.id, id))
            .returning();
        return updatedTask;
    }

    // Enforce the permanent retention soft-close policy without deleting historical records.
    public async close(id: string): Promise<Task> {
        const now = new Date();
        const [closedTask] = await this.db
            .update(task)
            .set({
                status: 'closed',
                closedAt: now,
                nextRunAt: null,
                updatedAt: now,
            })
            .where(eq(task.id, id))
            .returning();
        return closedTask;
    }

    // Transition execution lifecycle state during agent execution, abort, or manual status override.
    public async updateStatus(id: string, status: Task['status']): Promise<Task> {
        const [updatedTask] = await this.db
            .update(task)
            .set({
                status: status,
                updatedAt: new Date(),
            })
            .where(eq(task.id, id))
            .returning();
        return updatedTask;
    }

    // Query active tasks during application startup for crash recovery reconciliation.
    public async listByStatus(status: Task['status']): Promise<Task[]> {
        return this.db.select().from(task).where(eq(task.status, status)).orderBy(desc(task.updatedAt));
    }

    // Fetch open, idle tasks whose scheduled execution time has arrived.
    public async listDueScheduled(now: Date): Promise<Task[]> {
        return this.db
            .select()
            .from(task)
            .where(
                and(
                    isNotNull(task.nextRunAt),
                    lte(task.nextRunAt, now),
                    ne(task.status, 'closed'),
                    ne(task.status, 'in_progress'),
                ),
            )
            .orderBy(asc(task.nextRunAt));
    }

    // Atomically advance nextRunAt so concurrent scheduler ticks cannot launch the same slot twice.
    public async advanceSchedule(id: string, expectedNextRunAt: Date, nextRunAt: Date | null): Promise<boolean> {
        const updated = await this.db
            .update(task)
            .set({
                nextRunAt: nextRunAt,
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(task.id, id),
                    eq(task.nextRunAt, expectedNextRunAt),
                    ne(task.status, 'closed'),
                    ne(task.status, 'in_progress'),
                ),
            )
            .returning({ id: task.id });
        return updated.length === 1;
    }
}
