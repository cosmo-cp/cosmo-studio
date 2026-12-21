import { act, renderHook } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import type { Task } from 'core/dto';
import { StoreProvider } from '@/app/store-provider';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { useStartPlan } from '../tasks-api';

it('refuses a changed worker and starts only the reviewed head', async () => {
    const steps = [
        { id: 'a', nextTaskId: 'b', status: 'not_started', agentId: 'one' },
        { id: 'b', nextTaskId: null, status: 'not_started', agentId: 'two' },
    ] as Task[];
    const execute = vi.fn().mockResolvedValue(steps[0]);
    const get = vi
        .fn()
        .mockResolvedValueOnce(steps[0])
        .mockResolvedValueOnce({ ...steps[1], previousTask: steps[0], agentId: 'changed' })
        .mockResolvedValueOnce(steps[0])
        .mockResolvedValueOnce({ ...steps[1], previousTask: steps[0] });
    const source = createMockAppDataSource({ task: { get: get, execute: execute } });
    const { result } = renderHook(useStartPlan, {
        wrapper: ({ children }) => {
            return <StoreProvider appDataSource={source}>{children}</StoreProvider>;
        },
    });
    await act(async () => {
        await result.current[0](steps);
    });
    expect(execute).not.toHaveBeenCalled();
    await act(async () => {
        await result.current[0](steps);
    });
    expect(execute).toHaveBeenCalledExactlyOnceWith('a');
});
