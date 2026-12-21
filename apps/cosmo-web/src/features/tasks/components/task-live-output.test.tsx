/** Exercises the dialog lifecycle without using a real model or runtime. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TaskLiveOutput } from './task-live-output';
const task = vi.hoisted(
    /** Supply independent open and drain spies to the viewer. */
    () => {
        return { openOutput: vi.fn(), readOutput: vi.fn() };
    },
);
vi.mock(
    '@/lib/store/hooks',
    /** Isolate the test from global renderer state. */
    () => ({
        useAppDataSource:
            /** Keep the task adapter stable across renders. */
            () => {
                return { task: task };
            },
    }),
);

/** Drive dismissal during a pending request and verify no stale content appears. */
it('discards pending reads on close and starts fresh on reopen', async () => {
    let finish!: (value: string) => void;
    task.openOutput.mockResolvedValueOnce('one').mockResolvedValueOnce('two');
    task.readOutput
        .mockReturnValueOnce(
            new Promise(
                /** Hold the first read until the dialog reopens. */
                (resolve) => {
                    finish = resolve;
                },
            ),
        )
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce('fresh')
        .mockResolvedValue(null);
    const view = render(<TaskLiveOutput taskId="t" running />);
    expect(task.openOutput).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Show live output'));
    await waitFor(
        /** Wait for the pending drain before dismissing. */
        () => {
            return expect(task.readOutput).toHaveBeenCalledWith('t', 'one', false);
        },
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(task.readOutput).toHaveBeenCalledWith('t', 'one', true);
    fireEvent.click(screen.getByText('Show live output'));
    await screen.findByText('fresh');
    finish('stale');
    view.rerender(<TaskLiveOutput taskId="t" running={false} />);
    await screen.findByText('Live output ended.');
    expect(screen.queryByText(/stale/)).toBeNull();
    expect(screen.getByText('fresh')).toBeTruthy();
    expect(screen.queryByText('Show live output')).toBeNull();
});

/** Verify connection errors stop polling without rendering transport details. */
it('releases the reader when a drain fails', async () => {
    task.openOutput.mockResolvedValueOnce('broken');
    task.readOutput.mockRejectedValueOnce(new Error('internal details')).mockRejectedValueOnce(new Error('offline'));
    render(<TaskLiveOutput taskId="broken-task" running />);
    fireEvent.click(screen.getByText('Show live output'));
    await screen.findByText(/Connection lost/);
    expect(screen.queryByText(/internal details/)).toBeNull();
    expect(task.readOutput).toHaveBeenCalledWith('broken-task', 'broken', true);
});
