import { parse, stringify } from 'superjson';

type RpcEnvelope<T> = { ok: true; result: T } | { ok: false; error: { code: string; message: string } };

const apiBase = process.env.NEXT_PUBLIC_COSMO_API_BASE ?? '/api';

function buildRpcUrl(group: string, handler: string): string {
    const base = apiBase.endsWith('/') ? apiBase.slice(0, -1) : apiBase;
    return `${base}/rpc/${group}/${handler}`;
}

let cachedHttpSessionId: string | null = null;

/**
 * Returns an ephemeral per-tab caller identity sent as x-cosmo-session on local HTTP requests.
 */
export function getHttpSessionId(): string {
    if (!cachedHttpSessionId) {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
            cachedHttpSessionId = crypto.randomUUID();
        } else {
            cachedHttpSessionId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        }
    }
    return cachedHttpSessionId;
}

export async function callRpc<T>(group: string, handler: string, args: unknown[]): Promise<T> {
    const response = await fetch(buildRpcUrl(group, handler), {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'x-cosmo-session': getHttpSessionId(),
        },
        body: stringify({ args: args }),
    });
    const envelope = parse<RpcEnvelope<T>>(await response.text());
    if (envelope.ok === false) {
        throw new Error(envelope.error.message || 'HTTP RPC request failed.');
    }
    if (!response.ok) {
        throw new Error(response.statusText || 'HTTP RPC request failed.');
    }
    return envelope.result;
}
