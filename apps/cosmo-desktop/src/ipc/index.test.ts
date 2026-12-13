import { ChatRunRegistry } from 'backend-common/services/ChatRunRegistry';
import 'reflect-metadata';
import { ChatController } from 'backend-common/controllers/ChatController';
import { PowerModeController } from 'backend-common/controllers/PowerModeController';
import { SingleUserAuthContext } from 'core/platform/AuthContext';
import type { PowerModeLayoutRepository } from 'core/repositories/PowerModeLayoutRepository';
import { McpServerController } from 'backend-common/controllers/McpServerController';
import {
    IPC_CONTROLLER_METADATA_KEY,
    IPC_HANDLE_METADATA_KEY,
    IPC_ON_METADATA_KEY,
} from 'backend-common/ipc/Decorators';
import type { ChatService } from 'core/services/ChatService';
import type { McpClientManager } from 'core/services/McpClientManager';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IpcHandlerRegistry } from './index';

const ipcMain = vi.hoisted(() => {
    return {
        handle: vi.fn(),
        on: vi.fn(),
    };
});

vi.mock('electron', () => {
    return {
        ipcMain: ipcMain,
    };
});

describe('IpcHandlerRegistry', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('registers Power Mode on the shared IPC path and validates the arguments', async () => {
        const get = vi.fn().mockResolvedValue(null);
        const repository = { get: get } as unknown as PowerModeLayoutRepository;
        const controller = new PowerModeController(repository, new SingleUserAuthContext(), 'electron-profile');
        new IpcHandlerRegistry([controller]).registerIpcHandlers();

        expect(ipcMain.handle).toHaveBeenCalledExactlyOnceWith('powerMode:layout', expect.any(Function));
        const [, invoke] = ipcMain.handle.mock.calls[0];
        await expect(invoke({}, { action: 'get', profile: 'other' })).rejects.toThrow();
        expect(get).not.toHaveBeenCalled();
        await expect(invoke({}, { action: 'get' })).resolves.toEqual({
            status: 'loaded',
            profile: 'electron-profile',
            stored: null,
        });
    });

    it('registers handle and on handlers and appends the event as the last arg', async () => {
        class ExampleController {
            handleMethod = vi.fn();
            onMethod = vi.fn();
        }

        Reflect.defineMetadata(IPC_CONTROLLER_METADATA_KEY, 'example', ExampleController);
        Reflect.defineMetadata(IPC_HANDLE_METADATA_KEY, { handleMethod: 'get' }, ExampleController);
        Reflect.defineMetadata(IPC_ON_METADATA_KEY, { onMethod: 'send' }, ExampleController);

        const controller = new ExampleController();
        const registry = new IpcHandlerRegistry([controller]);
        registry.registerIpcHandlers();

        expect(ipcMain.handle).toHaveBeenCalledWith('example:get', expect.any(Function));
        expect(ipcMain.on).toHaveBeenCalledWith('example:send', expect.any(Function));

        const invokeListener = (ipcMain.handle as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1];
        const event = { sender: {} } as never;
        await invokeListener(event, 'a', 1);
        expect(controller.handleMethod).toHaveBeenCalledWith('a', 1, event);
    });

    it('throws when the registered method is not a function', async () => {
        class BadController {
            notAFunction = 123;
        }

        Reflect.defineMetadata(IPC_CONTROLLER_METADATA_KEY, 'bad', BadController);
        Reflect.defineMetadata(IPC_HANDLE_METADATA_KEY, { notAFunction: 'boom' }, BadController);

        const controller = new BadController();
        const registry = new IpcHandlerRegistry([controller as never]);
        registry.registerIpcHandlers();

        const invokeListener = (ipcMain.handle as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1];
        await expect(invokeListener({} as never)).rejects.toThrow("IPC handler 'bad:boom' is not a function.");
    });

    it('ignores controllers without a prefix', () => {
        class NoPrefixController {
            method = vi.fn();
        }

        Reflect.defineMetadata(IPC_HANDLE_METADATA_KEY, { method: 'noop' }, NoPrefixController);

        const controller = new NoPrefixController();
        const registry = new IpcHandlerRegistry([controller as never]);
        registry.registerIpcHandlers();

        expect(ipcMain.handle).not.toHaveBeenCalled();
        expect(ipcMain.on).not.toHaveBeenCalled();
    });

    it('opens desktop MCP OAuth only for a valid server ID and cancels when launching fails', async () => {
        const authorizationUrl = 'https://example.com/authorize';
        const serverId = '41079f8b-5c13-44cd-90c5-5fd16a25660c';
        const startOAuth = vi.fn().mockResolvedValue(authorizationUrl);
        const cancelOAuth = vi.fn();
        const openOAuthPage = vi.fn().mockResolvedValue(undefined);
        const manager = { startOAuth: startOAuth, cancelOAuth: cancelOAuth } as unknown as McpClientManager;
        const registry = new IpcHandlerRegistry([new McpServerController({} as never, manager, openOAuthPage)]);
        registry.registerIpcHandlers();
        const listener = ipcMain.handle.mock.calls.find(([channel]) => {
            return channel === 'mcpServer:startOAuth';
        })![1];

        await expect(listener({}, 'bad-id')).rejects.toThrow();
        expect(startOAuth).not.toHaveBeenCalled();
        expect(openOAuthPage).not.toHaveBeenCalled();
        await expect(listener({}, serverId)).resolves.toBeNull();
        expect(openOAuthPage).toHaveBeenCalledWith(authorizationUrl);
        expect(cancelOAuth).not.toHaveBeenCalled();

        openOAuthPage.mockRejectedValueOnce(new Error('Browser unavailable'));
        await expect(listener({}, serverId)).rejects.toThrow('Could not open the browser for MCP sign-in.');
        expect(cancelOAuth).toHaveBeenCalledWith(serverId);
    });

    it('normalizes chat agent selections through IPC and propagates validation and service errors', async () => {
        const service = {
            updateSelectedAgentForChat: vi.fn().mockResolvedValue(undefined),
        } as unknown as ChatService;
        const registry = new IpcHandlerRegistry([
            new ChatController(service, { runs: new ChatRunRegistry() } as never),
        ]);
        registry.registerIpcHandlers();
        const listener = ipcMain.handle.mock.calls.find(([channel]) => {
            return channel === 'chat:updateSelectedAgentForChat';
        })![1];

        await listener({}, 'chat-1', { selectedAgentId: '', selectedRuntime: 'agent' });
        expect(service.updateSelectedAgentForChat).toHaveBeenCalledWith('chat-1', {
            selectedAgentId: null,
            selectedRuntime: 'agent',
        });

        await expect(listener({}, 'chat-1', { selectedAgentId: 123, selectedRuntime: 'agent' })).rejects.toThrow();
        await expect(listener({}, '', { selectedAgentId: null, selectedRuntime: 'model' })).rejects.toThrow();
        expect(service.updateSelectedAgentForChat).toHaveBeenCalledTimes(1);

        vi.mocked(service.updateSelectedAgentForChat).mockRejectedValueOnce(new Error('Database unavailable'));
        await expect(listener({}, 'chat-1', { selectedAgentId: null, selectedRuntime: 'model' })).rejects.toThrow(
            'Database unavailable',
        );
    });
});
