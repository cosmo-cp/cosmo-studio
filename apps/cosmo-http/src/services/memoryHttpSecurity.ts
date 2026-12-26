import type { Request } from 'express';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/**
 * Verifies same-origin/loopback requests for sensitive Workspace Memory HTTP operations.
 * Rejects cross-origin browser requests while allowing direct loopback callers without an Origin header.
 */
export function isAllowedMemoryHttpRequest(request: Request): boolean {
    const hostHeader = request.headers.host;
    if (!hostHeader || typeof hostHeader !== 'string') {
        return false;
    }

    const originHeader = request.headers.origin;
    if (originHeader && typeof originHeader === 'string') {
        try {
            const originUrl = new URL(originHeader);
            if (originUrl.host === hostHeader) {
                return true;
            }
            // In local development, frontend on localhost:3000/3001 may call backend on 127.0.0.1:4000.
            if (process.env.NODE_ENV !== 'production' && LOCAL_HOSTS.has(originUrl.hostname)) {
                return true;
            }
            return false;
        } catch {
            return false;
        }
    }

    const hostname = hostHeader.startsWith('[')
        ? hostHeader.slice(0, hostHeader.indexOf(']') + 1)
        : hostHeader.split(':')[0];
    return LOCAL_HOSTS.has(hostname.toLowerCase());
}

/**
 * Resolves a stable caller session identifier for HTTP review-handle binding.
 */
export function resolveHttpCallerId(request: Request): string {
    const header = request?.headers?.['x-cosmo-session'];
    if (typeof header === 'string' && header.trim().length > 0 && header.length <= 128) {
        return `http-session-${header.trim()}`;
    }
    return 'http-local-default';
}
