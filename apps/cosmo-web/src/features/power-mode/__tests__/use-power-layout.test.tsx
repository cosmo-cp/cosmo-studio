import { StoreProvider } from '@/app/store-provider';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PowerModeLayoutRequest, PowerModeLayoutResult } from 'core/types/power-mode';
import type { PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { launchLayout } from '../power-layout';
import { usePowerLayout } from '../use-power-layout';

const persist = vi.fn<(request: PowerModeLayoutRequest) => Promise<PowerModeLayoutResult>>();
const appDataSource = createMockAppDataSource({ powerMode: { layout: persist } });

// Exercise the actual SWR cache and mutation through the app provider.
function Wrapper({ children }: PropsWithChildren) {
    return <StoreProvider appDataSource={appDataSource}>{children}</StoreProvider>;
}

afterEach(() => {
    persist.mockReset();
});

describe('Power Mode autosave', () => {
    it('loads the database layout and saves the latest version on exit', async () => {
        const layout = launchLayout(null, null);
        persist.mockResolvedValueOnce({ status: 'loaded', stored: { layout: layout, revision: 4 } });
        persist.mockResolvedValueOnce({ status: 'saved', revision: 5 });
        const { result } = renderHook(usePowerLayout, { wrapper: Wrapper });
        await waitFor(() => {
            return expect(result.current.saveStatus).toBe('Saved');
        });
        expect(result.current.layout).toEqual(layout);
        act(() => {
            return result.current.update((previous) => {
                return { ...previous, preset: 'vertical' };
            });
        });
        expect(persist).toHaveBeenCalledTimes(1);
        await act(async () => {
            await result.current.save();
        });
        expect(persist).toHaveBeenLastCalledWith({
            action: 'save',
            revision: 4,
            layout: { ...layout, preset: 'vertical' },
        });
        expect(result.current.saveStatus).toBe('Saved');
    });

    it('discards an unsaved edit when the renderer remounts', async () => {
        const layout = launchLayout(null, null);
        persist.mockResolvedValue({ status: 'loaded', stored: { layout: layout, revision: 4 } });
        const first = renderHook(usePowerLayout, { wrapper: Wrapper });
        await waitFor(() => {
            return expect(first.result.current.saveStatus).toBe('Saved');
        });
        act(() => {
            first.result.current.update((previous) => {
                return { ...previous, preset: 'vertical' };
            });
        });
        first.unmount();

        const second = renderHook(usePowerLayout, { wrapper: Wrapper });
        await waitFor(() => {
            return expect(second.result.current.layout).toEqual(layout);
        });
        expect(persist.mock.calls).toEqual([[{ action: 'get' }], [{ action: 'get' }]]);
    });

    it('retries a failed layout load without creating a replacement', async () => {
        const layout = launchLayout(null, null);
        persist.mockResolvedValueOnce({ status: 'error' });
        persist.mockResolvedValueOnce({ status: 'loaded', stored: { layout: layout, revision: 4 } });
        const { result } = renderHook(usePowerLayout, { wrapper: Wrapper });
        await waitFor(() => {
            return expect(result.current.loadError).toBeTruthy();
        });
        expect(result.current.layout).toBeNull();
        await act(async () => {
            await result.current.refetch();
        });
        expect(result.current.layout).toEqual(layout);
        expect(persist.mock.calls).toEqual([[{ action: 'get' }], [{ action: 'get' }]]);
    });

    it('waits for a decision before retrying a revision conflict', async () => {
        const saved = launchLayout(null, null);
        const stored = { layout: saved, revision: 6 };
        persist.mockResolvedValueOnce({ status: 'loaded', stored: { layout: saved, revision: 5 } });
        persist.mockResolvedValueOnce({ status: 'conflict', stored: stored });
        persist.mockResolvedValueOnce({ status: 'saved', revision: 7 });
        const { result } = renderHook(usePowerLayout, { wrapper: Wrapper });
        await waitFor(() => {
            return expect(result.current.saveStatus).toBe('Saved');
        });
        act(() => {
            result.current.update((previous) => {
                return { ...previous, preset: 'grid' };
            });
        });
        await act(async () => {
            await result.current.save();
        });
        expect(result.current.conflict).toEqual(stored);
        await act(async () => {
            await result.current.save();
        });
        expect(persist).toHaveBeenCalledTimes(2);
        act(() => {
            result.current.resolveConflict(true);
        });
        await waitFor(() => {
            return expect(result.current.saveStatus).toBe('Saved');
        });
        expect(persist).toHaveBeenLastCalledWith({
            action: 'save',
            layout: { ...saved, preset: 'grid' },
            revision: 6,
        });
    });
});
