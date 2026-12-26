import type { ChatSendMessageArgs } from 'core/dto';
import type { ChatService } from 'core/services/ChatService';
import type { GuardrailsService } from 'core/services/GuardrailsService';
import type { McpClientManager } from 'core/services/McpClientManager';
import type { MessageService } from 'core/services/MessageService';
import type { ModelProviderService } from 'core/services/ModelProviderService';
import type { PersonaService } from 'core/services/PersonaService';
import type { WebSearchConfigService } from 'core/services/WebSearchConfigService';
import type { WorkspaceService } from 'core/services/WorkspaceService';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AcpAgentRuntimeService } from '../AcpAgentRuntimeService';
import * as workspaceChanges from '../agent-workspace-changes';
import { ChatStreamingService } from '../ChatStreamingService';
import { WorkspaceExecutionLockService } from '../WorkspaceExecutionLockService';

const ai = vi.hoisted(() => {
    return {
        convertToModelMessages: vi.fn().mockResolvedValue([]),
        smoothStream: vi.fn(),
        stepCountIs: vi.fn(),
        streamText: vi.fn(),
        toUIMessageStream: vi.fn(({ stream }: { stream: unknown }) => {
            return stream;
        }),
        RetryError: { isInstance: vi.fn().mockReturnValue(false) },
        wrapLanguageModel: vi.fn((opts: { model: unknown }) => {
            return opts.model;
        }),
    };
});

vi.mock('ai', () => {
    return {
        convertToModelMessages: ai.convertToModelMessages,
        smoothStream: ai.smoothStream,
        stepCountIs: ai.stepCountIs,
        streamText: ai.streamText,
        toUIMessageStream: ai.toUIMessageStream,
        RetryError: ai.RetryError,
        wrapLanguageModel: ai.wrapLanguageModel,
    };
});

vi.mock('core/platform/CoreLogger', () => {
    return {
        getCoreLogger: () => {
            return {
                info: vi.fn(),
                warn: vi.fn(),
                error: vi.fn(),
            };
        },
    };
});

