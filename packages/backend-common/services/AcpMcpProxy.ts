/**
 * Exposes Cosmo-managed Model Context Protocol (MCP) tools to an Agent Client
 * Protocol (ACP) agent over Streamable HTTP. The agent gets a tokenized loopback
 * URL for each proxied server. The proxy forwards tool requests through Cosmo's
 * existing MCP client and closes when the ACP provider is cleaned up.
 *
 * Cosmo uses this proxy in two cases:
 *
 * - Explicit tool selection. A direct MCP connection exposes the upstream
 *   server's full tool list. The proxy filters `tools/list` and checks the same
 *   allowlist on `tools/call` so the agent cannot invoke a deselected tool by name.
 * - Signed-in HTTP servers. A direct connection would need its own upstream
 *   authentication. The proxy reuses the client authenticated with Cosmo's
 *   OAuth grant, keeping upstream credentials in Cosmo. All upstream tools
 *   remain available when there is no explicit selection.
 *
 * The ACP runtime passes other eligible servers directly in the session
 * configuration. Proxied servers require the agent to support HTTP MCP.
 */
import { randomBytes } from 'node:crypto';
import { createServer, type Server as HttpServer } from 'node:http';
// biome-ignore lint/correctness/noUnresolvedImports: The SDK exposes this path through conditional package exports.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
// biome-ignore lint/correctness/noUnresolvedImports: The SDK exposes this path through conditional package exports.
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
// biome-ignore lint/correctness/noUnresolvedImports: The SDK exposes this path through conditional package exports.
import { CallToolRequestSchema, ListToolsRequestSchema, McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { taskClient, type DraftHandler } from './ChatTask';
import { TASK_COMPLETION_SERVER_ID, taskCompletionClient, type TaskCompletionHandler } from './TaskCompletion';
import type { McpClientManager } from 'core/services/McpClientManager';

export async function startAcpMcpProxy(
    manager: McpClientManager,
    selections: { serverId: string; name: string }[],
    unrestrictedServerIds: ReadonlySet<string> = new Set(),
    draft?: DraftHandler,
    completeTask?: TaskCompletionHandler,
): Promise<{
    urlForServer: (serverId: string) => string;
    close: () => void;
}> {
    const token = randomBytes(32).toString('hex');
    const allowed = new Map<string, Set<string>>();
    for (const { serverId, name } of selections) {
        const names = allowed.get(serverId) ?? new Set<string>();
        names.add(name);
        allowed.set(serverId, names);
    }
    const httpServer: HttpServer = createServer(async (request, response) => {
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        const parts = url.pathname.split('/');
        let serverId = '';
        try {
            serverId = parts.length === 3 && parts[1] === token ? decodeURIComponent(parts[2]) : '';
        } catch {
            response.writeHead(400).end();
            return;
        }
        const names = allowed.get(serverId);
        const builtin = serverId === 'cosmo-task' && draft;
        const completion = serverId === TASK_COMPLETION_SERVER_ID && completeTask;
        const client = builtin
            ? taskClient(builtin)
            : completion
              ? taskCompletionClient(completion)
              : manager.getClient(serverId);
        if (
            (!builtin && !completion && !names && !unrestrictedServerIds.has(serverId)) ||
            !client ||
            request.method !== 'POST'
        ) {
            response.writeHead(404).end();
            return;
        }
        const server = new Server({ name: 'cosmo-mcp-filter', version: '1.0.0' }, { capabilities: { tools: {} } });
        server.setRequestHandler(ListToolsRequestSchema, async (req) => {
            const result = await client.listTools({ params: req.params });
            if (!names) return result;
            return {
                ...result,
                tools: result.tools.filter((tool) => {
                    return names.has(tool.name);
                }),
            };
        });
        server.setRequestHandler(CallToolRequestSchema, async (req) => {
            if (names && !names.has(req.params.name))
                throw new McpError(ErrorCode.InvalidParams, 'Tool is not selected');
            return await client.callTool({ name: req.params.name, arguments: req.params.arguments });
        });
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        try {
            await server.connect(transport);
            await transport.handleRequest(request, response);
            response.on('close', () => {
                void server.close();
            });
        } catch {
            if (!response.headersSent) response.writeHead(500).end();
            void server.close();
        }
    });
    await new Promise<void>((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(0, '127.0.0.1', () => {
            return resolve();
        });
    });
    const address = httpServer.address();
    if (!address || typeof address === 'string') throw new Error('Failed to start MCP proxy');
    return {
        urlForServer: (serverId) => {
            return `http://127.0.0.1:${address.port}/${token}/${encodeURIComponent(serverId)}`;
        },
        close: () => {
            httpServer.close();
            httpServer.closeAllConnections();
        },
    };
}
