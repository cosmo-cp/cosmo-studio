import type { Notice } from 'core/types/notifications';
import { it, expect, vi, beforeEach } from 'vitest';
import { claim, configure, delivery } from './delivery';
const item: Notice = {
    id: 1,
    kind: 'response',
    attempt: 'a',
    read: false,
    pending: false,
    created: 0,
    chatId: 'chat',
    taskId: null,
    runId: null,
    workflowId: null,
};
beforeEach(() => {
    localStorage.clear();
});
it('uses only the unobstructed foreground target and respects system opt-in', () => {
    expect(delivery(item, true, true, false)).toBe('inline');
    expect(delivery(item, true, true, true)).toBe('toast');
    expect(delivery(item, true, false, false)).toBe('toast');
    expect(delivery(item, false, true, false)).toBe('inbox');
    configure('system', 'Chat', true);
    configure('system', 'Outcomes', true);
    expect(delivery(item, false, true, false)).toBe('system');
});
it('applies feature and category mutes to decisions and failures', () => {
    configure('toast', 'Decisions', false);
    expect(delivery({ ...item, pending: true, kind: 'approval' }, true, false, false)).toBe('inbox');
    configure('toast', 'Failures', false);
    expect(delivery({ ...item, taskId: 'task', kind: 'handoff' }, true, false, false)).toBe('inbox');
    configure('toast', 'Workflows', false);
    expect(delivery({ ...item, runId: 'run', kind: 'workflowDone' }, true, false, false)).toBe('inbox');
    expect(delivery({ ...item, kind: 'agent' }, true, false, false)).toBe('toast');
});
it('claims a presentation once across renderer mounts', async () => {
    const present = vi.fn();
    await Promise.all([claim(1, present), claim(1, present), claim(2, present)]);
    expect(present).toHaveBeenCalledTimes(2);
});
