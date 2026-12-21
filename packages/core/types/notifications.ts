import { z } from 'zod';

export const labels = {
    approval: 'Tool approval needed',
    review: 'Review ready',
    response: 'Response ready',
    agent: 'Agent finished',
    chatError: 'Response failed',
    interruptedError: 'Task interrupted',
    taskDone: 'Task completed',
    taskError: 'Task failed',
    handoff: 'Task handoff failed',
    workflowApproval: 'Workflow approval needed',
    workflowDone: 'Workflow completed',
    workflowError: 'Workflow failed',
} as const;
export type NoticeKind = keyof typeof labels;
export interface Notice {
    id: number;
    kind: NoticeKind;
    chatId: string | null;
    taskId: string | null;
    runId: string | null;
    workflowId: string | null;
    attempt: string;
    pending: boolean;
    read: boolean;
    created: number;
}
export const inboxSchema = z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('list'), before: z.number().int().positive().optional() }),
    z.strictObject({ action: z.literal('dismissReview'), attempt: z.uuid() }),
    z.strictObject({ action: z.literal('read'), id: z.number().int().positive() }),
    z.strictObject({ action: z.literal('through'), id: z.number().int().positive() }),
]);
export type InboxRequest = z.infer<typeof inboxSchema>;
export interface InboxResult {
    items: Notice[];
    unread: number;
}
