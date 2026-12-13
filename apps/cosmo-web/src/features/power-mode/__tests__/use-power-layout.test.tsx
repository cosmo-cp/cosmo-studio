import { act, renderHook, waitFor } from '@testing-library/react';
import type { PowerModeLayoutRequest, PowerModeLayoutResult } from 'core/types/power-mode';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAYOUT_KEY, launchLayout } from '../power-layout';
import { usePowerLayout } from '../use-power-layout';

const persist = vi.hoisted(() => {
    return vi.fn<(request: PowerModeLayoutRequest) => Promise<PowerModeLayoutResult>>();
});
vi.mock('@/lib/store/hooks', () => {
    return {
        useAppDataSource: () => {
            return { powerMode: { layout: persist } };
        },
    };
});

afterEach(() => {
    persist.mockReset();
    localStorage.clear();
});

describe('Power Mode autosave', () => {
    it('caches edits immediately and saves the latest version on exit', async () => {
        const layout = launchLayout(null, null);
        persist.mockResolvedValueOnce({ status: 'loaded', profile: 'one', stored: { layout: layout, revision: 4 } });
        persist.mockResolvedValueOnce({ status: 'saved', revision: 5 });
        const { result } = renderHook(usePowerLayout);
        await waitFor(() => {
            return expect(result.current.saveStatus).toBe('Saved');
        });
        act(() => {
            return result.current.update((previous) => {
                return { ...previous, preset: 'vertical' };
            });
        });
        const key = `${LAYOUT_KEY}:one`;
        expect(JSON.parse(localStorage.getItem(key) ?? '{}')).toMatchObject({
            revision: 4,
            layout: { preset: 'vertical' },
        });
        await act(async () => {
            await result.current.save();
        });
        expect(persist).toHaveBeenLastCalledWith({
            action: 'save',
            revision: 4,
            layout: { ...layout, preset: 'vertical' },
        });
        expect(localStorage.getItem(key)).toBeNull();
    });

    it('recovers a pending edit and waits for the user to resolve a revision conflict', async () => {
        const saved = launchLayout(null, null);
        const pending = { layout: { ...saved, preset: 'grid' as const }, revision: 5 };
        localStorage.setItem(`${LAYOUT_KEY}:one`, JSON.stringify(pending));
        const stored = { layout: saved, revision: 6 };
        persist.mockResolvedValueOnce({ status: 'loaded', profile: 'one', stored: stored });
        persist.mockResolvedValueOnce({ status: 'saved', revision: 7 });
        const { result } = renderHook(usePowerLayout);
        await waitFor(() => {
            return expect(result.current.conflict).toEqual(stored);
        });
        await act(async () => {
            await result.current.save();
        });
        expect(persist).toHaveBeenCalledTimes(1);
        await act(async () => {
            result.current.resolveConflict(true);
        });
        expect(persist).toHaveBeenLastCalledWith({ action: 'save', layout: pending.layout, revision: 6 });
        expect(result.current.saveStatus).toBe('Saved');
    });
});
