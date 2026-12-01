import { createMCPClient } from '@ai-sdk/mcp';
import { describe, expect, it, vi } from 'vitest';
import { AcpAgentRuntimeService } from './AcpAgentRuntimeService';

describe('ACP MCP selection', () => {
    it('intersects selected tools with persona servers and reuses the filtered session', async () => {
        const agent = {
            enabled: true,
            name: 'agent',
            command: 'agent',
            args: [] as string[],
            env: {},
            defaultCwd: '/tmp',
            mcpServerIds: ['allowed', 'denied'],
        };
        const servers = {
            allowed: {
                id: 'allowed',
                name: 'Allowed',
                enabled: true,
                transportType: 'http',
                config: { url: 'https://example.com' },
            },
            denied: {
                id: 'denied',
                name: 'Denied',
                enabled: true,
                transportType: 'http',
                config: { url: 'https://example.com' },
            },
        };
        const upstream = {
            listTools: vi.fn().mockResolvedValue({
                tools: [
                    { name: 'read', inputSchema: { type: 'object' } },
                    { name: 'write', inputSchema: { type: 'object' } },
                ],
            }),
            callTool: vi.fn().mockResolvedValue({ content: [] }),
        };
        const service = new AcpAgentRuntimeService(
            { getRuntimeConfig: vi.fn().mockResolvedValue(agent) } as never,
            {
                getById: vi.fn(async (id: keyof typeof servers) => {
                    return servers[id];
                }),
            } as never,
            {
                getClient: vi.fn(() => {
                    return upstream;
                }),
            } as never,
        );
        let url = '';
        const cleanup = vi.fn();
        const create = vi
            .spyOn(
                service as unknown as { createProcessProvider: (...args: never[]) => never },
                'createProcessProvider',
            )
            .mockImplementation(((settings: { session: { mcpServers: { name: string; url: string }[] } }) => {
                expect(
                    settings.session.mcpServers.map((server) => {
                        return server.name;
                    }),
                ).toEqual(['Allowed']);
                url = settings.session.mcpServers[0].url;
                return {
                    initSession: vi.fn().mockResolvedValue({}),
                    cleanup: cleanup,
                    languageModel: vi.fn(),
                    authenticate: vi.fn(),
                };
            }) as never);
        const selection = [
            { serverId: 'allowed', name: 'read' },
            { serverId: 'denied', name: 'write' },
        ];
        const provider = await service.createProvider('a', null, 'chat', ['allowed'], selection);
        const client = await createMCPClient({ transport: { type: 'http', url: url } });
        try {
            expect(
                (await client.listTools()).tools.map((tool) => {
                    return tool.name;
                }),
            ).toEqual(['read']);
            await expect(client.callTool({ name: 'write' })).rejects.toThrow();
            await client.callTool({ name: 'read' });
            expect(upstream.callTool).toHaveBeenCalledTimes(1);
            provider.cleanup();
            const reused = await service.createProvider('a', null, 'chat', ['allowed'], selection);
            expect(create).toHaveBeenCalledTimes(1);
            reused.cleanup();
            service.stopAgent('a');
            expect(cleanup).toHaveBeenCalledOnce();
        } finally {
            await client.close();
            service.stopAgent('a');
        }
    });
});
