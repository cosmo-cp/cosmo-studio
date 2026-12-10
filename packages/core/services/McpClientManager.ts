import { createMCPClient, type MCPClient, type MCPTransport } from '@ai-sdk/mcp';
import type { ToolSet } from 'ai';
import { inject, injectable } from 'inversify';
import type {
    HttpTransportConfig,
    McpConnectionStatus,
    McpServer,
    McpToolDefinition,
    SseTransportConfig,
    StdioTransportConfig,
} from '../dto';
import { getCoreLogger } from '../platform/CoreLogger';
import { CORETYPES } from '../types/types';
import { getMcpOAuthTarget, type McpOAuthChallenge, readMcpOAuthChallenge } from './mcp-oauth-http';
import { McpOAuthService } from './McpOAuthService';
import { McpServerService } from './McpServerService';

interface McpClientInstance {
    client: MCPClient;
    serverId: string;
    toolApprovals: Record<string, boolean>;
}

@injectable()
export class McpClientManager {
    private clients: Map<string, McpClientInstance> = new Map();
    private readonly connections = new Map<string, AbortController>();
    private readonly connecting = new Map<string, Promise<void>>();
    private readonly status = new Map<string, McpConnectionStatus>();
    private readonly challenges = new Map<string, { binding: string; challenge: McpOAuthChallenge }>();

    constructor(
        @inject(CORETYPES.McpServerService) private mcpServerService: McpServerService,
        @inject(CORETYPES.McpOAuthService) private readonly oauth: McpOAuthService,
    ) {}

    /**
     * Initialize all enabled MCP clients
     */
    public async initializeClients(): Promise<void> {
        const enabledServers = await this.mcpServerService.getAllEnabled();

        for (const server of enabledServers) {
            try {
                await this.createClient(server.id);
            } catch {
                getCoreLogger().error(`Could not initialize MCP server ${server.id}.`);
            }
        }
    }

    /**
     * Coalesce concurrent connection attempts and discard a connection superseded by an edit.
     */
    public async createClient(serverId: string): Promise<void> {
        // Check if client already exists
        if (this.clients.has(serverId)) {
            return;
        }

        const existing = this.connecting.get(serverId);
        if (existing) return existing;
        const connection = new AbortController();
        this.connections.set(serverId, connection);
        const attempt = this.connect(serverId, connection.signal).finally(() => {
            if (this.connecting.get(serverId) === attempt) this.connecting.delete(serverId);
            if (this.connections.get(serverId) === connection && !this.clients.has(serverId)) {
                this.connections.delete(serverId);
            }
        });
        this.connecting.set(serverId, attempt);
        return attempt;
    }

    // Use the same connection lifecycle for HTTP, SSE, and local servers.
    private async connect(serverId: string, signal: AbortSignal): Promise<void> {
        const server = await this.mcpServerService.getById(serverId);
        if (!server) {
            throw new Error(`MCP server with ID ${serverId} not found.`);
        }

        if (!server.enabled) {
            throw new Error(`MCP server ${server.name} is disabled.`);
        }
        signal.throwIfAborted();

        let client;

        switch (server.transportType) {
            case 'sse': {
                const config = server.config as SseTransportConfig;
                client = await createMCPClient({
                    transport: {
                        type: 'sse',
                        url: config.url,
                        headers: config.headers,
                    },
                });
                break;
            }
            case 'http': {
                client = await this.connectHttp(server, signal);
                break;
            }
            case 'stdio': {
                const config = server.config as StdioTransportConfig;
                // biome-ignore lint/style/noCommonJs: This dependency requires runtime loading.
                const { Experimental_StdioMCPTransport } = require('@ai-sdk/mcp/mcp-stdio') as {
                    Experimental_StdioMCPTransport: new (options: {
                        command: string;
                        args?: string[];
                        env?: Record<string, string>;
                        cwd?: string;
                    }) => unknown;
                };
                const stdioTransport = new Experimental_StdioMCPTransport({
                    command: config.command,
                    args: config.args,
                    env: config.env,
                    cwd: config.cwd,
                }) as unknown as MCPTransport;
                client = await createMCPClient({
                    transport: stdioTransport,
                });
                break;
            }
            default:
                throw new Error(`Unsupported transport type: ${server.transportType}`);
        }

        if (signal.aborted) {
            await client.close();
            return;
        }
        this.clients.set(serverId, {
            client: client,
            serverId: server.id,
            toolApprovals: (server.toolApprovals as Record<string, boolean>) ?? {},
        });
    }

