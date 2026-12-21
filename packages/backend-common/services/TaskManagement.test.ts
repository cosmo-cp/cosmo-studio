import { it, expect, vi } from 'vitest';
import type { Task } from 'core/dto';
import { taskManagement, confirmTaskReview } from './TaskManagement';
import { taskClient } from './ChatTask';

// Isolate the workspace and mutable access policy for each turn.
function fixture() {
    const scope = { id: crypto.randomUUID(), canonicalPath: '/studio' };
    const task = {
        id: crypto.randomUUID(),
        workspaceId: scope.id,
        workspacePath: scope.canonicalPath,
        title: 'Navigation',
        description: 'Test focus',
        status: 'not_started',
    } as Task;
    const repo = {
        list: vi.fn().mockResolvedValue([task, { ...task, workspaceId: 'other', title: 'Private' }]),
        getById: vi.fn().mockResolvedValue(task),
        applyReviewedChange: vi.fn().mockResolvedValue(task),
    };
    const access = vi.fn().mockResolvedValue(scope);
    const turn = taskManagement(repo, access);
    return { task: task, repo: repo, access: access, turn: turn };
}

it('filters workspace results and blocks ambiguous changes', async () => {
    const { task, repo, turn } = fixture();
    const client = taskClient((input, name) => {
        return turn.execute(input, name!);
    });
    const response = await client.callTool({ name: 'list_tasks', arguments: { status: 'not_started', query: 'a' } });
    expect(response.content[0].text).not.toContain('Private');
    expect(repo.list).toHaveBeenCalledWith({ status: 'not_started', includeClosed: false });
    expect(turn.result?.tasks).toHaveLength(1);
    repo.list.mockResolvedValue([task, { ...task, id: crypto.randomUUID() }]);
    await turn.execute({}, 'list_tasks');
    expect(await turn.execute({ id: task.id }, 'close_task')).toContain('choose');
    expect(turn.result?.change).toBeUndefined();
});

it.each([
    ['update_task', { title: 'Revised' }],
    ['add_task_comment', { comment: 'Note' }],
    ['close_task', {}],
] as const)('stages %s until a single confirmation', async (name, fields) => {
    const { task, repo, turn } = fixture();
    await turn.execute({ id: task.id, ...fields }, name);
    expect(repo.applyReviewedChange).not.toHaveBeenCalled();
    const key = turn.result!.requestId;
    await confirmTaskReview(key);
    await expect(confirmTaskReview(key)).rejects.toThrow('unavailable');
    expect(repo.applyReviewedChange).toHaveBeenCalledExactlyOnceWith(
        task,
        name === 'close_task' ? { close: true } : fields,
        key,
    );
});

it('rechecks access and rejects unknown fields and stale reviews', async () => {
    const { task, repo, access, turn } = fixture();
    const input = { id: task.id };
    await expect(turn.execute({ ...input, runtime: 'agent' }, 'update_task')).rejects.toThrow();
    await expect(turn.execute(input, 'update_task')).rejects.toThrow();
    await turn.execute(input, 'get_task');
    expect(turn.result?.tasks[0].description).toBe(task.description);
    repo.getById.mockResolvedValueOnce({ ...task, workspacePath: '/other' });
    expect(await turn.execute(input, 'get_task')).not.toContain(task.title);
    await turn.execute(input, 'close_task');
    access.mockResolvedValue(undefined);
    await expect(confirmTaskReview(turn.result!.requestId)).rejects.toThrow('access');
    expect(repo.applyReviewedChange).not.toHaveBeenCalled();
});
