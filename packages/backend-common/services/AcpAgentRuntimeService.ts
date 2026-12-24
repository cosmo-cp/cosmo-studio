import * as path from 'path';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import type { ToolSet } from 'ai';
import type {
    AcpAgentRuntimeConfig,
    AcpAgentTestResult,
    AcpThoughtOption,
    HttpTransportConfig,
    McpServer,
    SseTransportConfig,
    StdioTransportConfig,
} from 'core/dto';
import { getCoreLogger } from 'core/platform/CoreLogger';
import { AcpAgentService } from 'core/services/AcpAgentService';
import { ensureAcpNodeRuntime, nodeRuntimeEnv } from 'core/services/AcpNodeRuntime';
import { McpClientManager } from 'core/services/McpClientManager';
import { McpServerService } from 'core/services/McpServerService';
import { CORETYPES } from 'core/types/types';
import { inject, injectable } from 'inversify';
import type { DraftHandler } from './ChatTask';
import { TASK_COMPLETION_SERVER_ID, TASK_COMPLETION_SERVER_NAME, type TaskCompletionHandler } from './TaskCompletion';
import { startAcpMcpProxy } from './AcpMcpProxy';
import { isPathOverlapping } from './WorkspaceExecutionLockService';

interface ACPProvider {
    taskLease?: { handler?: DraftHandler; completionHandler?: TaskCompletionHandler };
    languageModel(modelId?: string, modeId?: string): LanguageModelV3;
    initSession(tools?: unknown): Promise<Record<string, unknown>>;
    authenticate(methodId?: string): Promise<void>;
    getConfigOptions?(category?: string): unknown[];
    setConfigOption?(id: string, value: string): Promise<unknown>;
    setModel?(modelId: string): Promise<void>;
    cleanup(): void;
    readonly tools?: ToolSet;
}

type ACPMcpServer =
    | { name: string; command: string; args: string[]; env: { name: string; value: string }[]; cwd?: string }
    | { name: string; type: 'http' | 'sse'; url: string; headers: { name: string; value: string }[] };

interface ACPProviderSettings {
    command: string;
    persistSession?: boolean;
    args?: string[];
    env?: Record<string, string>;
    authMethodId?: string;
    session: {
        cwd: string;
        mcpServers?: ACPMcpServer[];
    };
}

// The package ships types under conditional exports that this CommonJS ts-node setup does not resolve.
// biome-ignore lint/style/noCommonJs: This dependency requires runtime loading.
const { createACPProvider } = require('@mcpc-tech/acp-ai-provider') as {
    createACPProvider: (config: ACPProviderSettings) => ACPProvider;
};

interface IdleProvider {
    provider: ACPProvider;
    timer: ReturnType<typeof setTimeout>;
}

const IDLE_TIMEOUT_MS = 5 * 60 * 1000;

@injectable()
export class AcpAgentRuntimeService {
    private readonly idleProviders = new Map<string, IdleProvider[]>();
    private readonly activeProviders = new Map<string, Set<ACPProvider>>();
    private readonly generations = new Map<string, number>();
    private readonly providerCwds = new WeakMap<ACPProvider, string>();
    constructor(
        @inject(CORETYPES.AcpAgentService)
        private readonly acpAgentService: AcpAgentService,
        @inject(CORETYPES.McpServerService)
        private readonly mcpServerService: McpServerService,
        @inject(CORETYPES.McpClientManager) private readonly mcpClientManager: McpClientManager,
    ) {}

    // Leases an initialized process exclusively until the caller releases it.
    // Report the exact directory selected for this leased ACP session.
    public getWorkingDirectory(provider: ACPProvider): string | undefined {
        return this.providerCwds.get(provider);
    }

