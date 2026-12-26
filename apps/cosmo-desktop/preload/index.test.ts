import {
    FILE_PREVIEW_CHANNEL,
    OPEN_LOCAL_FILE_CHANNEL,
    WORKSPACE_GIT_CHANNEL,
    WORKSPACE_TREE_CHANNEL,
} from 'contracts/desktop-api';
import { describe, expect, it, vi } from 'vitest';

const exposeInMainWorld = vi.fn();
const invoke = vi.fn();
const send = vi.fn();
const on = vi.fn();
const removeAllListeners = vi.fn();

vi.mock('electron', () => {
    return {
        contextBridge: {
            exposeInMainWorld: exposeInMainWorld,
        },
        ipcRenderer: {
            invoke: invoke,
            send: send,
            on: on,
            removeAllListeners: removeAllListeners,
        },
    };
});

vi.mock('electron-log/renderer', () => {
    return {
        default: {
            scope: vi.fn(() => {
                return {
                    info: vi.fn(),
                };
            }),
        },
    };
});

describe('preload index', () => {
    it('exposes the API surface to the renderer', async () => {
        const { rpcApi } = await import('./rpc-api');
        await import('./index');

        expect(exposeInMainWorld).toHaveBeenCalledWith('api', {
            ...rpcApi,
            openNotificationSettings: expect.any(Function),
            openLocalFile: expect.any(Function),
            filePreview: expect.any(Function),
            listWorkspaceFiles: expect.any(Function),
            listWorkspaceGitChanges: expect.any(Function),
            getWorkspaceGitDiff: expect.any(Function),
        });
        expect(Object.keys(rpcApi)).toEqual([
            'chat',
            'modelProvider',
            'message',
            'persona',
            'skill',
            'command',
            'mcpServer',
            'webSearch',
            'workflow',
            'acpAgent',
            'task',
            'workspace',
            'workspaceMemory',
            'user',
            'guardrails',
            'notification',
            'powerMode',
            'streaming',
        ]);
        expect(rpcApi).not.toHaveProperty('ipcRenderer');

        const [, api] = exposeInMainWorld.mock.calls[0];
        invoke.mockResolvedValueOnce({ items: [], unread: 0 });
        await expect(api.notification.inbox({ action: 'list' })).resolves.toEqual({ items: [], unread: 0 });
        expect(invoke).toHaveBeenCalledWith('notification:inbox', { action: 'list' });
        invoke.mockResolvedValueOnce({ status: 'loaded', stored: null });
        await expect(api.powerMode.layout({ action: 'get' })).resolves.toMatchObject({ status: 'loaded' });
        expect(invoke).toHaveBeenCalledWith('powerMode:layout', { action: 'get' });
        invoke.mockResolvedValue(true);

        await expect(api.openNotificationSettings()).resolves.toBe(true);
        expect(invoke).toHaveBeenCalledWith('desktop:openNotificationSettings');
        await expect(api.openLocalFile('file:///tmp/report.md')).resolves.toBe(true);
        expect(invoke).toHaveBeenCalledWith(OPEN_LOCAL_FILE_CHANNEL, 'file:///tmp/report.md');
        const request = { action: 'read', id: 'e7fc0ca7-1436-4fbe-88da-3710a936b867' };
        invoke.mockResolvedValue({ status: 'closed' });
        await expect(api.filePreview(request)).resolves.toEqual({ status: 'closed' });
        expect(invoke).toHaveBeenCalledWith(FILE_PREVIEW_CHANNEL, request);
        invoke.mockResolvedValue({ status: 'unavailable' });
        await expect(api.listWorkspaceFiles('chat-id', ['src'])).resolves.toEqual({ status: 'unavailable' });
        expect(invoke).toHaveBeenCalledWith(WORKSPACE_TREE_CHANNEL, 'chat-id', ['src']);
        invoke.mockResolvedValue({ status: 'listed', files: [] });
        await expect(api.listWorkspaceGitChanges('chat-id')).resolves.toEqual({ status: 'listed', files: [] });
        expect(invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNEL, 'list', 'chat-id');
        invoke.mockResolvedValue('patch');
        await expect(api.getWorkspaceGitDiff('chat-id', 'README.md')).resolves.toBe('patch');
        expect(invoke).toHaveBeenCalledWith(WORKSPACE_GIT_CHANNEL, 'diff', 'chat-id', 'README.md');
    });

    it('wires streaming listeners and removes them', async () => {
        const { rpcApi } = await import('./rpc-api');

        const onDataListener = vi.fn();
        rpcApi.streaming.onData('chan', onDataListener);
        expect(on).toHaveBeenCalledWith('chan-data', expect.any(Function));
        const onDataSubscription = on.mock.calls.find(([channel]) => {
            return channel === 'chan-data';
        })?.[1];
        expect(onDataSubscription).toEqual(expect.any(Function));
        (onDataSubscription as unknown as (event: unknown, data: unknown) => void)({}, { chunk: 1 });
        expect(onDataListener).toHaveBeenCalledWith({ chunk: 1 });

        const onEndListener = vi.fn();
        rpcApi.streaming.onEnd('chan', onEndListener);
        expect(on).toHaveBeenCalledWith('chan-end', onEndListener);

        const onErrorListener = vi.fn();
        rpcApi.streaming.onError('chan', onErrorListener);
        expect(on).toHaveBeenCalledWith('chan-error', expect.any(Function));

        const subscription = on.mock.calls.find(([channel]) => {
            return channel === 'chan-error';
        })?.[1];
        expect(subscription).toEqual(expect.any(Function));
        (subscription as unknown as (event: unknown, error: unknown) => void)({}, 'boom');
        expect(onErrorListener).toHaveBeenCalledWith('boom');

        rpcApi.streaming.removeListeners('chan');
        expect(removeAllListeners).toHaveBeenCalledWith('chan-error');
        expect(removeAllListeners).toHaveBeenCalledWith('chan-end');
        expect(removeAllListeners).toHaveBeenCalledWith('chan-data');
    });
});
