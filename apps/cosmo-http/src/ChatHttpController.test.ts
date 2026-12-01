import { EventEmitter } from 'node:events';
import { ChatRunRegistry } from 'backend-common/services/ChatRunRegistry';
import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatHttpController } from './ChatHttpController';

const mocks = vi.hoisted(() => {
    return { get: vi.fn(), pipe: vi.fn() };
});
vi.mock('./http-container', () => {
    return { httpContainer: { get: mocks.get } };
});
vi.mock('ai', () => {
    return { pipeUIMessageStreamToResponse: mocks.pipe };
});

function response() {
    const res = new EventEmitter() as EventEmitter & {
        status: ReturnType<typeof vi.fn>;
        json: ReturnType<typeof vi.fn>;
        writableFinished: boolean;
    };
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn();
    res.writableFinished = false;
    return res;
}

beforeEach(() => {
    return vi.resetAllMocks();
});

describe('ChatHttpController run ownership', () => {
    it('rejects overlaps and holds the reservation until the response finishes', async () => {
        let finish!: () => void;
        const pending = new Promise<void>((resolve) => {
            finish = resolve;
        });
        const service = {
            runs: new ChatRunRegistry(),
            createMessageStream: vi.fn().mockResolvedValue(new ReadableStream()),
        };
        mocks.get.mockReturnValueOnce(service).mockReturnValueOnce({ getChatById: vi.fn().mockResolvedValue(null) });
        mocks.pipe.mockReturnValue(pending);
        const controller = new ChatHttpController();
        const body = {
            id: 'one',
            messages: [] as never[],
            metadata: { modelId: 'provider:model', reasoningEffort: 'high' },
        };
        const firstResponse = response();
        const first = controller.sendMessage(body, {} as Request, firstResponse as unknown as Response);
        await vi.waitFor(() => {
            return expect(mocks.pipe).toHaveBeenCalledTimes(1);
        });
        expect(service.createMessageStream).toHaveBeenCalledWith(
            expect.objectContaining({ reasoningEffort: 'high' }),
            expect.any(AbortSignal),
        );
        const secondResponse = response();
        await controller.sendMessage(body, {} as Request, secondResponse as unknown as Response);
        expect(secondResponse.status).toHaveBeenCalledWith(409);
        firstResponse.emit('close');
        expect(service.createMessageStream.mock.calls[0][1].aborted).toBe(true);
        expect(service.runs.start('one')).toBeNull();
        finish();
        await first;
        expect(service.runs.start('one')).not.toBeNull();
    });

    it('rejects invalid reasoning effort at the HTTP boundary', async () => {
        mocks.get.mockReturnValueOnce({ runs: new ChatRunRegistry() }).mockReturnValueOnce({ getChatById: vi.fn() });
        const controller = new ChatHttpController();
        await expect(
            controller.sendMessage(
                { id: 'one', messages: [], metadata: { modelId: 'provider:model', reasoningEffort: 'invalid' } },
                {} as Request,
                response() as unknown as Response,
            ),
        ).rejects.toThrow();
    });

    it('translates WorkspaceBusyError to 409 Conflict', async () => {
        const error = new Error('Workspace is currently in use by another session');
        error.name = 'WorkspaceBusyError';
        const service = {
            runs: new ChatRunRegistry(),
            createMessageStream: vi.fn().mockRejectedValue(error),
        };
        mocks.get.mockReturnValueOnce(service).mockReturnValueOnce({ getChatById: vi.fn().mockResolvedValue(null) });
        const controller = new ChatHttpController();
        const body = {
            id: 'ws-chat',
            messages: [] as never[],
            metadata: {
                modelId: 'provider:model',
                workspaceId: 'ws-123',
                runtime: 'agent',
                agentId: 'agent-1',
                mcpTools: [{ serverId: 's1', name: 'read' }],
                agentThoughtLevel: { id: 'effort', value: 'maximum' },
                agentModel: { id: 'model', value: 'two' },
            },
        };
        const res = response();
        await controller.sendMessage(body, {} as Request, res as unknown as Response);

        expect(service.createMessageStream).toHaveBeenCalledWith(
            expect.objectContaining({
                runtime: 'agent',
                mcpTools: [{ serverId: 's1', name: 'read' }],
                agentThoughtLevel: { id: 'effort', value: 'maximum' },
                agentModel: { id: 'model', value: 'two' },
            }),
            expect.any(AbortSignal),
        );
        expect(res.status).toHaveBeenCalledWith(409);
        expect(res.json).toHaveBeenCalledWith({ error: error.message });
    });
});
