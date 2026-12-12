import { POWER_MODE_LAYOUT_CHANNEL, type PowerModeLayoutResult } from 'contracts/desktop-api';
import type { PowerModeLayoutRepository } from 'core/repositories/PowerModeLayoutRepository';
import { powerModeLayoutSchema } from 'core/types/power-mode';
import type { BrowserWindow } from 'electron';
import { z } from 'zod';
import { logger } from '../logger';
import { isFileRequestSender } from './local-file';

const argsSchema = z.tuple([
    z.discriminatedUnion('action', [
        z.strictObject({ action: z.literal('get') }),
        z.strictObject({
            action: z.literal('save'),
            layout: powerModeLayoutSchema,
            revision: z.int().min(0).max(2_147_483_646),
        }),
    ]),
]);

// Expose only the profile's Power Mode layout to its owning renderer.
export function registerPowerModeLayoutHandler(
    window: BrowserWindow,
    rendererUrl: string,
    profile: string,
    layouts: PowerModeLayoutRepository,
) {
    const renderer = new URL(rendererUrl);
    window.webContents.ipc.handle(
        POWER_MODE_LAYOUT_CHANNEL,
        async (event, ...args: unknown[]): Promise<PowerModeLayoutResult> => {
            if (!isFileRequestSender(window, renderer, event)) return { status: 'error' };
            const parsed = argsSchema.safeParse(args);
            if (!parsed.success) return { status: 'error' };
            const [request] = parsed.data;
            try {
                if (request.action === 'get')
                    return { status: 'loaded', profile: profile, stored: await layouts.get() };
                const revision = await layouts.save(request.layout, request.revision);
                return revision === undefined
                    ? { status: 'conflict', stored: await layouts.get() }
                    : { status: 'saved', revision: revision };
            } catch {
                logger.warn('Power Mode layout persistence failed', { action: request.action });
                return { status: 'error' };
            }
        },
    );
}
