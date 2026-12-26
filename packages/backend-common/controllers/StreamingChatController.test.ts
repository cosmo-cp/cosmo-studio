import type { ChatAbortArgs, ChatSendMessageArgs } from 'core/dto';
import { setCoreLogger } from 'core/platform/CoreLogger';
import type { McpClientManager } from 'core/services/McpClientManager';
import type { MessageService } from 'core/services/MessageService';
import type { ModelProviderService } from 'core/services/ModelProviderService';
import type { PersonaService } from 'core/services/PersonaService';
import type { WebSearchConfigService } from 'core/services/WebSearchConfigService';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AcpAgentRuntimeService } from '../services/AcpAgentRuntimeService';
import { ChatStreamingService } from '../services/ChatStreamingService';
import { WorkspaceExecutionLockService } from '../services/WorkspaceExecutionLockService';
import { StreamingChatController } from './StreamingChatController';
import { IPC_ARGS_SCHEMA_METADATA_KEY } from '../ipc/Decorators';

const logger = vi.hoisted(() => {
    return {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    };
});

const ai = vi.hoisted(() => {
    return {
        convertToModelMessages: vi.fn(),
        smoothStream: vi.fn(),
        stepCountIs: vi.fn((count: number) => {
            return `step:${count}`;
        }),
        streamText: vi.fn(),
        toUIMessageStream: vi.fn(({ stream }: { stream: () => AsyncIterable<unknown> }) => {
            return stream();
        }),
        RetryError: {
            isInstance: vi.fn(() => {
                return false;
            }),
        },
        wrapLanguageModel: vi.fn((opts: { model: unknown }) => {
            return opts.model;
        }),
    };
});

