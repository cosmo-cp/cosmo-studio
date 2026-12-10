import { createHash } from 'node:crypto';
import type { HttpTransportConfig, McpServer } from '../dto';

export interface McpOAuthTarget {
    url: string;
    clientId?: string;
    binding: string;
}

export interface McpOAuthChallenge {
    resourceMetadataUrl?: URL;
    scope?: string;
    stepUp: boolean;
}

// Keep explicitly supplied Authorization headers in control of the connection.
export function getMcpOAuthTarget(server: McpServer): McpOAuthTarget | undefined {
    if (server.transportType !== 'http') return;

    const config = server.config as HttpTransportConfig;
    if (
        Object.keys(config.headers ?? {}).some((name) => {
            return name.toLowerCase() === 'authorization';
        })
    )
        return;

    try {
        const url = new URL(config.url);
        const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
        if (
            url.username ||
            url.password ||
            url.hash ||
            (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
        ) {
            return;
        }
        const clientId =
            typeof config.oauth?.clientId === 'string' ? config.oauth.clientId.trim() || undefined : undefined;
        return {
            url: url.href,
            clientId: clientId,
            binding: createHash('sha256')
                .update(JSON.stringify([url.href, clientId]))
                .digest('hex'),
        };
    } catch {
        return;
    }
}

// Only act on Bearer challenges from the configured MCP endpoint.
export function readMcpOAuthChallenge(response: Response): McpOAuthChallenge | undefined {
    const header = response.headers.get('www-authenticate');
    if (!header) return response.status === 401 ? { stepUp: false } : undefined;
    if (!/^Bearer(?:\s|$)/i.test(header)) return;

    const stepUp =
        response.status === 403 &&
        /(?:\s|,)error\s*=\s*(?:"insufficient_scope"|insufficient_scope)(?:\s|,|$)/i.test(header);
    if (response.status !== 401 && !stepUp) return;

    const resourceMetadata = header.match(/(?:\s|,)resource_metadata\s*=\s*"([^"]+)"/i)?.[1];
    let resourceMetadataUrl: URL | undefined;
    if (resourceMetadata) {
        try {
            resourceMetadataUrl = new URL(resourceMetadata);
        } catch {
            return;
        }
    }
    return {
        resourceMetadataUrl: resourceMetadataUrl,
        scope: header.match(/(?:\s|,)scope\s*=\s*"([^"]+)"/i)?.[1],
        stepUp: stepUp,
    };
}