    // Discover OAuth only when the remote endpoint returns a Bearer challenge.
    private async connectHttp(server: McpServer, signal: AbortSignal): Promise<MCPClient> {
        const config = server.config as HttpTransportConfig;
        const target = getMcpOAuthTarget(server);
        let signedIn = false;
        try {
            const authProvider = target ? await this.oauth.restore(server.id, target, signal) : undefined;
            signedIn = Boolean(authProvider);
            const client = await createMCPClient({
                transport: {
                    type: 'http',
                    url: config.url,
                    headers: config.headers,
                    ...(authProvider ? { authProvider: authProvider } : {}),
                    ...(target
                        ? {
                              fetch: async (input, init) => {
                                  const response = await fetch(input, init);
                                  if (!signal.aborted && String(input) === target.url && init?.method === 'POST') {
                                      const challenge = readMcpOAuthChallenge(response);
                                      if (challenge) {
                                          this.challenges.set(server.id, {
                                              binding: target.binding,
                                              challenge: challenge,
                                          });
                                          this.status.set(server.id, { state: 'sign-in-required', signedIn: signedIn });
                                      } else if (
                                          response.ok &&
                                          !this.challenges.get(server.id)?.challenge.stepUp &&
                                          this.status.get(server.id)?.state === 'sign-in-required'
                                      ) {
                                          this.challenges.delete(server.id);
                                          this.status.set(server.id, { state: 'connected', signedIn: signedIn });
                                      }
                                  }
                                  return response;
                              },
                          }
                        : {}),
                },
            });
            if (!signal.aborted) {
                this.challenges.delete(server.id);
                this.status.set(server.id, { state: 'connected', signedIn: signedIn });
            }
            return client;
        } catch {
            const needsSignIn = this.status.get(server.id)?.state === 'sign-in-required';
            const message = needsSignIn ? 'MCP sign-in is required.' : 'Could not connect to the MCP server.';
            if (!signal.aborted && !needsSignIn)
                this.status.set(server.id, { state: 'error', signedIn: signedIn, message: message });
            throw new Error(message);
        }
    }

    // Present connection failures independently of the number of tools advertised.
    public getConnectionStatus(serverId: string): McpConnectionStatus {
        return (
            this.status.get(serverId) ?? {
                state: this.clients.has(serverId) ? 'connected' : 'disconnected',
                signedIn: false,
            }
        );
    }

    // Give the user a consent URL only after an explicit action for the challenged server.
    public async startOAuth(serverId: string): Promise<string> {
        const server = await this.mcpServerService.getById(serverId);
        const target = server?.enabled ? getMcpOAuthTarget(server) : undefined;
        const observed = this.challenges.get(serverId);
        const previous = this.getConnectionStatus(serverId);
        if (!target || !observed || observed.binding !== target.binding || previous.state !== 'sign-in-required') {
            throw new Error('Reconnect to the MCP server to check whether sign-in is required.');
        }

        this.status.set(serverId, { state: 'signing-in', signedIn: previous.signedIn });
        try {
            return await this.oauth.start({
                serverId: serverId,
                target: target,
                challenge: observed.challenge,
                isCurrent: async () => {
                    const current = await this.mcpServerService.getById(serverId);
                    return Boolean(current?.enabled && getMcpOAuthTarget(current)?.binding === target.binding);
                },
                beforeSave: () => {
                    return this.closeConnection(serverId);
                },
                onComplete: async (message) => {
                    if (message) {
                        this.status.set(serverId, { ...previous, message: message });
                        return;
                    }
                    await this.createClient(serverId).catch((): void => {
                        return undefined;
                    });
                },
            });
        } catch (error) {
            if (this.status.get(serverId)?.state === 'signing-in') this.status.set(serverId, previous);
            throw error;
        }
    }

    // Allow the user to abandon browser consent and start again.
    public cancelOAuth(serverId: string): void {
        this.oauth.cancel(serverId);
        const current = this.getConnectionStatus(serverId);
        if (current.state === 'signing-in') this.status.set(serverId, { ...current, state: 'sign-in-required' });
    }

