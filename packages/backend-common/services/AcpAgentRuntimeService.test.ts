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
            {} as never,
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
});
