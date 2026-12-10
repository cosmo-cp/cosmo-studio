import { McpServerController } from 'backend-common/controllers/McpServerController';
import type { McpClientManager } from 'core/services/McpClientManager';
import type { Response } from 'express';
import { deserialize } from 'superjson';
import { describe, expect, it, vi } from 'vitest';
import { RpcController } from './RpcController';

const getAll = vi.hoisted(() => {
    return vi.fn();
});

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

        const invalid = await rpc.invoke('mcpServer', 'startOAuth', { args: ['invalid'] }, response);
        expect(status).toHaveBeenLastCalledWith(400);
        expect(deserialize(invalid as Parameters<typeof deserialize>[0])).toMatchObject({
            ok: false,
            error: { code: 'BAD_REQUEST' },
        });
        expect(startOAuth).not.toHaveBeenCalled();

        const valid = await rpc.invoke('mcpServer', 'startOAuth', { args: [serverId] }, response);
        expect(status).toHaveBeenLastCalledWith(200);
        expect(deserialize(valid as Parameters<typeof deserialize>[0])).toEqual({ ok: true, result: url });
        expect(startOAuth).toHaveBeenCalledWith(serverId);
    });
});
