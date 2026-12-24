import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcpAgentRuntimeService } from './AcpAgentRuntimeService';

vi.mock('core/services/AcpNodeRuntime', () => {
    return {
        ensureAcpNodeRuntime: vi
            .fn()
            .mockResolvedValue({ node: '/runtime/node', npx: '/runtime/npx-cli.js', bin: '/runtime' }),
        nodeRuntimeEnv: vi.fn().mockReturnValue({ PATH: '/runtime' }),
    };
});

describe('ACP process leases', () => {
    afterEach(() => {
        return vi.useRealTimers();
    });

    it('serializes persona MCP servers with portable session identifiers', async () => {
        const cwd = process.cwd();
        const command = path.join(cwd, 'mcp-server');
        const remoteUrl = 'https://example.com/mcp';
        const servers = [
            {
                id: 'local',
                name: '本地',
                transportType: 'stdio',
                config: { command: command, args: ['--stdio'], env: { MCP_MODE: 'test' }, cwd: cwd },
            },
            { id: 'default', name: 'Default', transportType: 'stdio', config: { command: command } },
            {
                id: 'http',
                name: 'Remote.Server',
                transportType: 'http',
                config: { url: remoteUrl, headers: { 'X-Mode': 'test' } },
            },
            { id: 'sse', name: 'Remote-Server', transportType: 'sse', config: { url: remoteUrl } },
        ];
        const service = new AcpAgentRuntimeService(
            {
                getRuntimeConfig: vi.fn().mockResolvedValue({
                    enabled: true,
                    command: 'agent',
                    defaultCwd: cwd,
                    mcpServerIds: [],
                }),
            } as never,
            {
                getById: vi.fn(async (id: string) => {
                    const server = servers.find((candidate) => {
                        return candidate.id === id;
                    });
                    return server && { ...server, enabled: true };
                }),
            } as never,
            { getConnectionStatus: vi.fn().mockReturnValue({ state: 'connected' }) } as never,
        );
        const create = vi
            .spyOn(
                service as unknown as { createProcessProvider: (...args: never[]) => never },
                'createProcessProvider',
            )
            .mockReturnValue({ initSession: vi.fn().mockResolvedValue({}), cleanup: vi.fn() } as never);

        await service.createProvider('agent', null, 'chat', ['local', 'default', 'http', 'sse']);
        try {
            expect(create).toHaveBeenCalledWith(
                expect.objectContaining({
                    session: {
                        cwd: cwd,
                        mcpServers: [
                            {
                                name: 'mcp-server',
                                command: command,
                                args: ['--stdio'],
                                env: [{ name: 'MCP_MODE', value: 'test' }],
                                cwd: cwd,
                            },
                            { name: 'Default', command: command, args: [], env: [] },
                            {
                                type: 'http',
                                name: 'Remote-Server-2',
                                url: remoteUrl,
                                headers: [{ name: 'X-Mode', value: 'test' }],
                            },
                            { type: 'sse', name: 'Remote-Server', url: remoteUrl, headers: [] },
                        ],
                    },
                }),
            );
        } finally {
            service.stopAgent('agent');
        }
    });

    it.each(['sign-in-required', 'signing-in', 'error'])(
        'starts a local session with a server in state %s omitted and includes it after reconnection',
        async (state) => {
            const server = {
                id: 'zoho',
                name: 'zoho-social',
                enabled: true,
                transportType: 'http',
                config: { url: 'https://example.com/zoho' },
            };
            const getConnectionStatus = vi.fn().mockReturnValue({ state: state });
            const service = new AcpAgentRuntimeService(
                {
                    getRuntimeConfig: vi.fn().mockResolvedValue({
                        enabled: true,
                        command: 'agent',
                        defaultCwd: process.cwd(),
                    }),
                } as never,
                {
                    getAllEnabled: vi.fn().mockResolvedValue([server]),
                    getById: vi.fn().mockResolvedValue(server),
                } as never,
                { getConnectionStatus: getConnectionStatus } as never,
            );
            const create = vi
                .spyOn(
                    service as unknown as { createProcessProvider: (...args: never[]) => never },
                    'createProcessProvider',
                )
                .mockImplementation(() => {
                    return { initSession: vi.fn().mockResolvedValue({}), cleanup: vi.fn() } as never;
                });

            try {
                const local = await service.createProvider('a', null, 'chat', null);
                expect(create).toHaveBeenCalledExactlyOnceWith(
                    expect.objectContaining({ session: { cwd: process.cwd(), mcpServers: [] } }),
                );
                local.cleanup();

                getConnectionStatus.mockReturnValue({ state: 'connected' });
                await service.createProvider('a', null, 'chat', null);
                expect(create).toHaveBeenNthCalledWith(
                    2,
                    expect.objectContaining({
                        session: {
                            cwd: process.cwd(),
                            mcpServers: [expect.objectContaining({ name: 'zoho-social' })],
                        },
                    }),
                );
            } finally {
                service.stopAgent('a');
            }
        },
    );

    it.each([
        ["The MCP server 'zoho-social' failed to initialize: Unauthorized.", true],
        ["The MCP server 'agent-managed' failed to initialize: Unauthorized.", false],
        ['Agent authentication failed.', false],
    ])('isolates only configured servers when startup reports %s', async (message, shouldRetry) => {
        const servers = ['zoho-social', 'healthy'].map((name) => {
            return {
                id: name,
                name: name,
                enabled: true,
                transportType: 'http',
                config: { url: `https://example.com/${name}` },
            };
        });
        const service = new AcpAgentRuntimeService(
            {
                getRuntimeConfig: vi.fn().mockResolvedValue({
                    enabled: true,
                    command: 'agent',
                    defaultCwd: process.cwd(),
                    mcpServerIds: servers.map((server) => {
                        return server.id;
                    }),
                }),
            } as never,
            {
                getById: vi.fn(async (id: string) => {
                    return servers.find((server) => {
                        return server.id === id;
                    });
                }),
            } as never,
            { getConnectionStatus: vi.fn().mockReturnValue({ state: 'disconnected' }) } as never,
        );
        const failure = new Error(message);
        const failed = { initSession: vi.fn().mockRejectedValue(failure), cleanup: vi.fn() };
        const working = { initSession: vi.fn().mockResolvedValue({}), cleanup: vi.fn() };
        const create = vi
            .spyOn(
                service as unknown as { createProcessProvider: (...args: never[]) => never },
                'createProcessProvider',
            )
            .mockReturnValueOnce(failed as never)
            .mockReturnValue(working as never);

        try {
            const provider = service.createProvider('a', null, 'chat');
            if (shouldRetry) {
                (await provider).cleanup();
                expect(create).toHaveBeenNthCalledWith(
                    2,
                    expect.objectContaining({
                        session: {
                            cwd: process.cwd(),
                            mcpServers: [expect.objectContaining({ name: 'healthy' })],
                        },
                    }),
                );
                await service.createProvider('a', null, 'chat');
                expect(create).toHaveBeenCalledTimes(2);
            } else {
                await expect(provider).rejects.toBe(failure);
                expect(create).toHaveBeenCalledOnce();
            }
            expect(failed.cleanup).toHaveBeenCalledOnce();
        } finally {
            service.stopAgent('a');
        }
    });

    it('runs concurrent requests separately and reuses only idle processes until their timeout', async () => {
        vi.useFakeTimers();
        const config = {
            enabled: true,
            name: 'agent',
            command: 'agent',
            args: [] as string[],
            env: {},
            defaultCwd: '/tmp',
            mcpServerIds: [] as string[],
        };
        const agents = { getRuntimeConfig: vi.fn().mockResolvedValue(config) };
        const service = new AcpAgentRuntimeService(agents as never, {} as never, {} as never);
        const providers: { initSession: ReturnType<typeof vi.fn>; cleanup: ReturnType<typeof vi.fn> }[] = [];
        vi.spyOn(
            service as unknown as { createProcessProvider: (...args: never[]) => never },
            'createProcessProvider',
        ).mockImplementation(() => {
            const provider = {
                initSession: vi.fn().mockResolvedValue({}),
                cleanup: vi.fn(),
                languageModel: vi.fn(),
                authenticate: vi.fn(),
            };
            providers.push(provider);
            return provider as never;
        });
        const first = await service.createProvider('a', null, 'chat');
        const second = await service.createProvider('a', null, 'chat');
        expect(providers).toHaveLength(2);
        first.cleanup();
        first.cleanup();
        vi.advanceTimersByTime(299999);
        const reused = await service.createProvider('a', null, 'chat');
        vi.advanceTimersByTime(1);
        expect(providers[0].cleanup).not.toHaveBeenCalled();
        reused.cleanup();
        second.cleanup();
        vi.advanceTimersByTime(300000);
        expect(providers[0].cleanup).toHaveBeenCalledTimes(1);
        expect(providers[1].cleanup).toHaveBeenCalledTimes(1);
    });
    it('discovers and validates thought levels on the reused session', async () => {
        const service = new AcpAgentRuntimeService(
            {
                getRuntimeConfig: vi
                    .fn()
                    .mockResolvedValue({ enabled: true, name: 'agent', command: 'agent', defaultCwd: '/tmp' }),
            } as never,
            {} as never,
            {} as never,
        );
        const setConfigOption = vi.fn().mockResolvedValue({});
        const getConfigOptions = vi.fn().mockReturnValue([
            {
                id: 'thought',
                type: 'select',
                currentValue: 'low',
                options: [
                    { value: 'low', name: 'Low' },
                    { group: 'more', options: [{ value: 'max', name: 'Maximum' }] },
                ],
            },
        ]);
        const create = vi
            .spyOn(
                service as unknown as { createProcessProvider: (...args: never[]) => never },
                'createProcessProvider',
            )
            .mockReturnValue({
                initSession: vi.fn().mockResolvedValue({}),
                cleanup: vi.fn(),
                getConfigOptions: getConfigOptions,
                setConfigOption: setConfigOption,
            } as never);
        const discovery = await service.createProvider('agent', '/tmp', 'chat');
        expect(service.getThoughtOptions(discovery)).toEqual([
            {
                id: 'thought',
                currentValue: 'low',
                options: [
                    { value: 'low', name: 'Low' },
                    { value: 'max', name: 'Maximum' },
                ],
            },
        ]);
        discovery.cleanup();
        const request = await service.createProvider('agent', '/tmp', 'chat');
        expect(create).toHaveBeenCalledTimes(1);
        await service.setThoughtOption(request, { id: 'thought', value: 'max' });
        expect(setConfigOption).toHaveBeenCalledWith('thought', 'max');
        await expect(service.setThoughtOption(request, { id: 'thought', value: 'invalid' })).rejects.toThrow(
            'no longer available',
        );
        request.cleanup();
        service.stopAgent('agent');
    });

    it('validates advertised ACP model configuration before changing it', async () => {
        const service = new AcpAgentRuntimeService({} as never, {} as never, {} as never);
        const setConfigOption = vi.fn().mockResolvedValue({});
        const provider = {
            getConfigOptions: vi.fn().mockReturnValue([
                {
                    id: 'model',
                    type: 'select',
                    currentValue: 'one',
                    options: [
                        { value: 'one', name: 'One' },
                        { value: 'two', name: 'Two' },
                    ],
                },
            ]),
            setConfigOption: setConfigOption,
        };
        expect(await service.getAvailableModels(provider as never)).toEqual([
            {
                id: 'model',
                currentValue: 'one',
                options: [
                    { value: 'one', name: 'One' },
                    { value: 'two', name: 'Two' },
                ],
            },
        ]);
        await service.setModelOption(provider as never, { id: 'model', value: 'one' });
        expect(setConfigOption).not.toHaveBeenCalled();
        await service.setModelOption(provider as never, { id: 'model', value: 'two' });
        expect(setConfigOption).toHaveBeenCalledWith('model', 'two');
        await expect(service.setModelOption(provider as never, { id: 'model', value: 'wrong' })).rejects.toThrow(
            'no longer available',
        );
    });

    it('supports legacy ACP session model lists', async () => {
        const service = new AcpAgentRuntimeService({} as never, {} as never, {} as never);
        const setModel = vi.fn().mockResolvedValue(undefined);
        const provider = {
            getConfigOptions: vi.fn().mockReturnValue([]),
            initSession: vi.fn().mockResolvedValue({
                models: {
                    currentModelId: 'one',
                    availableModels: [
                        { modelId: 'one', name: 'One' },
                        { modelId: 'two', name: 'Two' },
                    ],
                },
            }),
            setModel: setModel,
        };
        expect((await service.getAvailableModels(provider as never))[0].options).toHaveLength(2);
        await service.setModelOption(provider as never, { id: '__acp_legacy_model__', value: 'two' });
        expect(setModel).toHaveBeenCalledWith('two');
        await service.setModelOption(provider as never, { id: '__acp_legacy_model__', value: 'one' });
        expect(setModel).toHaveBeenCalledWith('one');
    });

    it('stops idle and active providers without affecting another agent', async () => {
        vi.useFakeTimers();
        const config = {
            enabled: true,
            name: 'agent',
            command: 'agent',
            args: [] as string[],
            env: {},
            defaultCwd: '/tmp',
        };
        const service = new AcpAgentRuntimeService(
            { getRuntimeConfig: vi.fn().mockResolvedValue(config) } as never,
            {} as never,
            {} as never,
        );
        const providers: { cleanup: ReturnType<typeof vi.fn> }[] = [];
        vi.spyOn(
            service as unknown as { createProcessProvider: (...args: never[]) => never },
            'createProcessProvider',
        ).mockImplementation(() => {
            const provider = { initSession: vi.fn().mockResolvedValue({}), cleanup: vi.fn() };
            providers.push(provider);
            return provider as never;
        });
        const idle = await service.createProvider('a');
        const active = await service.createProvider('a');
        const other = await service.createProvider('b');
        idle.cleanup();
        service.stopAgent('a');
        active.cleanup();
        vi.advanceTimersByTime(300000);
        expect(providers[0].cleanup).toHaveBeenCalledOnce();
        expect(providers[1].cleanup).toHaveBeenCalledOnce();
        expect(providers[2].cleanup).not.toHaveBeenCalled();
        other.cleanup();
    });
    it('cleans up a failed initialization and reports the test failure', async () => {
        const agents = {
            getRuntimeConfig: vi
                .fn()
                .mockResolvedValue({ enabled: true, name: 'agent', command: 'agent', defaultCwd: '/tmp' }),
        };
        const service = new AcpAgentRuntimeService(agents as never, {} as never, {} as never);
        const cleanup = vi.fn();
        vi.spyOn(
            service as unknown as { createProcessProvider: (...args: never[]) => never },
            'createProcessProvider',
        ).mockReturnValue({
            initSession: vi.fn().mockRejectedValue(new Error('startup failed')),
            cleanup: cleanup,
        } as never);
        expect(await service.testAgent('a')).toEqual({ ok: false, message: 'startup failed' });
        expect(cleanup).toHaveBeenCalledOnce();
    });
    it('uses the shared Node runtime for saved registry npx agents', async () => {
        const agents = {
            getRuntimeConfig: vi.fn().mockResolvedValue({
                enabled: true,
                source: 'registry',
                name: 'agent',
                command: 'npx',
                args: ['-y', 'example'],
                env: {},
                defaultCwd: '/tmp',
            }),
        };
        const service = new AcpAgentRuntimeService(agents as never, {} as never, {} as never);
        const create = vi
            .spyOn(
                service as unknown as { createProcessProvider: (...args: never[]) => never },
                'createProcessProvider',
            )
            .mockReturnValue({ initSession: vi.fn().mockResolvedValue({}), cleanup: vi.fn() } as never);
        await service.createProvider('a');
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({
                command: '/runtime/node',
                args: ['/runtime/npx-cli.js', '-y', 'example'],
                env: { PATH: '/runtime' },
            }),
        );
    });
    it('uses the shared Node runtime when testing a manually configured npx agent', async () => {
        const agents = {
            getRuntimeConfig: vi.fn().mockResolvedValue({
                enabled: true,
                source: 'custom',
                name: 'agent',
                command: 'npx',
                args: ['-y', 'example'],
                env: {},
                defaultCwd: '/tmp',
            }),
        };
        const service = new AcpAgentRuntimeService(agents as never, {} as never, {} as never);
        const create = vi
            .spyOn(
                service as unknown as { createProcessProvider: (...args: never[]) => never },
                'createProcessProvider',
            )
            .mockReturnValue({
                initSession: vi.fn().mockResolvedValue({}),
                cleanup: vi.fn(),
            } as never);
        expect(await service.testAgent('a')).toMatchObject({ ok: true });
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({
                command: '/runtime/node',
                args: ['/runtime/npx-cli.js', '-y', 'example'],
                env: { PATH: '/runtime' },
            }),
        );
    });

    it('evicts idle and active providers matching a workspace path', async () => {
        const agents = {
            getRuntimeConfig: vi.fn().mockResolvedValue({
                enabled: true,
                name: 'agent',
                command: 'npx',
                args: [] as string[],
                env: {},
                defaultCwd: '/workspaces/proj-a',
            }),
        };
        const service = new AcpAgentRuntimeService(agents as never, { getById: vi.fn() } as never, {} as never);
        const cleanup1 = vi.fn();
        const cleanup2 = vi.fn();
        let count = 0;
        vi.spyOn(
            service as unknown as { createProcessProvider: (...args: never[]) => never },
            'createProcessProvider',
        ).mockImplementation(() => {
            count++;
            return {
                initSession: vi.fn().mockResolvedValue({}),
                languageModel: vi.fn(),
                cleanup: count === 1 ? cleanup1 : cleanup2,
            } as never;
        });

        const p1 = await service.createProvider('agent-1', '/workspaces/proj-a', 'chat-1');
        p1.cleanup(); // goes idle

        await service.createProvider('agent-1', '/workspaces/proj-a/subfolder', 'chat-2'); // active

        service.evictWorkspace('/workspaces/proj-a');

        expect(cleanup1).toHaveBeenCalled();
        expect(cleanup2).toHaveBeenCalled();
    });

    it('attaches cosmo_task_completion MCP server for task runs and clears the handler on cleanup', async () => {
        const { createMCPClient } = await import('@ai-sdk/mcp');
        const { TASK_COMPLETION_SERVER_NAME, TASK_COMPLETION_TOOL_NAME } = await import('./TaskCompletion');
        const agents = {
            getRuntimeConfig: vi.fn().mockResolvedValue({
                enabled: true,
                name: 'agent',
                command: 'agent',
                args: [] as string[],
                env: {},
                defaultCwd: process.cwd(),
                mcpServerIds: [],
            }),
        };
        const service = new AcpAgentRuntimeService(agents as never, { getById: vi.fn() } as never, {} as never);
        const captured: { session?: { mcpServers?: { name: string; url?: string }[] } }[] = [];
        vi.spyOn(
            service as unknown as { createProcessProvider: (...args: never[]) => never },
            'createProcessProvider',
        ).mockImplementation((settings: unknown) => {
            captured.push(settings as { session?: { mcpServers?: { name: string; url?: string }[] } });
            return {
                initSession: vi.fn().mockResolvedValue({}),
                languageModel: vi.fn(),
                cleanup: vi.fn(),
            } as never;
        });

        const firstHandler = vi.fn().mockReturnValue('recorded-first');
        const secondHandler = vi.fn().mockReturnValue('recorded-second');

        const chatProvider = await service.createProvider('agent-t', process.cwd(), 'shared-id');
        chatProvider.cleanup();

        const taskProvider = await service.createProvider(
            'agent-t',
            process.cwd(),
            'shared-id',
            undefined,
            undefined,
            undefined,
            firstHandler,
        );
        try {
            expect(captured).toHaveLength(2);
            const server = captured[1].session?.mcpServers?.find((entry) => {
                return entry.name === TASK_COMPLETION_SERVER_NAME;
            });
            expect(server?.url).toBeTruthy();

            const client = await createMCPClient({ transport: { type: 'http', url: server?.url as string } });
            try {
                await client.callTool({
                    name: TASK_COMPLETION_TOOL_NAME,
                    arguments: { status: 'done', summary: 'First run finished.' },
                });
                expect(firstHandler).toHaveBeenCalledWith({ status: 'done', summary: 'First run finished.' });

                taskProvider.cleanup();
                await expect(
                    client.callTool({
                        name: TASK_COMPLETION_TOOL_NAME,
                        arguments: { status: 'done', summary: 'Stale call after cleanup.' },
                    }),
                ).rejects.toThrow();

                const reused = await service.createProvider(
                    'agent-t',
                    process.cwd(),
                    'shared-id',
                    undefined,
                    undefined,
                    undefined,
                    secondHandler,
                );
                try {
                    expect(captured).toHaveLength(2);
                    await client.callTool({
                        name: TASK_COMPLETION_TOOL_NAME,
                        arguments: { status: 'failed', summary: 'Second run failed.' },
                    });
                    expect(secondHandler).toHaveBeenCalledWith({ status: 'failed', summary: 'Second run failed.' });
                    expect(firstHandler).toHaveBeenCalledTimes(1);
                } finally {
                    reused.cleanup();
                }
            } finally {
                await client.close();
            }
        } finally {
            service.stopAgent('agent-t');
        }
    });
});
