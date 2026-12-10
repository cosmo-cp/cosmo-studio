import { startMcpOAuth } from '@/lib/store/app-data-source';
import type { BackendCacheHelpers } from '@/lib/store/backend-hooks';
import { useBackendMutation, useBackendQuery } from '@/lib/store/backend-hooks';
import type { McpServer, McpServerCreateInput, McpToolDefinition } from 'core/dto';

interface McpToolCatalog {
    servers: McpServer[];
    toolsByServerId: Record<string, McpToolDefinition[]>;
}

const mcpServerKeys = {
    list: ['mcp-servers', 'list'] as const,
    tools: (serverId: string) => {
        return ['mcp-servers', 'tools', serverId] as const;
    },
    connection: (serverId: string) => {
        return ['mcp-servers', 'connection', serverId] as const;
    },
    catalog: ['mcp-servers', 'catalog'] as const,
};

type SaveMcpServerInput = {
    serverId?: string;
    input: McpServerCreateInput;
};

async function revalidateMcpServerData(revalidateKeys: BackendCacheHelpers['revalidateKeys'], serverId?: string) {
    await revalidateKeys([
        mcpServerKeys.list,
        mcpServerKeys.catalog,
        ...(serverId ? [mcpServerKeys.tools(serverId), mcpServerKeys.connection(serverId)] : []),
    ]);
}

export function useGetMcpServersQuery() {
    return useBackendQuery(mcpServerKeys.list, (appDataSource) => {
        return appDataSource.mcpServer.getAll();
    });
}

// Poll only while the user is completing consent in the browser.
export function useMcpConnectionQuery(serverId: string, options?: { skip?: boolean; poll?: boolean }) {
    return useBackendQuery(
        mcpServerKeys.connection(serverId),
        (api) => {
            return api.mcpServer.getConnectionStatus(serverId);
        },
        {
            skip: options?.skip,
            refreshInterval: (status) => {
                return options?.poll !== false && status?.state === 'signing-in' ? 1000 : 0;
            },
            revalidateOnFocus: true,
        },
    );
}

// Keep launch errors and connection state in the normal mutation and query flow.
export function useStartMcpOAuthMutation() {
    return useBackendMutation({
        errorMessage: 'Could not start MCP sign-in',
        run: startMcpOAuth,
        revalidate: (serverId, _result, { revalidateKeys }) => {
            return revalidateKeys([mcpServerKeys.connection(serverId)]);
        },
    });
}

// Recheck settings and the chat tool catalog after a connection action.
export function useMcpConnectionAction() {
    return useBackendMutation({
        errorMessage: 'Could not update the MCP connection',
        run: async (api, { serverId, action }: { serverId: string; action: 'cancel' | 'sign-out' }) => {
            if (action === 'cancel') return api.mcpServer.cancelOAuth(serverId);
            return api.mcpServer.signOutOAuth(serverId);
        },
        revalidate: (args, _result, { revalidateKeys }) => {
            return revalidateMcpServerData(revalidateKeys, args.serverId);
        },
    });
}

// Report each backend connection outcome through its own status even if another refresh fails.
export function useRefreshMcpConnectionsMutation() {
    return useBackendMutation({
        errorMessage: 'Could not refresh MCP connections',
        run: async (api, serverIds: string[]) => {
            await Promise.allSettled(
                serverIds.map(async (id) => {
                    return api.mcpServer.refreshClient(id);
                }),
            );
        },
        revalidate: (serverIds, _result, { revalidateKeys }) => {
            return revalidateKeys([
                mcpServerKeys.catalog,
                ...serverIds.flatMap((id) => {
                    return [mcpServerKeys.connection(id), mcpServerKeys.tools(id)];
                }),
            ]);
        },
    });
}

export function useGetMcpToolCatalogQuery(
    _arg?: void,
    options?: {
        skip?: boolean;
    },
) {
    return useBackendQuery(
        mcpServerKeys.catalog,
        async (appDataSource) => {
            const servers = await appDataSource.mcpServer.getAll();
            const enabledServers = servers.filter((server) => {
                return server.enabled;
            });
            const toolEntries = await Promise.all(
                enabledServers.map(async (server) => {
                    return [server.id, await appDataSource.mcpServer.getServerTools(server.id)] as const;
                }),
            );

            return {
                servers: enabledServers,
                toolsByServerId: Object.fromEntries(toolEntries),
            } satisfies McpToolCatalog;
        },
        { skip: options?.skip },
    );
}

export function useLazyGetMcpServerToolsQuery() {
    return useBackendMutation({
        errorMessage: 'Failed to load tools',
        run: (appDataSource, serverId: string) => {
            return appDataSource.mcpServer.getServerTools(serverId);
        },
        revalidate: async (serverId, _result, { revalidateKeys }) => {
            await revalidateKeys([
                mcpServerKeys.tools(serverId),
                mcpServerKeys.connection(serverId),
                mcpServerKeys.catalog,
            ]);
        },
    });
}

export function useSaveMcpServerMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to save MCP server',
        successMessage: (_result, payload: SaveMcpServerInput) => {
            return payload.serverId ? 'MCP server updated' : 'MCP server added';
        },
        run: (appDataSource, { serverId, input }: SaveMcpServerInput) => {
            return serverId ? appDataSource.mcpServer.update(serverId, input) : appDataSource.mcpServer.create(input);
        },
        revalidate: async ({ serverId }, _result, { revalidateKeys }) => {
            await revalidateMcpServerData(revalidateKeys, serverId);
        },
    });
}

export function useDeleteMcpServerMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to delete MCP server',
        successMessage: 'MCP server deleted',
        run: (appDataSource, serverId: string) => {
            return appDataSource.mcpServer.delete(serverId);
        },
        revalidate: async (serverId, _result, { revalidateKeys }) => {
            await revalidateMcpServerData(revalidateKeys, serverId);
        },
    });
}

export function useToggleMcpServerEnabledMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to toggle server',
        successMessage: (result: McpServer) => {
            return `${result.name} ${result.enabled ? 'enabled' : 'disabled'}`;
        },
        run: (appDataSource, { serverId, enabled }: { serverId: string; enabled: boolean }) => {
            return enabled ? appDataSource.mcpServer.enable(serverId) : appDataSource.mcpServer.disable(serverId);
        },
        revalidate: async ({ serverId }, _result, { revalidateKeys }) => {
            await revalidateMcpServerData(revalidateKeys, serverId);
        },
    });
}

export function useUpdateMcpToolApprovalMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to update tool approval',
        run: (
            appDataSource,
            { serverId, toolName, needsApproval }: { serverId: string; toolName: string; needsApproval: boolean },
        ) => {
            return appDataSource.mcpServer.updateToolApproval(serverId, toolName, needsApproval);
        },
        revalidate: async ({ serverId }, _result, { revalidateKeys }) => {
            await revalidateMcpServerData(revalidateKeys, serverId);
        },
    });
}
