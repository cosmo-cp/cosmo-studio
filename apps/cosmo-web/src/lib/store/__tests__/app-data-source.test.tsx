import { startMcpOAuth } from '@/lib/store/app-data-source';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('startMcpOAuth', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it('lets the Electron backend open the browser', async () => {
        vi.stubEnv('NEXT_PUBLIC_COSMO_BACKEND', 'electron');
        const open = vi.spyOn(window, 'open');
        const startOAuth = vi.fn().mockResolvedValue(null);
        const api = createMockAppDataSource({ mcpServer: { startOAuth: startOAuth } });

        await startMcpOAuth(api, 'server');

        expect(startOAuth).toHaveBeenCalledWith('server');
        expect(open).not.toHaveBeenCalled();
    });

    it('keeps OAuth idle when the HTTP browser blocks the new tab', async () => {
        vi.stubEnv('NEXT_PUBLIC_COSMO_BACKEND', 'http');
        vi.spyOn(window, 'open').mockReturnValue(null);
        const startOAuth = vi.fn();
        const api = createMockAppDataSource({ mcpServer: { startOAuth: startOAuth } });

        await expect(startMcpOAuth(api, 'server')).rejects.toThrow('Allow pop-ups for Cosmo');
        expect(startOAuth).not.toHaveBeenCalled();
    });

    it('closes the reserved tab if discovery fails', async () => {
        vi.stubEnv('NEXT_PUBLIC_COSMO_BACKEND', 'http');
        const close = vi.fn();
        vi.spyOn(window, 'open').mockReturnValue({
            document: document.implementation.createHTMLDocument(),
            close: close,
        } as unknown as Window);
        const startOAuth = vi.fn().mockRejectedValue(new Error('Discovery failed'));
        const cancelOAuth = vi.fn();
        const api = createMockAppDataSource({
            mcpServer: { startOAuth: startOAuth, cancelOAuth: cancelOAuth },
        });

        await expect(startMcpOAuth(api, 'server')).rejects.toThrow('Discovery failed');
        expect(close).toHaveBeenCalledOnce();
        expect(cancelOAuth).not.toHaveBeenCalled();
    });

    it.each([
        { closed: true, url: 'https://example.com/authorize', error: 'sign-in tab was closed' },
        { closed: false, url: 'http://example.com/authorize', error: 'valid sign-in URL' },
    ])('cancels a pending HTTP sign-in when navigation cannot proceed: $error', async ({ closed, url, error }) => {
        vi.stubEnv('NEXT_PUBLIC_COSMO_BACKEND', 'http');
        const replace = vi.fn();
        vi.spyOn(window, 'open').mockReturnValue({
            closed: closed,
            document: document.implementation.createHTMLDocument(),
            close: vi.fn(),
            location: { replace: replace },
        } as unknown as Window);
        const startOAuth = vi.fn().mockResolvedValue(url);
        const cancelOAuth = vi.fn().mockResolvedValue(undefined);
        const api = createMockAppDataSource({
            mcpServer: { startOAuth: startOAuth, cancelOAuth: cancelOAuth },
        });

        await expect(startMcpOAuth(api, 'server')).rejects.toThrow(error);
        expect(cancelOAuth).toHaveBeenCalledWith('server');
        expect(replace).not.toHaveBeenCalled();
    });
});
