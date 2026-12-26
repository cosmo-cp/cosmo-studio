import { NotificationController } from 'backend-common/controllers/NotificationController';
import { PowerModeController } from 'backend-common/controllers/PowerModeController';
import { SingleUserAuthContext } from 'core/platform/AuthContext';
import type { PowerModeLayoutRepository } from 'core/repositories/PowerModeLayoutRepository';
import type { PowerModeLayout } from 'core/types/power-mode';
import { McpServerController } from 'backend-common/controllers/McpServerController';
import type { McpClientManager } from 'core/services/McpClientManager';
import type { Request, Response } from 'express';
import { deserialize, serialize } from 'superjson';
import { describe, expect, it, vi } from 'vitest';
import { RpcController } from './RpcController';

const getAll = vi.hoisted(() => {
    return vi.fn();
});

const mockRequest = { headers: { host: '127.0.0.1:3000' } } as unknown as Request;

vi.mock('./http-container', () => {
    return { httpContainer: { getAll: getAll } };
});

describe('MCP OAuth RPC', () => {
    it('validates the server ID and returns the consent URL in the normal RPC envelope', async () => {
        const url = 'https://example.com/authorize';
        const serverId = '41079f8b-5c13-44cd-90c5-5fd16a25660c';
        const startOAuth = vi.fn().mockResolvedValue(url);
        const manager = { startOAuth: startOAuth } as unknown as McpClientManager;
        getAll.mockReturnValue([new McpServerController({} as never, manager)]);
        const rpc = new RpcController();
        const status = vi.fn();
        const response = { status: status } as unknown as Response;

        const invalid = await rpc.invoke('mcpServer', 'startOAuth', { args: ['invalid'] }, mockRequest, response);
        expect(status).toHaveBeenLastCalledWith(400);
        expect(deserialize(invalid as Parameters<typeof deserialize>[0])).toMatchObject({
            ok: false,
            error: { code: 'BAD_REQUEST' },
        });
        expect(startOAuth).not.toHaveBeenCalled();

        const valid = await rpc.invoke('mcpServer', 'startOAuth', { args: [serverId] }, mockRequest, response);
        expect(status).toHaveBeenLastCalledWith(200);
        expect(deserialize(valid as Parameters<typeof deserialize>[0])).toEqual({ ok: true, result: url });
        expect(startOAuth).toHaveBeenCalledWith(serverId);
    });
});

it('rejects forged notification ownership and exposes only validated inbox operations', async () => {
    const inbox = vi.fn().mockResolvedValue({ items: [], unread: 0 });
    getAll.mockReturnValue([new NotificationController({ inbox: inbox } as never)]);
    const rpc = new RpcController();
    const status = vi.fn();
    const response = { status: status } as unknown as Response;
    await rpc.invoke(
        'notification',
        'inbox',
        serialize({ args: [{ action: 'list', userId: 'other' }] }),
        mockRequest,
        response,
    );
    expect(status).toHaveBeenLastCalledWith(400);
    expect(inbox).not.toHaveBeenCalled();
    await rpc.invoke('notification', 'inbox', serialize({ args: [{ action: 'read', id: 1 }] }), mockRequest, response);
    expect(status).toHaveBeenLastCalledWith(200);
    expect(inbox).toHaveBeenCalledExactlyOnceWith({ action: 'read', id: 1 });
});

describe('Power Mode layout RPC', () => {
    const panelId = 'e7fc0ca7-1436-4fbe-88da-3710a936b867';
    const layout: PowerModeLayout = {
        version: 1,
        activeId: panelId,
        panels: [{ id: panelId, chatId: null }],
        preset: 'horizontal',
    };

    it('validates requests and returns the saved layout and revision conflicts', async () => {
        const stored = { layout: layout, revision: 2 };
        const get = vi.fn().mockResolvedValue(stored);
        const save = vi.fn().mockResolvedValueOnce(3).mockResolvedValueOnce(undefined);
        const repository = { get: get, save: save } as unknown as PowerModeLayoutRepository;
        getAll.mockReturnValue([new PowerModeController(repository, new SingleUserAuthContext())]);
        const rpc = new RpcController();
        const status = vi.fn();
        const response = { status: status } as unknown as Response;
        const invoke = async (request: unknown) => {
            const output = await rpc.invoke(
                'powerMode',
                'layout',
                serialize({ args: [request] }),
                mockRequest,
                response,
            );
            return deserialize(output as Parameters<typeof deserialize>[0]);
        };

        expect(await invoke({ action: 'get', profile: 'other' })).toMatchObject({
            ok: false,
            error: { code: 'BAD_REQUEST' },
        });
        expect(status).toHaveBeenLastCalledWith(400);
        expect(await invoke({ action: 'save', revision: -1, layout: layout })).toMatchObject({
            ok: false,
            error: { code: 'BAD_REQUEST' },
        });
        expect(get).not.toHaveBeenCalled();
        expect(save).not.toHaveBeenCalled();

        expect(await invoke({ action: 'get' })).toEqual({
            ok: true,
            result: { status: 'loaded', stored: stored },
        });
        const request = { action: 'save', layout: layout, revision: 2 };
        expect(await invoke(request)).toEqual({ ok: true, result: { status: 'saved', revision: 3 } });
        expect(save).toHaveBeenLastCalledWith(layout, 2);
        expect(await invoke(request)).toEqual({ ok: true, result: { status: 'conflict', stored: stored } });
    });

    it('rejects a non-local identity before accessing the repository', async () => {
        const get = vi.fn();
        const repository = { get: get } as unknown as PowerModeLayoutRepository;
        const auth = new SingleUserAuthContext();
        const identity = auth.getCurrentIdentity();
        vi.spyOn(auth, 'getCurrentIdentity').mockReturnValue({ ...identity, userId: panelId });
        getAll.mockReturnValue([new PowerModeController(repository, auth)]);
        const rpc = new RpcController();
        const response = { status: vi.fn() } as unknown as Response;
        const output = await rpc.invoke('powerMode', 'layout', { args: [{ action: 'get' }] }, mockRequest, response);
        expect(deserialize(output as Parameters<typeof deserialize>[0])).toEqual({
            ok: true,
            result: { status: 'error' },
        });
        expect(get).not.toHaveBeenCalled();
    });
});
