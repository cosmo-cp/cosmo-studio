import { useBackendQuery } from '@/lib/store/backend-hooks';
import type { WorkspaceGitResult, WorkspaceTreeResult } from 'contracts/desktop-api';

// Fetch the contents of a single expanded folder from the desktop workspace capability.
export function useWorkspaceDirectory(
    chatId: string,
    workspaceId: string | null,
    directory: string[],
    messageId?: string,
) {
    return useBackendQuery<WorkspaceTreeResult>(
        ['workspace-tree', chatId, workspaceId, messageId, directory],
        async (api) => {
            return (
                (await api.listWorkspaceFiles?.(chatId, directory, ...(messageId ? [messageId] : []))) ?? {
                    status: 'unavailable',
                }
            );
        },
    );
}

// Keep the Git sidebar current while it is visible, including changes made outside chat.
export function useWorkspaceGitChanges(chatId: string, workspaceId: string | null, messageId?: string) {
    return useBackendQuery<WorkspaceGitResult>(
        ['workspace-git', chatId, workspaceId, messageId],
        async (api) => {
            return (
                (await api.listWorkspaceGitChanges?.(chatId, ...(messageId ? [messageId] : []))) ?? {
                    status: 'noWorkspace',
                }
            );
        },
        { refreshInterval: 3000 },
    );
}
