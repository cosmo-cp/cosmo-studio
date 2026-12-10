import { httpApi, type CosmoApi } from 'contracts/api';
import type { DesktopApi } from 'contracts/desktop-api';

export type AppDataSource = CosmoApi & Partial<DesktopApi>;

// The build target decides whether desktop or the current browser opens OAuth consent.
function usesHttpBackend(): boolean {
    return process.env.NEXT_PUBLIC_COSMO_BACKEND === 'http';
}

// Resolve the active backend once so feature hooks do not branch per call site.
export function resolveAppDataSource(): AppDataSource {
    if (typeof window === 'undefined') {
        return httpApi;
    }

    if (usesHttpBackend()) {
        return httpApi;
    }

    return window.api;
}

// Reserve the browser tab on the click, before server discovery can consume the user gesture.
export async function startMcpOAuth(api: AppDataSource, serverId: string): Promise<void> {
    if (!usesHttpBackend()) {
        await api.mcpServer.startOAuth(serverId);
        return;
    }

    const tab = window.open('', '_blank');
    if (!tab) throw new Error('Allow pop-ups for Cosmo, then try signing in again.');

    let started = false;
    try {
        tab.opener = null;
        const referrerPolicy = tab.document.createElement('meta');
        referrerPolicy.name = 'referrer';
        referrerPolicy.content = 'no-referrer';
        tab.document.head.append(referrerPolicy);
        tab.document.title = 'MCP sign-in';
        tab.document.body.textContent = 'Opening sign-in page…';

        const authorizationUrl = await api.mcpServer.startOAuth(serverId);
        started = true;
        if (tab.closed) throw new Error('The sign-in tab was closed. Try signing in again.');

        const url = new URL(authorizationUrl ?? 'about:blank');
        if (url.protocol !== 'https:' || url.username || url.password) {
            throw new Error('The MCP server did not provide a valid sign-in URL.');
        }
        tab.location.replace(url.href);
    } catch (error) {
        tab.close();
        if (started) {
            await api.mcpServer.cancelOAuth(serverId).catch((): void => {
                return;
            });
        }
        throw error;
    }
}