    public async createProvider(
        agentId: string,
        cwdOverride?: string | null,
        conversationId?: string,
        mcpServerIds?: string[] | null,
        selectedTools?: { serverId: string; name: string }[],
        draft?: DraftHandler,
        taskCompletion?: TaskCompletionHandler,
    ): Promise<ACPProvider> {
        const generation = this.generations.get(agentId) ?? 0;
        const agent = await this.acpAgentService.getRuntimeConfig(agentId);
        if (!agent.enabled) {
            throw new Error(`ACP agent ${agent.name} is disabled.`);
        }
        const cwd = (cwdOverride?.trim() || agent.defaultCwd || '').trim();
        if (!cwd) {
            throw new Error(`ACP agent ${agent.name} requires a workspace directory.`);
        }

        const useNodeRuntime = agent.command === 'npx';
        const runtime = useNodeRuntime ? await ensureAcpNodeRuntime() : undefined;
        const servers = this.normalizeMcpServerNames(await this.resolveMcpServers(agent, mcpServerIds));
        const { availableServers, proxiedServerIds } = this.selectMcpServersForSession(servers, selectedTools);
        const permitted = selectedTools?.filter((tool) => {
            return availableServers.some((server) => {
                return server.id === tool.serverId;
            });
        });
        const settings: ACPProviderSettings = {
            command: runtime?.node ?? agent.command,
            persistSession: true,
            args: runtime ? [runtime.npx, ...agent.args] : agent.args,
            env: runtime ? nodeRuntimeEnv(runtime, agent.env) : agent.env,
            authMethodId: agent.authMethodId ?? undefined,
            session: {
                cwd: cwd,
                mcpServers: availableServers.map((server) => {
                    return this.mapMcpServer(server);
                }),
            },
        };
        // A conversation owns its session history; concurrent turns get separate processes.
        const key = JSON.stringify([
            agentId,
            conversationId ?? null,
            settings,
            permitted,
            [...proxiedServerIds],
            Boolean(draft),
            Boolean(taskCompletion),
        ]);
        if ((this.generations.get(agentId) ?? 0) !== generation) {
            throw new Error('ACP agent was removed while starting.');
        }
        const idle = this.idleProviders.get(key);
        const entry = idle?.pop();
        if (idle?.length === 0) this.idleProviders.delete(key);
        if (entry) clearTimeout(entry.timer);

        let provider: ACPProvider;
        let active: Set<ACPProvider>;
        let remaining = availableServers;
        let enableDraft =
            Boolean(draft) &&
            !remaining.some((server) => {
                return server.name === 'cosmo_tasks';
            });
        const enableCompletion =
            Boolean(taskCompletion) &&
            !remaining.some((server) => {
                return server.name === TASK_COMPLETION_SERVER_NAME;
            });
        while (true) {
            provider =
                entry?.provider ??
                (await this.startProvider(
                    settings,
                    remaining,
                    proxiedServerIds,
                    permitted,
                    enableDraft,
                    enableCompletion,
                ));
            if ((this.generations.get(agentId) ?? 0) !== generation) {
                provider.cleanup();
                throw new Error('ACP agent was removed while starting.');
            }
            this.providerCwds.set(provider, cwd);
            active = this.activeProviders.get(agentId) ?? new Set<ACPProvider>();
            active.add(provider);
            this.activeProviders.set(agentId, active);
            try {
                await provider.initSession();
                if (!active.has(provider)) throw new Error('ACP agent session was stopped while starting.');
                break;
            } catch (error) {
                const wasActive = active.delete(provider);
                if (wasActive) provider.cleanup();
                if (active.size === 0 && this.activeProviders.get(agentId) === active) {
                    this.activeProviders.delete(agentId);
                }
                // Retry session initialization only, before a prompt can make changes.
                const failedName =
                    error instanceof Error
                        ? /MCP server ['"]([a-zA-Z0-9_-]+)['"] failed to initialize/i.exec(error.message)?.[1]
                        : undefined;
                if (wasActive && !entry && enableDraft && failedName === 'cosmo_tasks') {
                    enableDraft = false;
                    continue;
                }
                const failedServer = remaining.find((server) => {
                    return server.name === failedName;
                });
                if (!wasActive || entry || !failedServer) throw error;
                getCoreLogger().warn('Skipping ACP MCP server after initialization failure', {
                    serverId: failedServer.id,
                });
                remaining = remaining.filter((server) => {
                    return server !== failedServer;
                });
            }
        }
        if (provider.taskLease) {
            provider.taskLease.handler = draft;
            provider.taskLease.completionHandler = taskCompletion;
        }
        let released = false;
        return {
            languageModel: (modelId, modeId) => {
                return provider.languageModel(modelId, modeId);
            },
            initSession: (tools) => {
                return provider.initSession(tools);
            },
            authenticate: (methodId) => {
                return provider.authenticate(methodId);
            },
            setModel: async (modelId) => {
                if (!provider.setModel) throw new Error('Agent model selection is unavailable');
                await provider.setModel(modelId);
            },
            getConfigOptions: (category) => {
                return provider.getConfigOptions?.(category) ?? [];
            },
            setConfigOption: async (id, value) => {
                if (!provider.setConfigOption) throw new Error('Agent configuration is unavailable');
                return provider.setConfigOption(id, value);
            },
            get tools() {
                return provider.tools;
            },
            cleanup: () => {
                if (released) return;
                released = true;
                if (provider.taskLease) {
                    provider.taskLease.handler = undefined;
                    provider.taskLease.completionHandler = undefined;
                }
                if (!active.delete(provider)) return;
                if (active.size === 0) this.activeProviders.delete(agentId);
                const timer = setTimeout(() => {
                    const entries = this.idleProviders.get(key);
                    const index =
                        entries?.findIndex((item) => {
                            return item.provider === provider;
                        }) ?? -1;
                    if (!entries || index < 0) return;
                    entries.splice(index, 1);
                    if (entries.length === 0) this.idleProviders.delete(key);
                    provider.cleanup();
                }, IDLE_TIMEOUT_MS);
                timer.unref();
                const entries = this.idleProviders.get(key) ?? [];
                entries.push({ provider: provider, timer: timer });
                this.idleProviders.set(key, entries);
            },
        };
    }

    /**
     * Keeps unavailable servers out of ACP startup and routes signed-in HTTP or
     * tool-restricted connections through Cosmo's MCP clients.
     */
    private selectMcpServersForSession(
        servers: McpServer[],
        selectedTools?: { serverId: string; name: string }[],
    ): { availableServers: McpServer[]; proxiedServerIds: Set<string> } {
        const selectedServerIds =
            selectedTools &&
            new Set(
                selectedTools.map((tool) => {
                    return tool.serverId;
                }),
            );
        const availableServers: McpServer[] = [];
        const proxiedServerIds = new Set<string>();

        for (const server of servers) {
            if (selectedServerIds && !selectedServerIds.has(server.id)) continue;

            const { state, signedIn } = this.mcpClientManager.getConnectionStatus(server.id);
            const useProxy = selectedTools !== undefined || (server.transportType === 'http' && signedIn);
            if (
                state === 'sign-in-required' ||
                state === 'signing-in' ||
                state === 'error' ||
                (useProxy && !this.mcpClientManager.getClient(server.id))
            ) {
                getCoreLogger().warn('Skipping unavailable ACP MCP server', { serverId: server.id });
                continue;
            }

            availableServers.push(server);
            if (useProxy) proxiedServerIds.add(server.id);
        }

        return { availableServers: availableServers, proxiedServerIds: proxiedServerIds };
    }

    // Keeps authenticated or tool-filtered MCP connections available for the agent process.
    private async startProvider(
        settings: ACPProviderSettings,
        servers: McpServer[],
        proxiedServerIds: ReadonlySet<string>,
        permitted?: { serverId: string; name: string }[],
        enableDraft = false,
        enableCompletion = false,
    ): Promise<ACPProvider> {
        const proxyIds = new Set(
            servers
                .filter((server) => {
                    return proxiedServerIds.has(server.id);
                })
                .map((server) => {
                    return server.id;
                }),
        );
        if (!enableDraft && !enableCompletion && proxyIds.size === 0) {
            return this.createProcessProvider({
                ...settings,
                session: {
                    ...settings.session,
                    mcpServers: servers.map((server) => {
                        return this.mapMcpServer(server);
                    }),
                },
            });
        }
        const taskLease: { handler?: DraftHandler; completionHandler?: TaskCompletionHandler } = {};
        const proxy = await startAcpMcpProxy(
            this.mcpClientManager,
            permitted?.filter((tool) => {
                return proxyIds.has(tool.serverId);
            }) ?? [],
            permitted === undefined ? proxyIds : undefined,
            enableDraft
                ? (input, name) => {
                      if (!taskLease.handler) throw new Error('No active chat turn');
                      return taskLease.handler(input, name);
                  }
                : undefined,
            enableCompletion
                ? (input) => {
                      if (!taskLease.completionHandler) throw new Error('No active task execution');
                      return taskLease.completionHandler(input);
                  }
                : undefined,
        );
        try {
            const raw = this.createProcessProvider({
                ...settings,
                session: {
                    ...settings.session,
                    mcpServers: [
                        ...(enableDraft
                            ? [
                                  {
                                      type: 'http' as const,
                                      name: 'cosmo_tasks',
                                      url: proxy.urlForServer('cosmo-task'),
                                      headers: [],
                                  },
                              ]
                            : []),
                        ...(enableCompletion
                            ? [
                                  {
                                      type: 'http' as const,
                                      name: TASK_COMPLETION_SERVER_NAME,
                                      url: proxy.urlForServer(TASK_COMPLETION_SERVER_ID),
                                      headers: [],
                                  },
                              ]
                            : []),
                        ...servers.map((server): ACPMcpServer => {
                            if (!proxyIds.has(server.id)) return this.mapMcpServer(server);
                            return {
                                type: 'http',
                                name: server.name,
                                url: proxy.urlForServer(server.id),
                                headers: [],
                            };
                        }),
                    ],
                },
            });
            let closed = false;
            return {
                taskLease: taskLease,
                languageModel: (modelId, modeId) => {
                    return raw.languageModel(modelId, modeId);
                },
                initSession: (tools) => {
                    return raw.initSession(tools);
                },
                authenticate: (methodId) => {
                    return raw.authenticate(methodId);
                },
                setModel: async (modelId) => {
                    if (!raw.setModel) throw new Error('Agent model selection is unavailable');
                    await raw.setModel(modelId);
                },
                getConfigOptions: (category) => {
                    return raw.getConfigOptions?.(category) ?? [];
                },
                setConfigOption: async (id, value) => {
                    if (!raw.setConfigOption) throw new Error('Agent configuration is unavailable');
                    return raw.setConfigOption(id, value);
                },
                get tools() {
                    return raw.tools;
                },
                cleanup: () => {
                    if (!closed) {
                        closed = true;
                        try {
                            raw.cleanup();
                        } finally {
                            proxy.close();
                        }
                    }
                },
            };
        } catch (error) {
            proxy.close();
            throw error;
        }
    }

    // Only expose the agent-advertised thought-level IDs and labels to the renderer.
    public getThoughtOptions(provider: ACPProvider): AcpThoughtOption[] {
        return this.getSessionOptions(provider, 'thought_level');
    }

    // Read model options using the same ACP select shape as thought levels.
    public getModelOptions(provider: ACPProvider): AcpThoughtOption[] {
        return this.getSessionOptions(provider, 'model');
    }

    private getSessionOptions(provider: ACPProvider, category: string): AcpThoughtOption[] {
        const raw = provider.getConfigOptions?.(category) ?? [];
        return raw.flatMap((item): AcpThoughtOption[] => {
            if (!item || typeof item !== 'object') return [];
            const option = item as { id?: unknown; type?: unknown; currentValue?: unknown; options?: unknown };
            if (
                typeof option.id !== 'string' ||
                option.type !== 'select' ||
                typeof option.currentValue !== 'string' ||
                !Array.isArray(option.options)
            )
                return [];
            const values = option.options.flatMap((entry: unknown) => {
                if (!entry || typeof entry !== 'object') return [];
                const group = entry as { value?: unknown; name?: unknown; options?: unknown };
                const entries = Array.isArray(group.options) ? group.options : [group];
                return entries.flatMap((value: unknown) => {
                    if (!value || typeof value !== 'object') return [];
                    const record = value as { value?: unknown; name?: unknown };
                    return typeof record.value === 'string' && typeof record.name === 'string'
                        ? [{ value: record.value, name: record.name }]
                        : [];
                });
            });
            return [{ id: option.id, currentValue: option.currentValue, options: values }];
        });
    }

    // Legacy ACP agents expose models in the session response instead of config options.
    public async getAvailableModels(provider: ACPProvider): Promise<AcpThoughtOption[]> {
        const options = this.getModelOptions(provider);
        if (options.length) return options;
        const session = await provider.initSession();
        const models = session.models as { currentModelId?: unknown; availableModels?: unknown } | undefined;
        if (typeof models?.currentModelId !== 'string' || !Array.isArray(models.availableModels)) return [];
        const values = models.availableModels.flatMap((entry: unknown) => {
            if (!entry || typeof entry !== 'object') return [];
            const model = entry as { modelId?: unknown; name?: unknown };
            return typeof model.modelId === 'string' && typeof model.name === 'string'
                ? [{ value: model.modelId, name: model.name }]
                : [];
        });
        return [{ id: '__acp_legacy_model__', currentValue: models.currentModelId, options: values }];
    }

    // Validate the advertised model immediately before changing the session.
    public async setModelOption(provider: ACPProvider, selection: { id: string; value: string }): Promise<void> {
        const options = await this.getAvailableModels(provider);
        const option = options.find((item) => {
            return item.id === selection.id;
        });
        if (
            !option?.options.some((item) => {
                return item.value === selection.value;
            })
        )
            throw new Error('Agent model option is no longer available');
        if (selection.id !== '__acp_legacy_model__' && option.currentValue === selection.value) return;
        if (selection.id === '__acp_legacy_model__') {
            if (!provider.setModel) throw new Error('Agent model selection is unavailable');
            await provider.setModel(selection.value);
        } else {
            if (!provider.setConfigOption) throw new Error('Agent model selection is unavailable');
            await provider.setConfigOption(selection.id, selection.value);
        }
    }

    // Apply only a value advertised by the active session.
    public async setThoughtOption(provider: ACPProvider, selection: { id: string; value: string }): Promise<void> {
        const option = this.getThoughtOptions(provider).find((item) => {
            return item.id === selection.id;
        });
        if (
            !option?.options.some((item) => {
                return item.value === selection.value;
            }) ||
            !provider.setConfigOption
        )
            throw new Error('Agent effort option is no longer available');
        await provider.setConfigOption(selection.id, selection.value);
    }

    // Stops every process for an agent before its installation is removed.
    public stopAgent(agentId: string): void {
        this.generations.set(agentId, (this.generations.get(agentId) ?? 0) + 1);
        const active = this.activeProviders.get(agentId);
        this.activeProviders.delete(agentId);
        if (active) {
            for (const provider of active) provider.cleanup();
            active.clear();
        }
        for (const [key, entries] of this.idleProviders) {
            if (JSON.parse(key)[0] !== agentId) continue;
            this.idleProviders.delete(key);
            for (const entry of entries) {
                clearTimeout(entry.timer);
                entry.provider.cleanup();
            }
        }
    }

    /**
     * Terminates all idle and active ACP provider processes operating in or under
     * the specified workspace canonical path.
     */
    public evictWorkspace(canonicalPath: string): void {
        const normalized = path.resolve(canonicalPath);

        // 1. Evict matching idle providers
        for (const [key, entries] of this.idleProviders) {
            try {
                const parsed = JSON.parse(key);
                const settings = parsed[2] as ACPProviderSettings | undefined;
                const cwd = settings?.session?.cwd;
                if (cwd && isPathOverlapping(normalized, cwd)) {
                    this.idleProviders.delete(key);
                    for (const entry of entries) {
                        clearTimeout(entry.timer);
                        entry.provider.cleanup();
                    }
                }
            } catch {
                // ignore parsing error
            }
        }

        // 2. Evict matching active providers
        for (const [agentId, activeSet] of this.activeProviders) {
            for (const provider of activeSet) {
                const cwd = this.providerCwds.get(provider);
                if (cwd && isPathOverlapping(normalized, cwd)) {
                    activeSet.delete(provider);
                    provider.cleanup();
                }
            }
            if (activeSet.size === 0) {
                this.activeProviders.delete(agentId);
            }
        }
    }

    // Starts and tears down an ACP session to validate command/auth configuration.
    public async testAgent(agentId: string, cwdOverride?: string | null): Promise<AcpAgentTestResult> {
        let provider: ACPProvider | null = null;
        try {
            provider = await this.createProvider(agentId, cwdOverride);
            const session = await provider.initSession();
            const authMethods = Array.isArray((session as { authMethods?: unknown }).authMethods)
                ? (session as { authMethods: { id?: string }[] }).authMethods
                      .map((method) => {
                          return method.id;
                      })
                      .filter((id): id is string => {
                          return Boolean(id);
                      })
                : undefined;
            return {
                ok: true,
                message: 'ACP agent session initialized.',
                authMethods: authMethods,
            };
        } catch (error) {
            return {
                ok: false,
                message: error instanceof Error ? error.message : 'Failed to initialize ACP agent.',
            };
        } finally {
            provider?.cleanup();
        }
    }

    // Keeps subprocess construction isolated from lease management.
    protected createProcessProvider(settings: ACPProviderSettings): ACPProvider {
        return createACPProvider(settings);
    }

    private async resolveMcpServers(agent: AcpAgentRuntimeConfig, override?: string[] | null): Promise<McpServer[]> {
        const serverIds = new Set(
            override === null
                ? (await this.mcpServerService.getAllEnabled()).map((server) => {
                      return server.id;
                  })
                : (override ?? agent.mcpServerIds ?? []),
        );
        if (serverIds.size === 0) {
            return [];
        }

        const servers = await Promise.all(
            [...serverIds].map((id) => {
                return this.mcpServerService.getById(id);
            }),
        );
        return servers.filter((server): server is McpServer => {
            return Boolean(server?.enabled);
        });
    }

    // Use portable ACP identifiers while keeping each configured MCP server distinct within the session.
    private normalizeMcpServerNames(servers: McpServer[]): McpServer[] {
        const validName = /^[a-zA-Z0-9_-]+$/;
        const names = new Set(
            servers.map((server) => {
                return server.name;
            }),
        );
        return servers.map((server) => {
            if (validName.test(server.name)) return server;

            const base = server.name.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'mcp-server';
            let name = base;
            for (let suffix = 2; names.has(name); suffix += 1) {
                name = `${base}-${suffix}`;
            }
            names.add(name);
            return { ...server, name: name };
        });
    }

    // Serialize saved transport settings into the format expected by ACP session setup.
    private mapMcpServer(server: McpServer): ACPMcpServer {
        if (server.transportType === 'stdio') {
            const config = server.config as StdioTransportConfig;
            return {
                name: server.name,
                command: config.command,
                args: config.args ?? [],
                env: Object.entries(config.env ?? {}).map(([name, value]) => {
                    return { name: name, value: value };
                }),
                cwd: config.cwd,
            };
        }
        const config = server.config as HttpTransportConfig | SseTransportConfig;
        return {
            type: server.transportType === 'http' ? 'http' : 'sse',
            name: server.name,
            url: config.url,
            headers: Object.entries(config.headers ?? {}).map(([name, value]) => {
                return { name: name, value: value };
            }),
        };
    }
}
