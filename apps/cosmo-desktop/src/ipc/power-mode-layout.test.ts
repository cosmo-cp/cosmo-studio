import { POWER_MODE_LAYOUT_CHANNEL } from 'contracts/desktop-api';
import type { PowerModeLayout } from 'core/types/power-mode';
import type { PowerModeLayoutRepository } from 'core/repositories/PowerModeLayoutRepository';
import type { BrowserWindow } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { registerPowerModeLayoutHandler } from './power-mode-layout';

const renderer = 'app://bundle/power-mode/';
const slot = 'ca432b82-7e21-4ccc-8c49-127672919489';
const layout: PowerModeLayout = {
    version: 1,
    activeId: slot,
    panels: [{ id: slot, chatId: null }],
    preset: 'horizontal',
};

describe('desktop Power Mode layout capability', () => {
    it('validates the sender and payload and returns revision conflicts to the renderer', async () => {
        const mainFrame = { url: renderer };
        const handle = vi.fn();
        const window = { webContents: { mainFrame: mainFrame, ipc: { handle: handle } } };
        const repository = { get: vi.fn().mockResolvedValue({ layout: layout, revision: 3 }), save: vi.fn() };
        registerPowerModeLayoutHandler(
            window as unknown as BrowserWindow,
            renderer,
            'test',
            repository as unknown as PowerModeLayoutRepository,
        );
        expect(handle).toHaveBeenCalledExactlyOnceWith(POWER_MODE_LAYOUT_CHANNEL, expect.any(Function));
        const invoke = handle.mock.calls[0][1];
        await expect(invoke({ senderFrame: { url: renderer } }, { action: 'get' })).resolves.toEqual({
            status: 'error',
        });
        await expect(
            invoke(
                { senderFrame: mainFrame },
                { action: 'save', revision: 2, layout: { ...layout, content: 'unexpected' } },
            ),
        ).resolves.toEqual({ status: 'error' });
        expect(repository.save).not.toHaveBeenCalled();
        await expect(invoke({ senderFrame: mainFrame }, { action: 'get' })).resolves.toEqual({
            status: 'loaded',
            profile: 'test',
            stored: { layout: layout, revision: 3 },
        });
        await expect(
            invoke({ senderFrame: mainFrame }, { action: 'save', revision: 2, layout: layout }),
        ).resolves.toEqual({ status: 'conflict', stored: { layout: layout, revision: 3 } });
        await expect(
            invoke({ senderFrame: mainFrame }, { action: 'save', revision: 3, layout: layout }),
        ).resolves.toEqual({ status: 'conflict', stored: { layout: layout, revision: 3 } });
        repository.save.mockResolvedValue(4);
        await expect(
            invoke({ senderFrame: mainFrame }, { action: 'save', revision: 3, layout: layout }),
        ).resolves.toEqual({ status: 'saved', revision: 4 });
    });
});