const exa = vi.hoisted(() => {
    return {
        createExaWebSearchTool: vi.fn(() => {
            return 'exa-tool';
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

vi.mock('../services/ExaWebSearchTool', () => {
    return {
        createExaWebSearchTool: exa.createExaWebSearchTool,
    };
});

type SendMessageEvent = Parameters<StreamingChatController['sendMessage']>[1];
type WebContentsMock = {
    isDestroyed: () => boolean;
    send: (...args: unknown[]) => void;
};
type MessagePart = ChatSendMessageArgs['messages'][number]['parts'];
type StreamTextOnFinishEvent = {
    text?: string;
    reasoningText?: string;
};
type StreamTextOnErrorEvent = {
    error: unknown;
    lastError?: unknown;
};
type StreamTextOnAbortEvent = {
    steps: unknown[];
};

interface StreamTextMockOptions {
    abortSignal: AbortSignal;
    onFinish?: (event: StreamTextOnFinishEvent) => void | Promise<void>;
    onError?: (event: StreamTextOnErrorEvent) => void | Promise<void>;
    onAbort?: (event: StreamTextOnAbortEvent) => void | Promise<void>;
}

function createUserMessage(parts: MessagePart): ChatSendMessageArgs['messages'][number] {
    return {
        id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1',
        role: 'user',
        parts: parts,
    };
}

function createIpcEvent(webContents: WebContentsMock): SendMessageEvent {
    return { sender: webContents } as unknown as SendMessageEvent;
}

function createAsyncIterable<T>(items: T[]): AsyncIterable<T> {
    return {
        [Symbol.asyncIterator]: async function* () {
            for (const item of items) {
                yield item;
            }
        },
    };
}

function createControllerDependencies(
    overrides: {
        getById?: PersonaService['getById'];
        getByName?: PersonaService['getByName'];
        getAllTools?: McpClientManager['getAllTools'];
        getEnabledExaConfig?: WebSearchConfigService['getEnabledExaConfig'];
    } = {},
) {
    const registry = {
        languageModel: vi.fn(() => {
            return 'lm';
        }),
    };
    const modelProviderService = {
        getModelProviderRegistry: vi.fn().mockResolvedValue(registry),
    } as unknown as ModelProviderService;
    const messageService = {
        createMessage: vi.fn().mockResolvedValue(undefined),
    } as unknown as MessageService;
    const personaService = {
        getById: overrides.getById ?? vi.fn().mockResolvedValue(undefined),
        getByName: overrides.getByName ?? vi.fn().mockResolvedValue(undefined),
    } as unknown as PersonaService;
    const mcpClientManager = {
        getAllTools: overrides.getAllTools ?? vi.fn().mockResolvedValue({}),
    } as unknown as McpClientManager;
    const webSearchConfigService = {
        getEnabledExaConfig: overrides.getEnabledExaConfig ?? vi.fn().mockResolvedValue(null),
    } as unknown as WebSearchConfigService;
    const acpAgentRuntimeService = {
        createProvider: vi.fn(),
    } as unknown as AcpAgentRuntimeService;
    const guardrailsService = {
        sanitizeInput: vi.fn().mockImplementation(async (text: string) => {
            return text;
        }),
        evaluateText: vi.fn().mockResolvedValue({ passed: true, blocked: false, redacted: false, violations: [] }),
        createMiddleware: vi.fn().mockReturnValue({ specificationVersion: 'v4' }),
    };

    const chatStreamingService = new ChatStreamingService(
        modelProviderService,
        messageService,
        personaService,
        mcpClientManager,
        webSearchConfigService,
        acpAgentRuntimeService,
        {
            getChatById: vi.fn().mockResolvedValue({ id: 'chat-id' }),
            updateSelectedWorkspaceForChat: vi.fn().mockResolvedValue(undefined),
        } as never,
        new WorkspaceExecutionLockService(),
        {
            get: vi.fn().mockResolvedValue({ id: 'ws-1', canonicalPath: '/tmp' }),
            validateReachability: vi.fn().mockResolvedValue({ reachable: true, canonicalPath: '/tmp' }),
        } as never,
        guardrailsService as never,
        { getAllSkills: vi.fn().mockResolvedValue([]) } as never,
        { getExperimentalFlags: vi.fn().mockResolvedValue({}) } as never,
        {} as never,
    );
    const controller = new StreamingChatController(chatStreamingService);

    return {
        controller: controller,
        registry: registry,
        modelProviderService: modelProviderService,
        messageService: messageService,
        personaService: personaService,
        mcpClientManager: mcpClientManager,
        webSearchConfigService: webSearchConfigService,
    };
}

describe('StreamingChatController', () => {
    it('validates reasoning effort and rejects unknown fields at the IPC boundary', () => {
        const schema = Reflect.getMetadata(IPC_ARGS_SCHEMA_METADATA_KEY, StreamingChatController).sendMessage;
        const args = {
            chatId: 'chat',
            streamChannel: 'stream',
            messages: [] as ChatSendMessageArgs['messages'],
            reasoningEffort: 'high',
        };
        expect(schema.safeParse([args]).success).toBe(true);
        expect(schema.safeParse([{ ...args, reasoningEffort: null }]).success).toBe(true);
        expect(schema.safeParse([{ ...args, reasoningEffort: 'invalid' }]).success).toBe(false);
        expect(schema.safeParse([{ ...args, agentThoughtLevel: { id: 'thought', value: 'deep' } }]).success).toBe(true);
        expect(schema.safeParse([{ ...args, agentThoughtLevel: { id: '', value: 'deep' } }]).success).toBe(false);
        expect(schema.safeParse([{ ...args, agentModel: { id: 'model', value: 'two' } }]).success).toBe(true);
        expect(schema.safeParse([{ ...args, agentModel: { id: 'model', value: '' } }]).success).toBe(false);
        expect(schema.safeParse([{ ...args, unexpected: true }]).success).toBe(false);
    });
    beforeEach(() => {
        vi.clearAllMocks();
        setCoreLogger(logger);
        ai.convertToModelMessages.mockResolvedValue([]);
        ai.smoothStream.mockReturnValue('transform');
        ai.RetryError.isInstance.mockReturnValue(false);
    });

    it('rejects overlapping runs without disrupting the original and releases the reservation', async () => {
        const { controller } = createControllerDependencies();
        const service = (controller as unknown as { chatStreamingService: ChatStreamingService }).chatStreamingService;
        let finish!: () => void;
        const pending = new Promise<void>((resolve) => {
            finish = resolve;
        });
        vi.spyOn(service, 'createMessageStream').mockImplementation(async () => {
            return {
                [Symbol.asyncIterator]: async function* () {
                    await pending;
                    yield { type: 'finish' };
                },
            } as unknown as ReadableStream<never>;
        });
        const sender = { isDestroyed: vi.fn().mockReturnValue(false), send: vi.fn() };
        const event = createIpcEvent(sender);
        const args = { chatId: 'same', streamChannel: 'first', messages: [] as never[] } satisfies ChatSendMessageArgs;
        const first = controller.sendMessage(args, event);
        await controller.sendMessage({ ...args, streamChannel: 'second' }, event);
        expect(sender.send).toHaveBeenCalledWith(
            'second-error',
            expect.objectContaining({ message: expect.stringContaining('already running') }),
        );
        expect(service.runs.start('same')).toBeNull();
        finish();
        await first;
        expect(sender.send).toHaveBeenCalledWith('first-end');
        expect(service.runs.start('same')).not.toBeNull();
    });

    it('rejects a late request after the chat has been deleted', async () => {
        const { controller } = createControllerDependencies();
        const service = (controller as unknown as { chatStreamingService: ChatStreamingService }).chatStreamingService;
        const chats = (service as unknown as { chatService: { getChatById: ReturnType<typeof vi.fn> } }).chatService;
        chats.getChatById.mockResolvedValue(undefined);
        const sender = { isDestroyed: vi.fn().mockReturnValue(false), send: vi.fn() };
        await controller.sendMessage(
            { chatId: 'deleted', streamChannel: 'late', messages: [] as never[], modelIdentifier: 'provider:model' },
            createIpcEvent(sender),
        );
        expect(sender.send).toHaveBeenCalledWith(
            'late-error',
            expect.objectContaining({ message: 'Chat does not exist' }),
        );
        expect(service.runs.start('deleted')).not.toBeNull();
    });

    it('aborts an active stream and logs the action', () => {
        const { controller } = createControllerDependencies();
        const abortController = new AbortController();
        const abortSpy = vi.spyOn(abortController, 'abort');
        (controller as unknown as { activeStreams: Map<string, AbortController> }).activeStreams.set(
            'chan',
            abortController,
        );

        const sender = { isDestroyed: vi.fn().mockReturnValue(false), send: vi.fn() };
        (controller as unknown as { streamOwners: Map<string, unknown> }).streamOwners.set('chan', sender);
        controller.abortMessage(
            { streamChannel: 'chan' } satisfies ChatAbortArgs,
            createIpcEvent({
                isDestroyed: () => {
                    return false;
                },
                send: vi.fn(),
            }),
        );
        expect(abortSpy).not.toHaveBeenCalled();
        controller.abortMessage({ streamChannel: 'chan' } satisfies ChatAbortArgs, createIpcEvent(sender));

        expect(abortSpy).toHaveBeenCalledTimes(1);
        expect(
            (controller as unknown as { activeStreams: Map<string, AbortController> }).activeStreams.has('chan'),
        ).toBe(true);
        expect(logger.info).toHaveBeenCalledWith('Aborted stream for channel: chan');
    });

    it('streams chunks, persists messages, and emits end event on finish', async () => {
        const { controller, registry, messageService, personaService, mcpClientManager } = createControllerDependencies(
            {
                getById: vi.fn().mockResolvedValue({ details: 'persona-details' }),
            },
        );

        ai.convertToModelMessages.mockResolvedValue([{ role: 'user', content: 'hi' }]);
        ai.streamText.mockImplementation((options: StreamTextMockOptions) => {
            return {
                stream: async function* () {
                    yield { chunk: 1 };
                    yield { chunk: 2 };
                    await options.onFinish?.({ text: 'assistant', reasoningText: 'reasoning' });
                },
            };
        });

        const webContents = {
            isDestroyed: vi.fn(() => {
                return false;
            }),
            send: vi.fn(),
        };
        const event = createIpcEvent(webContents);

        await controller.sendMessage(
            {
                chatId: 'chat-id',
                streamChannel: 'chan',
                modelIdentifier: 'provider:model' as never,
                personaId: 'persona-id',
                messages: [
                    createUserMessage([
                        { type: 'text', text: 'Hello' },
                        { type: 'reasoning', text: 'Think' },
                    ]),
                ],
            },
            event,
        );

        expect(ai.smoothStream).toHaveBeenCalledWith({ delayInMs: 30 });
        expect(registry.languageModel).toHaveBeenCalledWith('provider:model');
        expect(personaService.getById).toHaveBeenCalledWith('persona-id');
        expect(mcpClientManager.getAllTools).toHaveBeenCalledTimes(1);
        expect(ai.stepCountIs).not.toHaveBeenCalled();
        expect(exa.createExaWebSearchTool).not.toHaveBeenCalled();

        const streamOptions = ai.streamText.mock.calls[0][0];
        expect(streamOptions.experimental_transform).toBe('transform');
        expect(streamOptions.instructions).toBe('persona-details');
        expect(streamOptions.messages).toEqual([{ role: 'user', content: 'hi' }]);
        expect(streamOptions.stopWhen).toBeUndefined();

        expect(messageService.createMessage).toHaveBeenCalledWith(
            {
                chatId: 'chat-id',
                id: '35c574f0-98ab-4c5a-9428-6e15cdb7e3c1',
                role: 'user',
                text: 'Hello',
                reasoning: 'Think',
                modelIdentifier: 'provider:model',
            },
            { path: null, registrationId: null, registrationEpoch: null },
        );
        expect(messageService.createMessage).toHaveBeenCalledWith(
            {
                id: expect.any(String),
                chatId: 'chat-id',
                role: 'assistant',
                text: 'assistant',
                personaName: null,
                reasoning: 'reasoning',
                modelIdentifier: 'provider:model',
            },
            { path: null, registrationId: null, registrationEpoch: null },
        );

        expect(webContents.send).toHaveBeenCalledWith('chan-data', { chunk: 1 });
        expect(webContents.send).toHaveBeenCalledWith('chan-data', { chunk: 2 });
        expect(webContents.send).toHaveBeenCalledWith('chan-end');

        expect(
            (controller as unknown as { activeStreams: Map<string, AbortController> }).activeStreams.has('chan'),
        ).toBe(false);
    });

    it('uses personaName lookup when personaId is not provided', async () => {
        const { controller, personaService } = createControllerDependencies({
            getByName: vi.fn().mockResolvedValue({ details: 'persona-by-name' }),
        });

        ai.convertToModelMessages.mockResolvedValue([{ role: 'user', content: 'hi' }]);
        ai.streamText.mockImplementation((options: StreamTextMockOptions) => {
            void options.onFinish?.({ text: '', reasoningText: '' });
            return {
                stream: () => {
                    return createAsyncIterable<unknown>([]);
                },
            };
        });

        const webContents = {
            isDestroyed: vi.fn(() => {
                return false;
            }),
            send: vi.fn(),
        };
        const event = createIpcEvent(webContents);

        await controller.sendMessage(
            {
                chatId: 'chat-id',
                streamChannel: 'chan',
                modelIdentifier: 'provider:model' as never,
                personaName: 'Persona',
                messages: [createUserMessage([{ type: 'text', text: 'Hello' }])],
            },
            event,
        );

        expect(personaService.getByName).toHaveBeenCalledWith('Persona');
        const streamOptions = ai.streamText.mock.calls[0][0];
        expect(streamOptions.instructions).toBe('persona-by-name');
        expect(streamOptions.messages).toEqual([{ role: 'user', content: 'hi' }]);
        expect(
            (controller as unknown as { activeStreams: Map<string, AbortController> }).activeStreams.has('chan'),
        ).toBe(false);
    });

    it('sends an error event when streamText throws', async () => {
        const { controller } = createControllerDependencies();

        ai.convertToModelMessages.mockResolvedValue([]);
        ai.streamText.mockImplementation(() => {
            throw new Error('boom');
        });

        const webContents = {
            isDestroyed: vi.fn(() => {
                return false;
            }),
            send: vi.fn(),
        };
        const event = createIpcEvent(webContents);

        await controller.sendMessage(
            {
                chatId: 'chat-id',
                streamChannel: 'chan',
                modelIdentifier: 'provider:model' as never,
                messages: [createUserMessage([{ type: 'text', text: 'Hello' }])],
            },
            event,
        );

        expect(logger.error).toHaveBeenCalledWith('Failed to start streamText:', expect.any(Error));
        expect(webContents.send).toHaveBeenCalledWith('chan-error', expect.any(Error));
        expect(
            (controller as unknown as { activeStreams: Map<string, AbortController> }).activeStreams.has('chan'),
        ).toBe(false);
    });

    it('adds the Exa web-search tool and stopWhen when Exa is enabled', async () => {
        const { controller } = createControllerDependencies({
            getEnabledExaConfig: vi.fn().mockResolvedValue({
                apiKey: 'exa-secret',
                enabled: true,
            }),
        });

        ai.streamText.mockImplementation(() => {
            return {
                stream: () => {
                    return createAsyncIterable<unknown>([]);
                },
            };
        });

        const webContents = {
            isDestroyed: vi.fn(() => {
                return false;
            }),
            send: vi.fn(),
        };
        const event = createIpcEvent(webContents);

        await controller.sendMessage(
            {
                chatId: 'chat-id',
                streamChannel: 'chan',
                modelIdentifier: 'provider:model' as never,
                messages: [createUserMessage([{ type: 'text', text: 'Hello' }])],
            },
            event,
        );

        const streamOptions = ai.streamText.mock.calls[0][0];
        expect(exa.createExaWebSearchTool).toHaveBeenCalledWith({ apiKey: 'exa-secret' });
        expect(streamOptions.tools).toEqual({ webSearch: 'exa-tool' });
        expect(ai.stepCountIs).toHaveBeenCalledWith(5);
        expect(streamOptions.stopWhen).toBe('step:5');
    });

    it('enables multi-step execution when MCP tools are present', async () => {
        const { controller } = createControllerDependencies({
            getAllTools: vi.fn().mockResolvedValue({ lookup: 'tool' }),
        });

        ai.streamText.mockImplementation(() => {
            return {
                stream: () => {
                    return createAsyncIterable<unknown>([]);
                },
            };
        });

        const webContents = {
            isDestroyed: vi.fn(() => {
                return false;
            }),
            send: vi.fn(),
        };
        const event = createIpcEvent(webContents);

        await controller.sendMessage(
            {
                chatId: 'chat-id',
                streamChannel: 'chan',
                modelIdentifier: 'provider:model' as never,
                messages: [createUserMessage([{ type: 'text', text: 'Hello' }])],
            },
            event,
        );

        const streamOptions = ai.streamText.mock.calls[0][0];
        expect(streamOptions.tools).toEqual({ lookup: 'tool' });
        expect(ai.stepCountIs).toHaveBeenCalledWith(5);
        expect(streamOptions.stopWhen).toBe('step:5');
    });

    it('logs streamText onError messages and prefers RetryError.lastError', async () => {
        const { controller } = createControllerDependencies();

        ai.convertToModelMessages.mockResolvedValue([]);

        let capturedOptions: StreamTextMockOptions | undefined;
        ai.streamText.mockImplementation((options: StreamTextMockOptions) => {
            capturedOptions = options;
            return {
                stream: () => {
                    return createAsyncIterable<unknown>([]);
                },
            };
        });

        const webContents = {
            isDestroyed: vi.fn(() => {
                return false;
            }),
            send: vi.fn(),
        };
        const event = createIpcEvent(webContents);

        await controller.sendMessage(
            {
                chatId: 'chat-id',
                streamChannel: 'chan',
                modelIdentifier: 'provider:model' as never,
                messages: [createUserMessage([{ type: 'text', text: 'Hello' }])],
            },
            event,
        );

        ai.RetryError.isInstance.mockReturnValue(true);
        await expect(async () => {
            await capturedOptions?.onError?.({ error: 'original', lastError: 'retry-last' });
        }).rejects.toBe('retry-last');

        expect(logger.error).toHaveBeenCalledWith('Stream error:', expect.anything());
        expect(
            (controller as unknown as { activeStreams: Map<string, AbortController> }).activeStreams.has('chan'),
        ).toBe(false);
    });

    it('exposes renderer-side no-op listener helpers', () => {
        const { controller } = createControllerDependencies();

        // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
        const cleanupData = controller.onData('x', () => {});
        // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
        const cleanupEnd = controller.onEnd('x', () => {});
        // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
        const cleanupError = controller.onError('x', () => {});

        expect(cleanupData).toEqual(expect.any(Function));
        expect(cleanupEnd).toEqual(expect.any(Function));
        expect(cleanupError).toEqual(expect.any(Function));

        expect(cleanupData()).toBeUndefined();
        expect(cleanupEnd()).toBeUndefined();
        expect(cleanupError()).toBeUndefined();
    });

    it('aborts and stops streaming when the WebContents is destroyed', async () => {
        const { controller } = createControllerDependencies();

        ai.convertToModelMessages.mockResolvedValue([]);
        ai.streamText.mockImplementation((options: StreamTextMockOptions) => {
            options.abortSignal.addEventListener('abort', () => {
                void options.onAbort?.({ steps: [] });
            });
            return {
                stream: () => {
                    return createAsyncIterable([{ chunk: 1 }]);
                },
            };
        });

        const webContents = {
            isDestroyed: vi.fn(() => {
                return true;
            }),
            send: vi.fn(),
        };
        const event = createIpcEvent(webContents);

        await controller.sendMessage(
            {
                chatId: 'chat-id',
                streamChannel: 'chan',
                modelIdentifier: 'provider:model' as never,
                messages: [createUserMessage([{ type: 'text', text: 'Hello' }])],
            },
            event,
        );

        expect(logger.info).toHaveBeenCalledWith('WebContents destroyed, stopping stream.');
        expect(webContents.send).not.toHaveBeenCalledWith('chan-data', expect.anything());
        expect(
            (controller as unknown as { activeStreams: Map<string, AbortController> }).activeStreams.has('chan'),
        ).toBe(false);
    });
});
