import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useExperimentalFlag, useExperimentalFlags } from '../flags';

vi.mock('@/lib/store/backend-hooks', () => {
    return {
        useBackendQuery: () => {
            return { data: { tasks: false, workflow: true } };
        },
        useBackendMutation: vi.fn(),
    };
});

describe('experimental flags', () => {
    it('exposes evaluated values to feature consumers', () => {
        expect(
            renderHook(() => {
                return useExperimentalFlag('tasks');
            }).result.current,
        ).toBe(false);
        expect(
            renderHook(() => {
                return useExperimentalFlag('workflow');
            }).result.current,
        ).toBe(true);
        expect(
            renderHook(() => {
                return useExperimentalFlags();
            }).result.current.data,
        ).toEqual({ tasks: false, workflow: true });
    });
});
