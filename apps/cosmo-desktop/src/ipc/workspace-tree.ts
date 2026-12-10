import { readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { WORKSPACE_TREE_CHANNEL, type WorkspaceTreeEntry, type WorkspaceTreeResult } from 'contracts/desktop-api';
import type { BrowserWindow } from 'electron';
import { z } from 'zod';
import { isFileRequestSender, networkPath } from './local-file';

// Reject all path separators the current platform interprets and keep Git internals out of the explorer.
function isDirectoryName(name: string) {
    if (name === '.' || name === '..' || name.toLowerCase() === '.git' || name.includes('/') || name.includes('\0'))
        return false;
    return process.platform !== 'win32' || !/[\\:]/.test(name);
}

const argsSchema = z.tuple([
    z.uuid(),
    z.array(z.string().min(1).max(1024).refine(isDirectoryName)).max(128),
    z.uuid().optional(),
]);

// Read a single authorized directory on expansion, without following symbolic links.
export function registerWorkspaceTreeHandler(
    window: BrowserWindow,
    rendererUrl: string,
    workspaceForPreview: (chatId: string, messageId?: string) => Promise<string | undefined>,
) {
    const renderer = new URL(rendererUrl);
    window.webContents.ipc.handle(
        WORKSPACE_TREE_CHANNEL,
        async (event, ...args: unknown[]): Promise<WorkspaceTreeResult> => {
            if (!isFileRequestSender(window, renderer, event)) return { status: 'error' };
            const parsed = argsSchema.safeParse(args);
            if (!parsed.success) return { status: 'error' };
            const [chatId, directory, messageId] = parsed.data;
            try {
                const workspace = await workspaceForPreview(chatId, messageId);
                if (!workspace) return { status: 'unavailable' };
                const root = await realpath(workspace);
                const folder = path.join(root, ...directory);
                if (networkPath.test(root) || (await realpath(folder)) !== folder) return { status: 'error' };

                const entries: WorkspaceTreeEntry[] = [];
                for (const item of await readdir(folder, { withFileTypes: true })) {
                    if (!isDirectoryName(item.name)) continue;
                    if (item.isDirectory()) entries.push({ name: item.name, kind: 'directory' });
                    if (item.isFile())
                        entries.push({
                            name: item.name,
                            kind: 'file',
                            url: pathToFileURL(path.join(folder, item.name)).href,
                        });
                }
                entries.sort((left, right) => {
                    return left.kind === right.kind
                        ? left.name.localeCompare(right.name, undefined, { numeric: true })
                        : left.kind === 'directory'
                          ? -1
                          : 1;
                });
                return {
                    status: 'listed',
                    name: path.basename(root) || root,
                    ...(!directory.length && { rootUrl: pathToFileURL(path.join(root, path.sep)).href }),
                    entries: entries,
                };
            } catch {
                return { status: 'error' };
            }
        },
    );
}
