import { getWorkspaceGitDiff, listWorkspaceGitChanges } from 'backend-common/services/agent-workspace-changes';
import { WORKSPACE_GIT_CHANNEL, type WorkspaceGitResult } from 'contracts/desktop-api';
import type { BrowserWindow } from 'electron';
import { z } from 'zod';
import { isFileRequestSender } from './local-file';

const requestSchema = z.union([
    z.tuple([z.literal('list'), z.uuid(), z.uuid().optional()]),
    z.tuple([z.literal('diff'), z.uuid(), z.string().min(1).max(4096), z.uuid().optional()]),
]);

// Resolve the workspace from the owning chat and expose only a read-only list and diff.
export function registerWorkspaceGitHandler(
    window: BrowserWindow,
    rendererUrl: string,
    workspaceForPreview: (chatId: string, messageId?: string) => Promise<string | undefined>,
) {
    const renderer = new URL(rendererUrl);
    window.webContents.ipc.handle(
        WORKSPACE_GIT_CHANNEL,
        async (event, ...args: unknown[]): Promise<WorkspaceGitResult | string | null> => {
            const invalid = args[0] === 'diff' ? null : ({ status: 'error' } as const);
            if (!isFileRequestSender(window, renderer, event)) return invalid;
            const request = requestSchema.safeParse(args);
            if (!request.success) return invalid;
            try {
                const [action, chatId] = request.data;
                const messageId = action === 'diff' ? request.data[3] : request.data[2];
                const workspace = await workspaceForPreview(chatId, messageId);
                if (request.data[0] === 'diff')
                    return workspace ? await getWorkspaceGitDiff(workspace, request.data[2]) : null;
                if (!workspace) return { status: 'noWorkspace' };
                const files = await listWorkspaceGitChanges(workspace);
                return files ? { status: 'listed', files: files } : { status: 'notGit' };
            } catch {
                return invalid;
            }
        },
    );
}