    // Close the authenticated transport before forgetting its credentials.
    public async signOutOAuth(serverId: string): Promise<void> {
        await this.removeClient(serverId);
        await this.oauth.forget(serverId);
        await this.createClient(serverId).catch((): void => {
            return undefined;
        });
    }

    /**
     * Get a client by server ID
     */
    public getClient(serverId: string): MCPClient | undefined {
        return this.clients.get(serverId)?.client;
    }

    /**
     * Get all active clients
     */
    public getAllClients(): MCPClient[] {
        return Array.from(this.clients.values()).map((instance) => {
            return instance.client;
        });
    }

    /**
     * Get all tools from all active clients, applying per-tool needsApproval settings
     */
    public async getAllTools(
        serverIds?: string[],
        selectedTools?: { serverId: string; name: string }[],
    ): Promise<ToolSet> {
        const allTools: ToolSet = {};

        for (const instance of this.clients.values()) {
            if (serverIds && !serverIds.includes(instance.serverId)) continue;
            try {
                const tools = await this.listClientTools(instance);
                for (const [name, tool] of Object.entries(tools)) {
                    if (
                        selectedTools &&
                        !selectedTools.some((item) => {
                            return item.serverId === instance.serverId && item.name === name;
                        })
                    )
                        continue;
                    const needsApproval = instance.toolApprovals[name] ?? true;
                    allTools[name] = { ...tool, needsApproval: needsApproval };
                }
            } catch {
                getCoreLogger().warn(`Could not load MCP tools for server ${instance.serverId}.`);
            }
        }

        return allTools;
    }

    // Stop in-flight work when a server is disabled, edited, or removed.
    public async removeClient(serverId: string): Promise<void> {
        this.oauth.cancel(serverId);
        this.closeConnection(serverId);
        this.status.delete(serverId);
        this.challenges.delete(serverId);
    }

    // Prevent an old transport from persisting tokens after it has been replaced.
    private closeConnection(serverId: string): void {
        this.connections.get(serverId)?.abort();
        this.connections.delete(serverId);
        this.connecting.delete(serverId);
        const instance = this.clients.get(serverId);
        this.clients.delete(serverId);
        void instance?.client.close?.().catch((): void => {
            return undefined;
        });
    }

    /**
     * Refresh a client (remove and recreate)
     */
    public async refreshClient(serverId: string): Promise<void> {
        await this.removeClient(serverId);
        const server = await this.mcpServerService.getById(serverId);
        if (server) await this.oauth.reconcile(serverId, getMcpOAuthTarget(server)?.binding);
        await this.createClient(serverId);
    }

    /**
     * Clear all clients
     */
    public clearAll(): void {
        for (const serverId of new Set([...this.connections.keys(), ...this.status.keys()])) {
            void this.removeClient(serverId);
        }
    }

    /**
     * Get tools for a specific server (serializable format for IPC)
     */
    public async getToolsForServer(serverId: string): Promise<McpToolDefinition[]> {
        const instance = this.clients.get(serverId);
        if (!instance) {
            return [];
        }

        try {
            const tools = await this.listClientTools(instance);
            return Object.entries(tools).map(([name, tool]) => {
                return {
                    name: name,
                    title: (tool as { title?: string }).title,
                    description: (tool as { description?: string }).description,
                };
            });
        } catch {
            getCoreLogger().warn(`Could not load MCP tools for server ${serverId}.`);
            return [];
        }
    }

    // Record tool discovery failures and recoveries from both settings and chat.
    private async listClientTools(instance: McpClientInstance): Promise<ToolSet> {
        const { serverId } = instance;
        try {
            const tools = await instance.client.tools();
            const current = this.getConnectionStatus(serverId);
            if (this.clients.get(serverId) === instance && current.state === 'error') {
                this.status.set(serverId, { state: 'connected', signedIn: current.signedIn });
            }
            return tools;
        } catch (error) {
            const current = this.getConnectionStatus(serverId);
            if (this.clients.get(serverId) === instance && current.state === 'connected') {
                this.status.set(serverId, {
                    state: 'error',
                    signedIn: current.signedIn,
                    message: 'Could not load tools from the MCP server.',
                });
            }
            throw error;
        }
    }

    /**
     * Get the count of active clients
     */
    public getClientCount(): number {
        return this.clients.size;
    }
}
