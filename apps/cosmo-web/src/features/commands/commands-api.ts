import { useBackendMutation, useBackendQuery } from '@/lib/store/backend-hooks';
import type { CommandCreateInput } from 'core/dto';

const commandKeys = {
    list: ['commands', 'list'] as const,
};

type SaveCommandInput = {
    commandId?: string;
    input: CommandCreateInput;
};

export function useGetCommandsQuery() {
    return useBackendQuery(commandKeys.list, (appDataSource) => {
        return appDataSource.command.listAll();
    });
}

export function useSaveCommandMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to save command',
        successMessage: (_result, payload: SaveCommandInput) => {
            return payload.commandId ? 'Command updated' : 'Command created';
        },
        run: (appDataSource, { commandId, input }: SaveCommandInput) => {
            return commandId ? appDataSource.command.update(commandId, input) : appDataSource.command.create(input);
        },
        revalidate: async (_arg, _result, { revalidateKeys }) => {
            await revalidateKeys([commandKeys.list]);
        },
    });
}

export function useDeleteCommandMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to delete command',
        successMessage: 'Command deleted',
        run: (appDataSource, commandId: string) => {
            return appDataSource.command.delete(commandId);
        },
        revalidate: async (_arg, _result, { revalidateKeys }) => {
            await revalidateKeys([commandKeys.list]);
        },
    });
}

export function useExecuteCommandMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to execute command',
        run: (appDataSource, input: { input: string }) => {
            return appDataSource.command.execute(input);
        },
    });
}
