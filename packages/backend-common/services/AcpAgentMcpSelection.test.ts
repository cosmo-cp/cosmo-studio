import { createMCPClient } from '@ai-sdk/mcp';
import { describe, expect, it, vi } from 'vitest';
import { AcpAgentRuntimeService } from './AcpAgentRuntimeService';

describe.each([
    { scenario: 'persona restriction', serverIds: ['allowed'], signedIn: false },
    { scenario: 'tool selection', serverIds: ['allowed', 'denied'], signedIn: false, excludeDeniedTools: true },
    { scenario: 'unavailable server', serverIds: ['allowed', 'denied'], signedIn: false },
    { scenario: 'signed-in HTTP server', serverIds: ['allowed', 'denied'], signedIn: true },
])('ACP MCP selection ($scenario)', ({ serverIds, signedIn, excludeDeniedTools }) => {
    it('routes through the Cosmo client and reuses the session', async () => {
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
                name: 'Allowed Server',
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
                getConnectionStatus: vi.fn((id: string) => {
                    return { state: 'connected', signedIn: signedIn && id === 'allowed' };
                }),
                getClient: vi.fn((id: string) => {
                    return id === 'allowed' || excludeDeniedTools ? upstream : undefined;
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
            .mockImplementation(((settings: { session: { mcpServers: { url: string }[] } }) => {
                expect(settings.session.mcpServers).toEqual([
                    {
                        type: 'http',
                        name: 'Allowed-Server',
                        url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:/),
                        headers: [],
                    },
                    ...(signedIn ? [{ type: 'http', name: 'Denied', url: 'https://example.com', headers: [] }] : []),
                ]);
                url = settings.session.mcpServers[0].url;
                return {
                    initSession: vi.fn().mockResolvedValue({}),
                    cleanup: cleanup,
                    languageModel: vi.fn(),
                    authenticate: vi.fn(),
                };
            }) as never);
        const selection = signedIn
            ? undefined
            : [
                  { serverId: 'allowed', name: 'read' },
                  ...(excludeDeniedTools ? [] : [{ serverId: 'denied', name: 'write' }]),
              ];
        const provider = await service.createProvider('a', null, 'chat', serverIds, selection);
        const client = await createMCPClient({ transport: { type: 'http', url: url } });
        try {
            expect(
                (await client.listTools()).tools.map((tool) => {
                    return tool.name;
                }),
            ).toEqual(signedIn ? ['read', 'write'] : ['read']);
            if (signedIn) {
                await client.callTool({ name: 'write' });
            } else {
                await expect(client.callTool({ name: 'write' })).rejects.toThrow();
            }
            await client.callTool({ name: 'read' });
            expect(upstream.callTool).toHaveBeenCalledTimes(signedIn ? 2 : 1);
            provider.cleanup();
            const reused = await service.createProvider('a', null, 'chat', serverIds, selection);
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
