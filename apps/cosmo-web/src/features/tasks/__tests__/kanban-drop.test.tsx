/** Exercise the board's native drag contract using controlled task data and a recording mutation. */
import { TaskBoard } from '@/features/tasks/components/task-layouts';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Task } from 'core/dto';
import React from 'react';
import { expect, it, vi } from 'vitest';

const task = { id: 'source', title: 'Review copy', status: 'not_started', workspacePath: '/studio' } as Task;

/** Mount an editable board and provide a DataTransfer stand-in for jsdom. */
function setup() {
    const onMoveTask = vi.fn();
    const onSelectTask = vi.fn();
    const props = { tasks: [task], selectedTaskId: null, onSelectTask: onSelectTask, onMoveTask: onMoveTask };
    const { rerender } = render(<TaskBoard {...props} />);
    const card = screen.getByRole('button', { name: /Review copy/ });
    const done = screen.getByRole('region', { name: 'done' });
    const values = new Map<string, string>();
    const dataTransfer = {
        setData: values.set.bind(values),
        getData: values.get.bind(values),
        /** Expose only the formats written by the source. */
        get types() {
            return Array.from(values.keys());
        },
    };
    return {
        onMoveTask: onMoveTask,
        onSelectTask: onSelectTask,
        props: props,
        rerender: rerender,
        card: card,
        done: done,
        drag: { dataTransfer: dataTransfer },
    };
}

it('submits the dragged identifier to an empty lane and waits for refreshed data', /** Exercise hover, leave and commit. */ () => {
    const { card, done, drag, onMoveTask, onSelectTask } = setup();
    fireEvent.dragStart(card, drag);
    expect(fireEvent.dragOver(done, drag)).toBe(false);
    expect(done).toHaveClass('outline-dashed');
    fireEvent.dragLeave(done);
    expect(done).not.toHaveClass('outline-dashed');
    fireEvent.drop(done, drag);
    fireEvent.drop(done, drag);
    expect(onMoveTask.mock.calls).toEqual([['done', task.id]]);
    expect(onSelectTask).not.toHaveBeenCalled();
    expect(within(done).queryByRole('button')).toBeNull();
});

it('ignores external, same-column and cancelled drags', /** Invalid gestures must never submit. */ () => {
    const { card, done, drag, onMoveTask } = setup();
    fireEvent.drop(done, drag);
    fireEvent.dragStart(card, drag);
    fireEvent.drop(screen.getByRole('region', { name: 'not started' }), drag);
    fireEvent.dragStart(card, drag);
    fireEvent.dragEnd(card);
    fireEvent.drop(done, drag);
    expect(onMoveTask).not.toHaveBeenCalled();
});

it.each(['running', 'hidden', 'pending'] as const)(
    'rejects a drop after the source becomes %s',
    /** Recheck live inputs at drop time. */ (change) => {
        const { card, done, drag, onMoveTask, props, rerender } = setup();
        fireEvent.dragStart(card, drag);
        const tasks: Task[] =
            change === 'hidden' ? [] : [{ ...task, status: change === 'running' ? 'in_progress' : task.status }];
        rerender(<TaskBoard {...props} tasks={tasks} isMovingTask={change === 'pending'} />);
        expect(screen.queryByRole('button', { name: /Review copy/ })?.draggable).toBeFalsy();
        fireEvent.drop(done, drag);
        expect(onMoveTask).not.toHaveBeenCalled();
    },
);
