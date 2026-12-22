import type { BackendCacheHelpers } from '@/lib/store/backend-hooks';
import { useBackendMutation, useBackendQuery } from '@/lib/store/backend-hooks';
import type {
    AcpAgentCreateInput,
    AcpAgentOptionsQuery,
    AcpAgentUpdateInput,
    AcpAgentView,
    AcpRegistryInstallInput,
    AcpThoughtQuery,
} from 'core/dto';

const acpAgentKeys = {
    list: ['acp-agents', 'list'] as const,
    registry: ['acp-agents', 'registry'] as const,
};

type SaveAcpAgentInput = {
    agentId?: string;
    input: AcpAgentCreateInput | AcpAgentUpdateInput;
};

async function revalidateAcpAgentData(revalidateKeys: BackendCacheHelpers['revalidateKeys'], includeRegistry = false) {
    await revalidateKeys([acpAgentKeys.list, ...(includeRegistry ? [acpAgentKeys.registry] : [])]);
}

export function useGetAcpAgentsQuery() {
    return useBackendQuery(acpAgentKeys.list, (appDataSource) => {
        return appDataSource.acpAgent.getAll();
    });
}

export function useGetAcpRegistryQuery(
    _arg?: void,
    options?: {
        skip?: boolean;
    },
) {
    return useBackendQuery(
        acpAgentKeys.registry,
        (appDataSource) => {
            return appDataSource.acpAgent.getRegistry();
        },
        {
            skip: options?.skip,
        },
    );
}

export function useRefreshAcpRegistryMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to refresh ACP registry',
        run: async (appDataSource, _arg: void) => {
            void _arg;
            const registry = await appDataSource.acpAgent.refreshRegistry();
            if (registry.error) {
                throw new Error(registry.error);
            }
            return registry;
        },
        revalidate: async (_arg, _result, { revalidateKeys }) => {
            await revalidateAcpAgentData(revalidateKeys, true);
        },
    });
}

export function useSaveAcpAgentMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to save ACP agent',
        successMessage: (_result, payload: SaveAcpAgentInput) => {
            return payload.agentId ? 'ACP agent updated' : 'ACP agent added';
        },
        run: (appDataSource, { agentId, input }: SaveAcpAgentInput) => {
            return agentId
                ? appDataSource.acpAgent.update(agentId, input)
                : appDataSource.acpAgent.create(input as AcpAgentCreateInput);
        },
        revalidate: async (_arg, _result, { revalidateKeys }) => {
            await revalidateAcpAgentData(revalidateKeys);
        },
    });
}

export function useDeleteAcpAgentMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to delete ACP agent',
        run: (appDataSource, agentId: string) => {
            return appDataSource.acpAgent.delete(agentId);
        },
        revalidate: async (_arg, _result, { revalidateKeys }) => {
            await revalidateAcpAgentData(revalidateKeys);
        },
    });
}

export function useToggleAcpAgentEnabledMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to toggle ACP agent',
        run: (appDataSource, { agentId, enabled }: { agentId: string; enabled: boolean }) => {
            return enabled ? appDataSource.acpAgent.enable(agentId) : appDataSource.acpAgent.disable(agentId);
        },
        revalidate: async (_arg, _result, { revalidateKeys }) => {
            await revalidateAcpAgentData(revalidateKeys);
        },
    });
}

export function useInstallAcpAgentFromRegistryMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to install ACP agent',
        successMessage: (result: AcpAgentView) => {
            return `${result.name} installed`;
        },
        run: (appDataSource, input: AcpRegistryInstallInput) => {
            return appDataSource.acpAgent.installFromRegistry(input);
        },
        revalidate: async (_arg, _result, { revalidateKeys }) => {
            await revalidateAcpAgentData(revalidateKeys, true);
        },
    });
}

export function useTestAcpAgentMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to test ACP agent',
        run: (appDataSource, { agentId, cwd }: { agentId: string; cwd?: string | null }) => {
            return appDataSource.acpAgent.test(agentId, cwd ?? null);
        },
    });
}

// Load only while the agent menu is open because discovery starts an ACP session.
export function useAcpThoughtOptionsQuery(input: AcpThoughtQuery | null, skip: boolean) {
    return useBackendQuery(
        input ? ['acp-thought-options', input] : null,
        (source) => {
            return source.acpAgent.getThoughtOptions(input!);
        },
        { skip: skip || !input, revalidateOnMount: true },
    );
}

// Discover models and effort levels for an agent outside of a chat session.
export function useAcpAgentOptionsQuery(input: AcpAgentOptionsQuery | null, skip: boolean) {
    return useBackendQuery(
        input ? ['acp-agent-options', input] : null,
        (source) => {
            return source.acpAgent.getOptions(input!);
        },
        { skip: skip || !input, revalidateOnMount: true },
    );
}
