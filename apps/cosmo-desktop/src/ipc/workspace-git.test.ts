import { WORKSPACE_GIT_CHANNEL } from 'contracts/desktop-api';
import type { BrowserWindow } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { registerWorkspaceGitHandler } from './workspace-git';

const { listWorkspaceGitChanges, getWorkspaceGitDiff } = vi.hoisted(() => {
    return { listWorkspaceGitChanges: vi.fn(), getWorkspaceGitDiff: vi.fn() };
});

vi.mock('backend-common/services/agent-workspace-changes', () => {
    return { listWorkspaceGitChanges: listWorkspaceGitChanges, getWorkspaceGitDiff: getWorkspaceGitDiff };
});

const renderer = 'app://bundle/chat/';
const chatId = '3642f7b1-334b-46a3-8edc-71873a37811f';

describe('workspace Git IPC', () => {
    it('accepts only scoped requests from the app window and resolves the workspace in main', async () => {
        const frame = { url: renderer };
        const handle = vi.fn();
        const window = { webContents: { mainFrame: frame, ipc: { handle: handle } } };
        const workspaceForChat = vi.fn().mockResolvedValue('/linked/workspace');
        registerWorkspaceGitHandler(window as unknown as BrowserWindow, renderer, workspaceForChat);
        expect(handle).toHaveBeenCalledExactlyOnceWith(WORKSPACE_GIT_CHANNEL, expect.any(Function));
        const invoke = handle.mock.calls[0][1];

        await expect(invoke({ senderFrame: { url: renderer } }, 'list', chatId)).resolves.toEqual({ status: 'error' });
        await expect(invoke({ senderFrame: frame }, 'diff', chatId, '')).resolves.toBeNull();
        expect(workspaceForChat).not.toHaveBeenCalled();

        listWorkspaceGitChanges.mockResolvedValue([{ path: 'README.md', code: ' M' }]);
        getWorkspaceGitDiff.mockResolvedValue('patch');
        await expect(invoke({ senderFrame: frame }, 'list', chatId)).resolves.toEqual({
            status: 'listed',
            files: [{ path: 'README.md', code: ' M' }],
        });
        await expect(invoke({ senderFrame: frame }, 'diff', chatId, 'README.md')).resolves.toBe('patch');
        expect(getWorkspaceGitDiff).toHaveBeenCalledWith('/linked/workspace', 'README.md');

        const messageId = '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1';
        workspaceForChat.mockResolvedValueOnce('/original/workspace').mockResolvedValueOnce('/original/workspace');
        await expect(invoke({ senderFrame: frame }, 'list', chatId, messageId)).resolves.toMatchObject({
            status: 'listed',
        });
        expect(listWorkspaceGitChanges).toHaveBeenLastCalledWith('/original/workspace');
        await expect(invoke({ senderFrame: frame }, 'diff', chatId, 'README.md', messageId)).resolves.toBe('patch');
        expect(workspaceForChat).toHaveBeenLastCalledWith(chatId, messageId);
        expect(getWorkspaceGitDiff).toHaveBeenLastCalledWith('/original/workspace', 'README.md');
        await expect(invoke({ senderFrame: frame }, 'list', chatId, '/arbitrary/path')).resolves.toEqual({
            status: 'error',
        });

        workspaceForChat.mockResolvedValue(undefined);
        await expect(invoke({ senderFrame: frame }, 'list', chatId)).resolves.toEqual({ status: 'noWorkspace' });
        await expect(invoke({ senderFrame: frame }, 'diff', chatId, 'README.md')).resolves.toBeNull();
    });
});
