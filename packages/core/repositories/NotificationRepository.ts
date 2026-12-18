import { and, eq, lt, lte, desc, count } from 'drizzle-orm';
import { inject, injectable } from 'inversify';
import type { DatabaseManager } from '../database/DatabaseManager';
import { experimentalFlag, notification as n, workflowRun } from '../database/schema/schema';
import { type AuthContext, LOCAL_DEFAULT_TENANT_ID } from '../platform/AuthContext';
import { getCoreLogger } from '../platform/CoreLogger';
import type { InboxRequest, InboxResult, NoticeKind } from '../types/notifications';
import { CORETYPES } from '../types/types';

type Source = { chatId: string } | { taskId: string } | { runId: string };
@injectable()
export class NotificationRepository {
    private readonly db;
    private nextSweep = 0;
    // Share the runtime database without exposing execution data to the renderer.
    constructor(
        @inject(CORETYPES.DatabaseManager) manager: DatabaseManager,
        @inject(CORETYPES.AuthContext) private readonly auth: AuthContext,
    ) {
        this.db = manager.getInstance();
    }
    // Fail closed for deployments requiring a different recipient policy.
    private local() {
        const identity = this.auth.getCurrentIdentity();
        return identity.userId === LOCAL_DEFAULT_TENANT_ID && identity.organizationId === LOCAL_DEFAULT_TENANT_ID;
    }
    // Resolve stale requests when the owning execution advances.
    async resolve(source: Source) {
        try {
            if (!this.local()) return;
            const match =
                'chatId' in source
                    ? eq(n.chatId, source.chatId)
                    : 'runId' in source
                      ? eq(n.runId, source.runId)
                      : eq(n.taskId, source.taskId);
            await this.db
                .update(n)
                .set({ pending: false, read: true })
                .where(and(match, eq(n.pending, true)));
        } catch {
            getCoreLogger().warn('Notification resolution failed');
        }
    }
    // Isolate delivery failures from the original execution.
    async publish(source: Source, attempt: string, kind: NoticeKind, occurrence?: string) {
        try {
            if (!this.local()) return;
            const [flag] = await this.db
                .select()
                .from(experimentalFlag)
                .where(eq(experimentalFlag.key, 'notifications'));
            if (!flag?.enabled) return;
            const pending = kind === 'approval' || kind === 'workflowApproval' || kind === 'review';
            const transition = JSON.stringify([source, attempt, pending ? kind : 'terminal', occurrence]);
            await this.db
                .insert(n)
                .values({ ...source, attempt: attempt, kind: kind, pending: pending, transition: transition })
                .onConflictDoNothing();
        } catch {
            getCoreLogger().warn('Notification persistence failed', { kind: kind });
        }
    }
    // Bound reads by cursor and preserve concurrent arrivals during mark-all.
    async inbox(request: InboxRequest): Promise<InboxResult> {
        if (!this.local()) throw new Error('Inbox unavailable');
        if (Date.now() >= this.nextSweep) {
            await this.db
                .delete(n)
                .where(and(eq(n.pending, false), lt(n.created, new Date(Date.now() - 30 * 86400000))));
            this.nextSweep = Date.now() + 3600000;
        }
        // Dismissing the transient form only clears its own notification.
        if (request.action === 'dismissReview') {
            await this.db
                .update(n)
                .set({ pending: false, read: true })
                .where(and(eq(n.attempt, request.attempt), eq(n.kind, 'review')));
        } else if (request.action !== 'list')
            await this.db
                .update(n)
                .set({ read: true })
                .where(request.action === 'read' ? eq(n.id, request.id) : lte(n.id, request.id));
        const rows = await this.db
            .select({
                id: n.id,
                chatId: n.chatId,
                taskId: n.taskId,
                runId: n.runId,
                workflowId: workflowRun.workflowId,
                attempt: n.attempt,
                kind: n.kind,
                pending: n.pending,
                read: n.read,
                created: n.created,
            })
            .from(n)
            .leftJoin(workflowRun, eq(n.runId, workflowRun.id))
            .where(request.action === 'list' && request.before ? lt(n.id, request.before) : undefined)
            .orderBy(desc(n.id))
            .limit(50);
        const [total] = await this.db.select({ value: count() }).from(n).where(eq(n.read, false));
        return {
            items: rows.map((row) => {
                return { ...row, created: row.created.getTime() };
            }),
            unread: total.value,
        };
    }
}