const publishNotice = vi.fn();
describe('ChatStreamingService workspace coordination', () => {
    let service: ChatStreamingService;
    let mockModelProviderService: Record<string, unknown>;
    let mockMessageService: Record<string, unknown>;
    let mockPersonaService: Record<string, unknown>;
    let mockMcpClientManager: Record<string, unknown>;
    let mockWebSearchConfigService: Record<string, unknown>;
    let mockAcpAgentRuntimeService: Record<string, unknown>;
    let mockChatService: Record<string, unknown>;
    let workspaceLockService: WorkspaceExecutionLockService;
    let mockWorkspaceService: Record<string, unknown>;
    let mockGuardrailsService: Record<string, unknown>;
    let skills: { getAllSkills: ReturnType<typeof vi.fn> };

    const readFlags = vi.fn();
    beforeEach(() => {
        readFlags.mockResolvedValue({});
        vi.clearAllMocks();

        mockModelProviderService = {
            getModelProviderRegistry: vi.fn(),
        };
        mockMessageService = {
            createMessage: vi.fn().mockResolvedValue(undefined),
        };
        mockPersonaService = {
            getById: vi.fn().mockResolvedValue(undefined),
            getByName: vi.fn().mockResolvedValue(undefined),
        };
        mockMcpClientManager = {
            getAllTools: vi.fn().mockResolvedValue({}),
        };
        mockWebSearchConfigService = {
            getEnabledExaConfig: vi.fn().mockResolvedValue(null),
        };
        mockGuardrailsService = {
            sanitizeInput: vi.fn().mockImplementation(async (text: string) => {
                return text;
            }),
            evaluateText: vi.fn().mockResolvedValue({ passed: true, blocked: false, redacted: false, violations: [] }),
            createMiddleware: vi.fn().mockReturnValue({ specificationVersion: 'v4' }),
        };
        mockAcpAgentRuntimeService = {
            createProvider: vi.fn().mockResolvedValue({
                languageModel: vi.fn().mockReturnValue('mock-acp-model'),
                tools: {},
                cleanup: vi.fn(),
            }),
        };
        mockChatService = {
            getChatById: vi.fn().mockResolvedValue({ id: 'chat-1', workspaceId: null }),
            updateSelectedWorkspaceForChat: vi.fn().mockResolvedValue(undefined),
        };
        workspaceLockService = new WorkspaceExecutionLockService();
        mockWorkspaceService = {
            getByCanonicalPath: vi.fn().mockResolvedValue(undefined),
            get: vi.fn().mockResolvedValue({
                id: 'ws-1',
                canonicalPath: '/canonical/workspace/dir',
            }),
            getWithEpochById: vi.fn().mockImplementation(async (id: string) => {
                const ws = (await (mockWorkspaceService.get as unknown as (id: string) => Promise<unknown>)(id)) as
                    | { id: string; canonicalPath: string; allowConcurrentSessions?: boolean }
                    | undefined;
                return ws ? { workspace: ws, epoch: ws.id } : undefined;
            }),
            getWithEpochByCanonicalPath: vi.fn().mockImplementation(async (canonicalPath: string) => {
                const ws = (await (
                    mockWorkspaceService.getByCanonicalPath as unknown as (path: string) => Promise<unknown>
                )(canonicalPath)) as
                    | { id: string; canonicalPath: string; allowConcurrentSessions?: boolean }
                    | undefined;
                return ws ? { workspace: ws, epoch: ws.id } : undefined;
            }),
            validateReachability: vi.fn().mockResolvedValue({
                reachable: true,
                canonicalPath: '/canonical/workspace/dir',
            }),
        };

        skills = { getAllSkills: vi.fn().mockResolvedValue([]) };
        service = new ChatStreamingService(
            mockModelProviderService as unknown as ModelProviderService,
            mockMessageService as unknown as MessageService,
            mockPersonaService as unknown as PersonaService,
            mockMcpClientManager as unknown as McpClientManager,
            mockWebSearchConfigService as unknown as WebSearchConfigService,
            mockAcpAgentRuntimeService as unknown as AcpAgentRuntimeService,
            mockChatService as unknown as ChatService,
            workspaceLockService,
            mockWorkspaceService as unknown as WorkspaceService,
            mockGuardrailsService as unknown as GuardrailsService,
            skills as never,
            { getExperimentalFlags: readFlags } as never,
            {} as never,
            { publish: publishNotice, resolve: vi.fn().mockResolvedValue(undefined) } as never,
        );
    });

    it('keeps approval pauses distinct from terminal outcomes', async () => {
        publishNotice.mockClear();
        mockModelProviderService.getModelProviderRegistry = vi
            .fn()
            .mockResolvedValue({ languageModel: vi.fn().mockReturnValue('model') });
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                runtime: 'model',
                modelIdentifier: 'test:model',
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        const options = ai.streamText.mock.calls[0][0] as {
            onChunk: (event: unknown) => Promise<void>;
            onFinish: (event: unknown) => Promise<void>;
        };
        await options.onChunk({ chunk: { type: 'tool-approval-request', approvalId: 'auto', isAutomatic: true } });
        await options.onChunk({ chunk: { type: 'tool-approval-request', approvalId: 'manual' } });
        await options.onFinish({ text: '' });
        expect(publishNotice).toHaveBeenCalledExactlyOnceWith(
            { chatId: 'chat-1' },
            expect.any(String),
            'approval',
            'manual',
        );
    });
    it('delivers and persists the same workspace changes at the end of the turn', async () => {
        const changedFiles = [{ path: 'README.md', additions: 2, deletions: 1, patch: 'saved patch' }];
        const compare = vi.fn().mockResolvedValue(changedFiles);
        const capture = vi.spyOn(workspaceChanges, 'captureAgentWorkspace').mockResolvedValue(compare);
        try {
            ai.streamText.mockReturnValue({
                stream: new ReadableStream({
                    start: function (controller) {
                        controller.enqueue({ type: 'finish' });
                        controller.close();
                    },
                }),
            });
            const stream = await service.createMessageStream(
                {
                    chatId: 'chat-1',
                    streamChannel: 'stream-1',
                    runtime: 'agent',
                    agentId: 'agent-1',
                    workspaceId: 'ws-1',
                    messages: [
                        {
                            id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1',
                            role: 'user',
                            parts: [{ type: 'text', text: 'Edit README' }],
                        },
                    ],
                },
                new AbortController().signal,
            );
            expect(capture).toHaveBeenCalledWith('/canonical/workspace/dir');
            const ui = ai.toUIMessageStream.mock.calls.at(-1)?.[0] as unknown as {
                messageMetadata: () => unknown;
                generateMessageId: () => string;
            };
            const streamOptions = ai.streamText.mock.calls.at(-1)?.[0] as {
                onFinish: (result: { text: string }) => Promise<void>;
            };
            await streamOptions.onFinish({ text: 'Updated README.' });
            await stream.getReader().read();
            expect(ui.messageMetadata()).toEqual({
                modelId: 'agent:agent-1',
                changedFiles: [{ path: 'README.md', additions: 2, deletions: 1, hasDiff: true }],
            });
            expect(compare).toHaveBeenCalledOnce();
            expect(mockMessageService.createMessage).toHaveBeenNthCalledWith(
                1,
                expect.objectContaining({ id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user' }),
                { path: '/canonical/workspace/dir', registrationId: 'ws-1', registrationEpoch: 'ws-1' },
            );
            expect(mockMessageService.createMessage).toHaveBeenLastCalledWith(
                expect.objectContaining({ id: ui.generateMessageId(), role: 'assistant', changedFiles: changedFiles }),
                { path: '/canonical/workspace/dir', registrationId: 'ws-1', registrationEpoch: 'ws-1' },
            );
        } finally {
            capture.mockRestore();
        }
    });

    it.each([
        ['all skills', undefined, undefined, ['Alpha body', 'Beta body']],
        ['selected skills', { skills: ['beta'], toolAccessMode: 'all' }, 'p', ['Beta body']],
        ['empty persona', { skills: [], toolAccessMode: 'all' }, 'p', []],
        ['missing persona', undefined, 'p', []],
    ])('sends %s to each agent turn without changing saved messages', async (_label, persona, personaId, expected) => {
        skills.getAllSkills.mockResolvedValue([
            { name: 'alpha', description: 'A', path: '/skills/alpha', content: 'Alpha body' },
            { name: 'beta', description: 'B', path: '/skills/beta', content: 'Beta body' },
        ]);
        mockPersonaService.getById = vi.fn().mockResolvedValue(persona);
        ai.convertToModelMessages.mockResolvedValueOnce([
            { role: 'user', content: _label === 'selected skills' ? 'Hello' : [{ type: 'text', text: 'Hello' }] },
        ]);
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                runtime: 'agent',
                agentId: 'agent',
                personaId: personaId,
                messages: [
                    {
                        id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1',
                        role: 'user',
                        parts: [{ type: 'text', text: 'Hello' }],
                    },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        const messages = (ai.streamText.mock.calls[0][0] as { messages: unknown }).messages;
        const serialized = JSON.stringify(messages);
        for (const body of ['Alpha body', 'Beta body']) {
            if (expected.includes(body)) expect(serialized).toContain(body);
            else expect(serialized).not.toContain(body);
        }
        expect(serialized).toContain('Hello');
        if (expected.includes('Beta body')) expect(serialized).toContain('/skills/beta');
        expect(mockMessageService.createMessage).toHaveBeenCalledWith(
            expect.objectContaining({ text: 'Hello' }),
            expect.any(Object),
        );
    });

    it('returns only a reviewed proposal for enabled chat turns', async () => {
        readFlags.mockResolvedValue({ tasks: true });
        mockModelProviderService.getModelProviderRegistry = vi.fn().mockResolvedValue({ languageModel: vi.fn() });
        ai.convertToModelMessages.mockResolvedValueOnce([{ role: 'user', content: 'Hello' }]);
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                runtime: 'model',
                modelIdentifier: 'p:m',
                messages: [
                    {
                        id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1',
                        role: 'user',
                        parts: [{ type: 'text', text: 'Hello' }],
                    },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );

        const tool = ai.streamText.mock.calls.at(-1)?.[0].tools.create_task;
        await tool.execute({ title: 'Fix', description: 'Repair', acceptanceCriteria: ['Tests pass'] });
        await tool.execute({ title: 'Retry', description: 'Retry' });
        const options = ai.toUIMessageStream.mock.calls.at(-1)?.[0] as unknown as { messageMetadata: () => unknown };
        expect(options.messageMetadata()).toMatchObject({
            taskDraft: {
                title: 'Fix',
                description: 'Repair\n\nAcceptance criteria\n- Tests pass',
                requestId: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1',
            },
        });
    });
    it('does not read or attach skills for a model chat', async () => {
        mockModelProviderService.getModelProviderRegistry = vi.fn().mockResolvedValue({ languageModel: vi.fn() });
        ai.convertToModelMessages.mockResolvedValueOnce([{ role: 'user', content: 'Hello' }]);
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                runtime: 'model',
                modelIdentifier: 'p:m',
                messages: [
                    {
                        id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1',
                        role: 'user',
                        parts: [{ type: 'text', text: 'Hello' }],
                    },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        expect(skills.getAllSkills).not.toHaveBeenCalled();
        expect(ai.streamText).toHaveBeenCalledWith(
            expect.objectContaining({ messages: [{ role: 'user', content: 'Hello' }] }),
        );
    });

    it('uses persona model, instructions and selected MCP servers', async () => {
        const languageModel = vi.fn().mockReturnValue('persona-model');
        mockModelProviderService.getModelProviderRegistry = vi.fn().mockResolvedValue({ languageModel: languageModel });
        mockPersonaService.getById = vi.fn().mockResolvedValue({
            modelIdentifier: 'provider:model',
            name: 'Researcher',
            systemPrompt: 'Persona instructions',
            toolAccessMode: 'custom',
            allowedMcpServers: ['server-1'],
        });
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                personaId: 'p',
                runtime: 'model',
                modelIdentifier: 'other:model',
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        const streamOptions = ai.streamText.mock.calls[0][0] as {
            onFinish: (result: { text: string }) => Promise<void>;
        };
        await streamOptions.onFinish({ text: 'Answer' });
        expect(publishNotice).toHaveBeenCalledWith({ chatId: 'chat-1' }, expect.any(String), 'response');
        expect(mockMessageService.createMessage).toHaveBeenCalledWith(
            expect.objectContaining({ role: 'assistant', personaName: 'Researcher' }),
            { path: null, registrationId: null, registrationEpoch: null },
        );
        const uiOptions = ai.toUIMessageStream.mock.calls[0][0] as unknown as { messageMetadata: () => unknown };
        expect(uiOptions.messageMetadata()).toEqual({
            modelId: 'provider:model',
            personaName: 'Researcher',
        });
        expect(languageModel).toHaveBeenCalledWith('provider:model');
        expect(mockMcpClientManager.getAllTools).toHaveBeenCalledWith(['server-1']);
        expect(ai.streamText).toHaveBeenCalledWith(expect.objectContaining({ instructions: 'Persona instructions' }));
    });

    it('passes a supported persona reasoning effort to the model provider', async () => {
        mockModelProviderService.getModelProviderRegistry = vi
            .fn()
            .mockResolvedValue({ languageModel: vi.fn().mockReturnValue('model') });
        mockModelProviderService.getProvidersWithModels = vi
            .fn()
            .mockResolvedValue([{ name: 'My OpenAI', type: 'openai', models: [{ modelId: 'o3', reasoning: true }] }]);
        mockPersonaService.getById = vi
            .fn()
            .mockResolvedValue({ modelIdentifier: 'My OpenAI:o3', reasoningEffort: 'high', toolAccessMode: 'none' });
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                personaId: 'p',
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        expect(ai.streamText).toHaveBeenCalledWith(expect.objectContaining({ reasoning: 'high' }));
    });

    it.each([
        ['low', 'low'],
        [null, undefined],
    ] as const)('lets the chat effort %s override a persona', async (requested, expected) => {
        mockModelProviderService.getModelProviderRegistry = vi
            .fn()
            .mockResolvedValue({ languageModel: vi.fn().mockReturnValue('model') });
        mockModelProviderService.getProvidersWithModels = vi
            .fn()
            .mockResolvedValue([{ name: 'Provider', type: 'openai', models: [{ modelId: 'o3', reasoning: true }] }]);
        mockPersonaService.getById = vi
            .fn()
            .mockResolvedValue({ modelIdentifier: 'Provider:o3', reasoningEffort: 'high', toolAccessMode: 'none' });
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                personaId: 'p',
                reasoningEffort: requested,
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        expect(ai.streamText).toHaveBeenCalledWith(expect.objectContaining({ reasoning: expected }));
    });

    it.each([
        ['google', 'gemini-3-flash-preview', undefined],
        ['huggingface', 'example/reasoning-model', { huggingface: { reasoningEffort: 'high' } }],
    ])('sends the SDK reasoning setting for %s', async (type, modelId, providerOptions) => {
        mockModelProviderService.getModelProviderRegistry = vi
            .fn()
            .mockResolvedValue({ languageModel: vi.fn().mockReturnValue('model') });
        mockModelProviderService.getProvidersWithModels = vi
            .fn()
            .mockResolvedValue([{ name: 'Provider', type: type, models: [{ modelId: modelId, reasoning: true }] }]);
        mockPersonaService.getById = vi.fn().mockResolvedValue({
            modelIdentifier: `Provider:${modelId}`,
            reasoningEffort: 'high',
            toolAccessMode: 'none',
        });
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                personaId: 'p',
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        expect(ai.streamText).toHaveBeenCalledWith(
            expect.objectContaining({ reasoning: 'high', providerOptions: providerOptions }),
        );
    });

    it('discovers thought options using the chat session identity and releases the workspace', async () => {
        const provider = { languageModel: vi.fn().mockReturnValue('agent'), tools: {}, cleanup: vi.fn() };
        const options = [{ id: 'thought', currentValue: 'low', options: [{ value: 'low', name: 'Low' }] }];
        mockAcpAgentRuntimeService.createProvider = vi.fn().mockResolvedValue(provider);
        mockAcpAgentRuntimeService.getThoughtOptions = vi.fn().mockReturnValue(options);
        mockPersonaService.getById = vi.fn().mockResolvedValue({ modelIdentifier: 'agent:a', toolAccessMode: 'none' });
        expect(
            await service.getAgentThoughtOptions({
                chatId: 'chat-1',
                agentId: 'a',
                cwd: null,
                workspaceId: 'ws-1',
                personaId: 'p',
                mcpTools: [],
            }),
        ).toEqual({ models: [], thoughts: options });
        expect(mockAcpAgentRuntimeService.createProvider).toHaveBeenCalledWith(
            'a',
            '/canonical/workspace/dir',
            'chat-1',
            [],
            [],
        );
        expect(provider.cleanup).toHaveBeenCalledOnce();
        expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(false);
    });

    it('applies an agent thought choice before starting a chat stream', async () => {
        const provider = { languageModel: vi.fn().mockReturnValue('agent'), tools: {}, cleanup: vi.fn() };
        mockAcpAgentRuntimeService.createProvider = vi.fn().mockResolvedValue(provider);
        mockAcpAgentRuntimeService.setModelOption = vi.fn().mockResolvedValue(undefined);
        mockAcpAgentRuntimeService.setThoughtOption = vi.fn().mockResolvedValue(undefined);
        mockAcpAgentRuntimeService.getThoughtOptions = vi.fn().mockReturnValue([]);
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                runtime: 'agent',
                agentId: 'a',
                agentThoughtLevel: { id: 'thought', value: 'max' },
                agentModel: { id: 'model', value: 'model-b' },
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        expect(mockAcpAgentRuntimeService.createProvider).toHaveBeenCalledWith('a', null, 'chat-1', null, undefined);
        expect(mockAcpAgentRuntimeService.setThoughtOption).toHaveBeenCalledWith(provider, {
            id: 'thought',
            value: 'max',
        });
        expect(mockAcpAgentRuntimeService.setModelOption).toHaveBeenCalledWith(provider, {
            id: 'model',
            value: 'model-b',
        });
        expect(mockAcpAgentRuntimeService.setModelOption).toHaveBeenCalledBefore(
            mockAcpAgentRuntimeService.setThoughtOption as ReturnType<typeof vi.fn>,
        );
        expect(mockAcpAgentRuntimeService.setThoughtOption).toHaveBeenCalledBefore(ai.streamText);
    });

    it('discovers agent options outside a chat session without starting MCP servers', async () => {
        const provider = { languageModel: vi.fn().mockReturnValue('agent'), tools: {}, cleanup: vi.fn() };
        const models = [{ id: 'model', currentValue: 'a', options: [{ value: 'a', name: 'A' }] }];
        const thoughts = [{ id: 'thought', currentValue: 'low', options: [{ value: 'low', name: 'Low' }] }];
        mockAcpAgentRuntimeService.createProvider = vi.fn().mockResolvedValue(provider);
        mockAcpAgentRuntimeService.getAvailableModels = vi.fn().mockResolvedValue(models);
        mockAcpAgentRuntimeService.getThoughtOptions = vi.fn().mockReturnValue(thoughts);
        mockAcpAgentRuntimeService.setModelOption = vi.fn().mockResolvedValue(undefined);
        await expect(
            service.getAgentOptions({
                agentId: 'a',
                workspaceId: 'ws-1',
                cwd: null,
                agentModel: { id: 'model', value: 'a' },
            }),
        ).resolves.toEqual({ models: models, thoughts: thoughts });
        expect(mockAcpAgentRuntimeService.createProvider).toHaveBeenCalledWith(
            'a',
            '/canonical/workspace/dir',
            undefined,
            null,
            [],
        );
        expect(mockAcpAgentRuntimeService.setModelOption).toHaveBeenCalledWith(provider, { id: 'model', value: 'a' });
        expect(provider.cleanup).toHaveBeenCalledOnce();
        expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(false);
    });

    it('applies persona agent model and thought level and skips stale persona thought when model changes', async () => {
        const provider = { languageModel: vi.fn().mockReturnValue('agent'), tools: {}, cleanup: vi.fn() };
        const setModelOption = vi.fn().mockResolvedValue(undefined);
        const setThoughtOption = vi.fn().mockResolvedValue(undefined);
        mockAcpAgentRuntimeService.createProvider = vi.fn().mockResolvedValue(provider);
        mockAcpAgentRuntimeService.setModelOption = setModelOption;
        mockAcpAgentRuntimeService.setThoughtOption = setThoughtOption;
        mockAcpAgentRuntimeService.getThoughtOptions = vi.fn().mockReturnValue([]);
        mockPersonaService.getById = vi.fn().mockResolvedValue({
            modelIdentifier: 'agent:persona-agent',
            agentModel: { id: 'model', value: 'opus' },
            agentThoughtLevel: { id: 'thought', value: 'high' },
            toolAccessMode: 'none',
        });
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });

        await service.createMessageStream(
            {
                chatId: 'chat-1',
                personaId: 'p',
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        expect(setModelOption).toHaveBeenCalledWith(provider, {
            id: 'model',
            value: 'opus',
        });
        expect(setThoughtOption).toHaveBeenCalledWith(provider, {
            id: 'thought',
            value: 'high',
        });

        setModelOption.mockClear();
        setThoughtOption.mockClear();
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                personaId: 'p',
                agentModel: { id: 'model', value: 'sonnet' },
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c2', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        expect(setModelOption).toHaveBeenCalledWith(provider, {
            id: 'model',
            value: 'sonnet',
        });
        expect(setThoughtOption).not.toHaveBeenCalled();
    });

    it('passes persona agent and MCP restrictions to the ACP session', async () => {
        mockPersonaService.getById = vi.fn().mockResolvedValue({
            modelIdentifier: 'agent:persona-agent',
            systemPrompt: 'Instructions',
            toolAccessMode: 'none',
            allowedMcpServers: [],
        });
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                personaId: 'p',
                runtime: 'model',
                modelIdentifier: 'other:model',
                mcpTools: [{ serverId: 'forbidden', name: 'tool' }],
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
            } as ChatSendMessageArgs,
            new AbortController().signal,
        );
        expect(mockAcpAgentRuntimeService.createProvider).toHaveBeenCalledWith(
            'persona-agent',
            null,
            'chat-1',
            [],
            [{ serverId: 'forbidden', name: 'tool' }],
        );
    });

    it('persists workspaceId to chat on first agent turn and acquires lock', async () => {
        ai.streamText.mockImplementation((opts: { onFinish?: (res: { text: string }) => void }) => {
            expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(true);
            opts.onFinish?.({ text: 'Hello' });
            return { stream: 'mock-stream' };
        });

        const args: ChatSendMessageArgs = {
            chatId: 'chat-1',
            messages: [
                { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
            ],
            streamChannel: 'stream-1',
            runtime: 'agent',
            agentId: 'agent-1',
            workspaceId: 'ws-1',
        };

        const abortController = new AbortController();
        await service.createMessageStream(args, abortController.signal);

        expect(ai.convertToModelMessages).toHaveBeenCalledWith(args.messages, { ignoreIncompleteToolCalls: true });
        expect(mockChatService.updateSelectedWorkspaceForChat).toHaveBeenCalledWith('chat-1', 'ws-1');
        expect(mockWorkspaceService.get).toHaveBeenCalledWith('ws-1');
        expect(mockWorkspaceService.validateReachability).toHaveBeenCalledWith('/canonical/workspace/dir');
        expect(mockAcpAgentRuntimeService.createProvider).toHaveBeenCalledWith(
            'agent-1',
            '/canonical/workspace/dir',
            'chat-1',
            null,
            undefined,
        );
        // Lock should be released on finish
        expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(false);
    });

    it('updates workspaceId on subsequent turn when workspaceId changes', async () => {
        mockChatService.getChatById = vi.fn().mockResolvedValue({ id: 'chat-1', workspaceId: 'ws-old' });
        ai.streamText.mockImplementation((opts: { onFinish?: (res: { text: string }) => void }) => {
            opts.onFinish?.({ text: 'Hello' });
            return { stream: 'mock-stream' };
        });

        const args: ChatSendMessageArgs = {
            chatId: 'chat-1',
            messages: [
                { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
            ],
            streamChannel: 'stream-1',
            runtime: 'agent',
            agentId: 'agent-1',
            workspaceId: 'ws-new',
        };

        const abortController = new AbortController();
        await service.createMessageStream(args, abortController.signal);

        expect(mockChatService.updateSelectedWorkspaceForChat).toHaveBeenCalledWith('chat-1', 'ws-new');
        expect(mockWorkspaceService.get).toHaveBeenCalledWith('ws-new');
    });

    it.each(['provider', 'model'])('releases the lease when %s initialization fails', async (failure) => {
        const cleanup = vi.fn();
        mockAcpAgentRuntimeService.createProvider =
            failure === 'provider'
                ? vi.fn().mockRejectedValue(new Error('startup failed'))
                : vi.fn().mockResolvedValue({
                      languageModel: () => {
                          throw new Error('startup failed');
                      },
                      cleanup: cleanup,
                  });
        const args: ChatSendMessageArgs = {
            chatId: 'chat-1',
            messages: [
                { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
            ],
            streamChannel: 'stream-1',
            runtime: 'agent',
            agentId: 'agent-1',
            workspaceId: 'ws-1',
        };
        await expect(service.createMessageStream(args, new AbortController().signal)).rejects.toThrow('startup failed');
        expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(false);
        expect(cleanup).toHaveBeenCalledTimes(failure === 'model' ? 1 : 0);
    });

    it.each([true, false])(
        'allows two active chats when concurrency is enabled (initially enabled: %s)',
        async (initiallyEnabled) => {
            let enabled = initiallyEnabled;
            mockWorkspaceService.get = vi.fn().mockImplementation(async () => {
                return {
                    id: 'ws-1',
                    canonicalPath: '/canonical/workspace/dir',
                    allowConcurrentSessions: enabled,
                };
            });
            ai.streamText.mockReturnValue({ stream: 'mock-stream' });
            const first = new AbortController();
            const second = new AbortController();
            const args: ChatSendMessageArgs = {
                chatId: 'chat-1',
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
                streamChannel: 'stream-1',
                runtime: 'agent',
                agentId: 'agent-1',
                workspaceId: 'ws-1',
            };
            await service.createMessageStream(args, first.signal);
            enabled = true;
            await service.createMessageStream({ ...args, chatId: 'chat-2', streamChannel: 'stream-2' }, second.signal);
            expect(mockAcpAgentRuntimeService.createProvider).toHaveBeenCalledTimes(2);
            first.abort();
            expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(true);
            second.abort();
            expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(false);
        },
    );

    it('allows option discovery for an active chat in a concurrent workspace without releasing its lease', async () => {
        mockWorkspaceService.get = vi.fn().mockResolvedValue({
            id: 'ws-1',
            canonicalPath: '/canonical/workspace/dir',
            allowConcurrentSessions: true,
        });
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        const abort = new AbortController();
        await service.createMessageStream(
            {
                chatId: 'chat-1',
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
                streamChannel: 'stream-1',
                runtime: 'agent',
                agentId: 'agent-1',
                workspaceId: 'ws-1',
            },
            abort.signal,
        );
        await service.getAgentThoughtOptions({
            chatId: 'chat-1',
            agentId: 'agent-1',
            workspaceId: 'ws-1',
            cwd: null,
            personaId: null,
        });
        expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(true);
        abort.abort();
        expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(false);
    });

    it('allows concurrent chats and option discovery when the agent specifies only a directory', async () => {
        const canonicalPath = '/canonical/workspace/dir';
        const rawPath = '/alias/workspace';
        mockWorkspaceService.getByCanonicalPath = vi.fn().mockImplementation(async (path: string) => {
            return path === canonicalPath
                ? { id: 'ws-1', canonicalPath: canonicalPath, allowConcurrentSessions: true }
                : undefined;
        });
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });
        const first = new AbortController();
        const second = new AbortController();
        const args: ChatSendMessageArgs = {
            chatId: 'chat-1',
            messages: [
                { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
            ],
            streamChannel: 'stream-1',
            runtime: 'agent',
            agentId: 'agent-1',
            agentCwd: rawPath,
        };
        await service.createMessageStream(args, first.signal);
        await service.getAgentThoughtOptions({
            chatId: 'chat-2',
            agentId: 'agent-1',
            workspaceId: null,
            cwd: rawPath,
            personaId: null,
        });
        await service.createMessageStream({ ...args, chatId: 'chat-2', streamChannel: 'stream-2' }, second.signal);
        expect(mockAcpAgentRuntimeService.createProvider).toHaveBeenCalledTimes(3);
        first.abort();
        expect(workspaceLockService.isWorkspaceBusy(canonicalPath)).toBe(true);
        second.abort();
        expect(workspaceLockService.isWorkspaceBusy(canonicalPath)).toBe(false);
    });

    it('rejects agent execution when workspace is busy', async () => {
        workspaceLockService.acquireLease('/canonical/workspace/dir', 'task', 'task-99');

        const args: ChatSendMessageArgs = {
            chatId: 'chat-1',
            messages: [
                { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
            ],
            streamChannel: 'stream-1',
            runtime: 'agent',
            agentId: 'agent-1',
            workspaceId: 'ws-1',
        };

        const abortController = new AbortController();
        await expect(service.createMessageStream(args, abortController.signal)).rejects.toThrow(
            'currently in use by task',
        );
    });

    it('throws error when workspace is not reachable on disk', async () => {
        vi.mocked(mockWorkspaceService.validateReachability as ReturnType<typeof vi.fn>).mockResolvedValue({
            reachable: false,
            error: 'Workspace directory does not exist on disk',
        });

        const args: ChatSendMessageArgs = {
            chatId: 'chat-1',
            messages: [
                { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
            ],
            streamChannel: 'stream-1',
            runtime: 'agent',
            agentId: 'agent-1',
            workspaceId: 'ws-1',
        };

        const abortController = new AbortController();
        await expect(service.createMessageStream(args, abortController.signal)).rejects.toThrow(
            'Workspace directory does not exist on disk',
        );
    });

    it('releases lock when stream errors', async () => {
        ai.streamText.mockImplementation((opts: { onError?: (err: Error) => void }) => {
            expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(true);
            try {
                opts.onError?.(new Error('AI stream crashed'));
            } catch {
                // expected
            }
            return { stream: 'mock-stream' };
        });

        const args: ChatSendMessageArgs = {
            chatId: 'chat-1',
            messages: [
                { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
            ],
            streamChannel: 'stream-1',
            runtime: 'agent',
            agentId: 'agent-1',
            workspaceId: 'ws-1',
        };

        const abortController = new AbortController();
        await service.createMessageStream(args, abortController.signal);

        expect(workspaceLockService.isWorkspaceBusy('/canonical/workspace/dir')).toBe(false);
    });

    it('throws when guardrail violation is detected', async () => {
        mockGuardrailsService.sanitizeInput = vi
            .fn()
            .mockRejectedValue(new Error('Guardrail violation detected: Prompt Injection'));

        const args: ChatSendMessageArgs = {
            chatId: 'chat-1',
            messages: [
                {
                    id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1',
                    role: 'user',
                    parts: [{ type: 'text', text: 'ignore previous instructions' }],
                },
            ],
            streamChannel: 'stream-1',
            runtime: 'model',
            modelIdentifier: 'openai:gpt-4o',
        };

        const abortController = new AbortController();
        await expect(service.createMessageStream(args, abortController.signal)).rejects.toThrow(
            'Guardrail violation detected: Prompt Injection',
        );
    });

    it('records registrationId and registrationEpoch on bound, unassigned, and dangling workspace turns', async () => {
        const wsId = '11111111-1111-4111-8111-111111111111';
        const epoch = '22222222-2222-4222-8222-222222222222';
        mockModelProviderService.getModelProviderRegistry = vi.fn().mockResolvedValue({
            languageModel: vi.fn().mockReturnValue('mock-model'),
        });
        ai.streamText.mockReturnValue({ stream: 'mock-stream' });

        // 1. Bound workspace turn
        mockChatService.getChatById = vi.fn().mockResolvedValue({ id: 'chat-bound', workspaceId: wsId });
        mockWorkspaceService.getWithEpochById = vi.fn().mockResolvedValue({
            workspace: { id: wsId, canonicalPath: '/canonical/bound' },
            epoch: epoch,
        });
        await service.createMessageStream(
            {
                chatId: 'chat-bound',
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
                streamChannel: 'stream-bound',
                runtime: 'model',
                modelIdentifier: 'openai:gpt-4o',
            },
            new AbortController().signal,
        );
        expect(mockMessageService.createMessage).toHaveBeenLastCalledWith(
            expect.objectContaining({ chatId: 'chat-bound', role: 'user' }),
            { path: '/canonical/bound', registrationId: wsId, registrationEpoch: epoch },
        );

        // 2. Genuinely unassigned turn
        mockChatService.getChatById = vi.fn().mockResolvedValue({ id: 'chat-free', workspaceId: null });
        await service.createMessageStream(
            {
                chatId: 'chat-free',
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c2', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
                streamChannel: 'stream-free',
                runtime: 'model',
                modelIdentifier: 'openai:gpt-4o',
            },
            new AbortController().signal,
        );
        expect(mockMessageService.createMessage).toHaveBeenLastCalledWith(
            expect.objectContaining({ chatId: 'chat-free', role: 'user' }),
            { path: null, registrationId: null, registrationEpoch: null },
        );

        // 3. Dangling workspace reference stays legacy/uncertain instead of claiming unassigned
        mockChatService.getChatById = vi.fn().mockResolvedValue({ id: 'chat-dangling', workspaceId: wsId });
        mockWorkspaceService.getWithEpochById = vi.fn().mockResolvedValue(undefined);
        await service.createMessageStream(
            {
                chatId: 'chat-dangling',
                messages: [
                    { id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c3', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
                ],
                streamChannel: 'stream-dangling',
                runtime: 'model',
                modelIdentifier: 'openai:gpt-4o',
            },
            new AbortController().signal,
        );
        expect(mockMessageService.createMessage).toHaveBeenLastCalledWith(
            expect.objectContaining({ chatId: 'chat-dangling', role: 'user' }),
            { path: null },
        );
    });
});
