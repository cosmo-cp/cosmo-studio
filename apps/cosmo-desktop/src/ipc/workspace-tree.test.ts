import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { WORKSPACE_TREE_CHANNEL } from 'contracts/desktop-api';
import type { BrowserWindow } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { registerWorkspaceTreeHandler } from './workspace-tree';

const renderer = 'app://bundle/chat/';
const chatId = '3642f7b1-334b-46a3-8edc-71873a37811f';

// Exercise the same scoped IPC handler used by the explorer against real directories.
function createTree(workspace?: string) {
    const mainFrame = { url: renderer };
    const handle = vi.fn();
    const window = { webContents: { mainFrame: mainFrame, ipc: { handle: handle } } };
    registerWorkspaceTreeHandler(window as unknown as BrowserWindow, renderer, async () => {
        return workspace;
    });
    expect(handle).toHaveBeenCalledExactlyOnceWith(WORKSPACE_TREE_CHANNEL, expect.any(Function));
    const invoke = handle.mock.calls[0][1];
    return (directory: string[], trusted = true) => {
        return invoke({ senderFrame: trusted ? mainFrame : { url: renderer } }, chatId, directory);
    };
}

describe('workspace tree', () => {
    it('lists folders before files and reads nested folders without following links outside the workspace', async () => {
        const temp = await realpath(await mkdtemp(path.join(tmpdir(), 'cosmo-tree-')));
        try {
            const root = path.join(temp, 'project');
            const docs = path.join(root, 'docs');
            const outside = path.join(temp, 'outside');
            await mkdir(docs, { recursive: true });
            await mkdir(path.join(root, '.git'));
            await mkdir(outside);
            await symlink(outside, path.join(root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
            await writeFile(path.join(root, 'README.md'), 'hello');
            await writeFile(path.join(docs, 'file with spaces.txt'), 'nested');
            const list = createTree(root);

            await expect(list([])).resolves.toEqual({
                status: 'listed',
                name: 'project',
                rootUrl: pathToFileURL(path.join(root, path.sep)).href,
                entries: [
                    { name: 'docs', kind: 'directory' },
                    { name: 'README.md', kind: 'file', url: pathToFileURL(path.join(root, 'README.md')).href },
                ],
            });
            await expect(list(['docs'])).resolves.toEqual({
                status: 'listed',
                name: 'project',
                entries: [
                    {
                        name: 'file with spaces.txt',
                        kind: 'file',
                        url: pathToFileURL(path.join(docs, 'file with spaces.txt')).href,
                    },
                ],
            });
            await expect(list(['..'])).resolves.toEqual({ status: 'error' });
            await expect(list(['.git'])).resolves.toEqual({ status: 'error' });
            await expect(list(['linked'])).resolves.toEqual({ status: 'error' });
            await expect(list([], false)).resolves.toEqual({ status: 'error' });
        } finally {
            await rm(temp, { recursive: true, force: true });
        }
    });

    it('reports that a chat without a workspace has no files to browse', async () => {
        await expect(createTree()([])).resolves.toEqual({ status: 'unavailable' });
    });
});
