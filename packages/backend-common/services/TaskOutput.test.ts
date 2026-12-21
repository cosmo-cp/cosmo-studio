/** Checks transient reader boundaries independently of model and database timing. */
import { it, expect, vi } from 'vitest';
import { TaskOutput } from './TaskOutput';

/** Exercise concurrent views and a retry under a controlled clock. */
it('isolates runs and readers, expires abandoned queues and bounds pending text', () => {
    vi.useFakeTimers();
    try {
        const output = new TaskOutput();
        output.publish('run', 'before');
        const first = output.open('task', 'run');
        output.publish('run', 'first');
        const second = output.open('task', 'run');
        output.publish('other', 'private');
        expect(output.read('other', first, 'run', false)).toBeNull();
        expect(output.read('task', first, 'run', false)).toBe('first');
        expect(output.read('task', first, 'run', true)).toBeNull();
        expect(output.read('task', second, 'run', false)).toBe('');
        output.publish('run', 'x'.repeat(70000));
        expect(output.read('task', second, 'retry', false)).toMatch(/^\[Earlier output omitted\]\nx{64000}$/);
        expect(output.read('task', second, 'retry', false)).toBeNull();
        const idle = output.open('task', 'retry');
        vi.advanceTimersByTime(30001);
        expect(output.read('task', idle, 'retry', false)).toBeNull();
    } finally {
        vi.useRealTimers();
    }
});

/** Bound abandoned subscriptions and recover capacity as soon as a view closes. */
it('releases capacity on close and ends a finished empty reader', () => {
    const output = new TaskOutput();
    const readers: string[] = [];
    for (let i = 0; i < 64; i++) readers.push(output.open('task', 'run'));
    /** Reject extra subscriptions without disturbing existing readers. */
    expect(() => {
        output.open('task', 'run');
    }).toThrow('Too many live views');
    for (const id of readers) expect(output.read('task', id, 'run', true)).toBeNull();
    const id = output.open('task', 'run');
    expect(output.read('task', id, undefined, false)).toBeNull();
});
