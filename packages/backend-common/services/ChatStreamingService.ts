import { randomUUID } from 'crypto';
import {
    convertToModelMessages,
    ModelMessage,
    RetryError,
    smoothStream,
    stepCountIs,
    streamText,
    toUIMessageStream,
    wrapLanguageModel,
    type ToolSet,
    type UIMessageChunk,
} from 'ai';
import type { AcpSessionOptions, AcpThoughtOption, AcpThoughtQuery, ChatSendMessageArgs, Persona } from 'core/dto';
import { getCoreLogger } from 'core/platform/CoreLogger';
import { resolveReasoningEffort } from 'core/reasoningEffort';
import { ChatService } from 'core/services/ChatService';
import { GuardrailsService } from 'core/services/GuardrailsService';
import { McpClientManager } from 'core/services/McpClientManager';
import { MessageService } from 'core/services/MessageService';
import { ModelProviderService } from 'core/services/ModelProviderService';
import { PersonaService } from 'core/services/PersonaService';
import { SkillService } from 'core/services/SkillService';
import { WebSearchConfigService } from 'core/services/WebSearchConfigService';
import { WorkspaceService } from 'core/services/WorkspaceService';
import { CORETYPES } from 'core/types/types';
import { inject, injectable } from 'inversify';
import { TYPES } from '../types';
import { AcpAgentRuntimeService } from './AcpAgentRuntimeService';
import { buildAgentSkillInstructions } from './agentSkillInstructions';
import { ChatRunRegistry } from './ChatRunRegistry';
import { createExaWebSearchTool } from './ExaWebSearchTool';
import { WorkspaceExecutionLockService } from './WorkspaceExecutionLockService';

interface ChatStreamConfig {
    model: unknown;
    tools: ToolSet;
    hasTools: boolean;
    cleanup?: () => void;
    reasoning?: 'low' | 'medium' | 'high';
    providerOptions?: Record<string, Record<string, string>>;
    thoughtOptions?: AcpThoughtOption[];
    agentModelOptions?: AcpThoughtOption[];
}

@injectable()
export class ChatStreamingService {
    public readonly runs = new ChatRunRegistry();

    constructor(
        @inject(CORETYPES.ModelProviderService)
        private readonly modelProviderService: ModelProviderService,
        @inject(CORETYPES.MessageService)
        private readonly messageService: MessageService,
        @inject(CORETYPES.PersonaService)
        private readonly personaService: PersonaService,
        @inject(CORETYPES.McpClientManager)
        private readonly mcpClientManager: McpClientManager,
        @inject(CORETYPES.WebSearchConfigService)
        private readonly webSearchConfigService: WebSearchConfigService,
        @inject(TYPES.AcpAgentRuntimeService)
        private readonly acpAgentRuntimeService: AcpAgentRuntimeService,
        @inject(CORETYPES.ChatService)
        private readonly chatService: ChatService,
        @inject(TYPES.WorkspaceExecutionLockService)
        private readonly workspaceLockService: WorkspaceExecutionLockService,
        @inject(CORETYPES.WorkspaceService)
        private readonly workspaceService: WorkspaceService,
        @inject(CORETYPES.GuardrailsService)
        private readonly guardrailsService: GuardrailsService,
        @inject(CORETYPES.SkillService)
        private readonly skillService: SkillService,
    ) {}

    // Build the model response stream once so Electron IPC and HTTP can deliver it differently.
    public async createMessageStream(
        args: ChatSendMessageArgs,
        abortSignal: AbortSignal,
    ): Promise<ReadableStream<UIMessageChunk>> {
        const existingChat = await this.chatService.getChatById(args.chatId);
        if (!existingChat) throw new Error('Chat does not exist');
        abortSignal.throwIfAborted();
        const persona = args.personaId
            ? await this.personaService.getById(args.personaId)
            : args.personaName
              ? await this.personaService.getByName(args.personaName)
              : undefined;
        const intelligence = persona?.modelIdentifier;
        const runtime = intelligence
            ? intelligence.startsWith('agent:')
                ? 'agent'
                : 'model'
            : (args.runtime ?? 'model');
        const agentId = intelligence?.startsWith('agent:') ? intelligence.slice(6) : args.agentId;
        const modelIdentifier =
            intelligence && !intelligence.startsWith('agent:') ? intelligence : args.modelIdentifier;
        if (runtime === 'model' && !modelIdentifier)
            throw new Error('modelIdentifier is required but was not provided');
        if (runtime === 'agent' && !agentId) throw new Error('agentId is required but was not provided');

        const lastUserMsg = args.messages[args.messages.length - 1];
        const rawTxtMsg = lastUserMsg.parts.find((part) => {
            return part.type === 'text';
        })?.text;
        const rsnMsg = lastUserMsg.parts.find((part) => {
            return part.type === 'reasoning';
        })?.text;
        const persistedModelIdentifier = runtime === 'agent' ? `agent:${agentId}` : modelIdentifier;

        let sanitizedText = rawTxtMsg;
        if (rawTxtMsg) {
            sanitizedText = await this.guardrailsService.sanitizeInput(rawTxtMsg);
        }

        const messagesToConvert =
            sanitizedText && sanitizedText !== rawTxtMsg
                ? args.messages.map((m, idx) => {
                      if (idx !== args.messages.length - 1) return m;
                      return {
                          ...m,
                          parts: m.parts.map((p) => {
                              return p.type === 'text' ? { ...p, text: sanitizedText! } : p;
                          }),
                      };
                  })
                : args.messages;

        // Interrupted tool calls have no result and cannot be sent as model history.
        const modelMessages: ModelMessage[] = await convertToModelMessages(messagesToConvert, {
            ignoreIncompleteToolCalls: true,
        });

        // ACP retains only the latest user message in a reused session, so attach skills there.
        if (runtime === 'agent') {
            const selectedNames = persona
                ? (persona.skills ?? [])
                : args.personaId || args.personaName
                  ? []
                  : undefined;
            const skills = await buildAgentSkillInstructions(this.skillService, selectedNames);
            const lastMessage = modelMessages[modelMessages.length - 1];
            if (skills && lastMessage?.role === 'user') {
                const content =
                    typeof lastMessage.content === 'string'
                        ? [{ type: 'text' as const, text: lastMessage.content }]
                        : lastMessage.content;
                modelMessages[modelMessages.length - 1] = {
                    ...lastMessage,
                    content: [{ type: 'text', text: skills }, ...content],
                };
            }
        }

        abortSignal.throwIfAborted();
        await this.messageService.createMessage({
            chatId: args.chatId,
            role: lastUserMsg.role,
            text: sanitizedText ?? null,
            reasoning: rsnMsg ?? null,
            modelIdentifier: persistedModelIdentifier ?? null,
        });

        let targetWorkspaceId = args.workspaceId ?? existingChat.workspaceId ?? null;
        if (runtime === 'agent' && args.workspaceId && args.workspaceId !== existingChat.workspaceId) {
            await this.chatService.updateSelectedWorkspaceForChat(args.chatId, args.workspaceId);
            targetWorkspaceId = args.workspaceId;
        } else if (runtime === 'agent' && !targetWorkspaceId && args.agentCwd) {
            const ws = await this.workspaceService.getByCanonicalPath(args.agentCwd);
            if (ws) {
                targetWorkspaceId = ws.id;
                await this.chatService.updateSelectedWorkspaceForChat(args.chatId, ws.id);
            }
        }

        const streamConfig =
            runtime === 'agent'
                ? await this.buildAcpAgentStreamConfig(
                      agentId!,
                      args.agentCwd,
                      targetWorkspaceId,
                      args.chatId,
                      abortSignal,
                      persona,
                      args.mcpTools,
                      args.agentThoughtLevel,
                      args.agentModel,
                  )
                : await this.buildModelStreamConfig(modelIdentifier!, persona, args.mcpTools, args.reasoningEffort);

        const guardedModel = wrapLanguageModel({
            // @ts-expect-error/type-does-not-exist
            model: streamConfig.model,
            middleware: this.guardrailsService.createMiddleware(),
        });

        const result = streamText({
            model: guardedModel,
            reasoning: streamConfig.reasoning,
            providerOptions: streamConfig.providerOptions,
            instructions: persona?.systemPrompt || persona?.details || undefined,
            messages: modelMessages,
            tools: streamConfig.tools,
            stopWhen: streamConfig.hasTools ? stepCountIs(5) : undefined,
            abortSignal: abortSignal,
            experimental_transform: smoothStream({ delayInMs: 30 }),
            onAbort: () => {
                streamConfig.cleanup?.();
            },
            onFinish: async (result) => {
                streamConfig.cleanup?.();
                let assistantText = result.text ?? null;
                if (assistantText) {
                    const evalResult = await this.guardrailsService.evaluateText(assistantText, 'assistant');
                    if (evalResult.redacted && evalResult.sanitizedText) {
                        assistantText = evalResult.sanitizedText;
                    }
                }
                await this.messageService.createMessage({
                    chatId: args.chatId,
                    role: 'assistant',
                    text: assistantText,
                    reasoning: result.reasoningText ?? null,
                    modelIdentifier: persistedModelIdentifier ?? null,
                    personaName: persona?.name ?? null,
                });
            },
            onError: (error) => {
                streamConfig.cleanup?.();
                getCoreLogger().error('Stream error:', error);
                if (RetryError.isInstance(error)) {
                    throw error.lastError;
                }
                throw error.error ?? error;
            },
        });

        return toUIMessageStream({
            stream: result.stream,
            sendReasoning: true,
            sendSources: true,
            messageMetadata: () => {
                return {
                    modelId: persistedModelIdentifier,
                    ...(persona?.name && { personaName: persona.name }),
                };
            },
            onError: (error) => {
                streamConfig.cleanup?.();
                getCoreLogger().error('Failed during chat UI message stream:', error);
                if (error instanceof Error) {
                    return error.message;
                }
                return 'Stream Error';
            },
        });
    }

    private async buildModelStreamConfig(
        modelIdentifier: string,
        persona?: Persona,
        selectedTools?: ChatSendMessageArgs['mcpTools'],
        requestedEffort?: ChatSendMessageArgs['reasoningEffort'],
    ): Promise<ChatStreamConfig> {
        const modelProviderRegistry = await this.modelProviderService.getModelProviderRegistry();
        const tools = await this.buildTools(persona, selectedTools);
        const [providerName, ...modelParts] = modelIdentifier.split(':');
        const effort = requestedEffort === undefined ? persona?.reasoningEffort : requestedEffort;
        const providers = effort ? await this.modelProviderService.getProvidersWithModels() : [];
        const provider = providers.find((item) => {
            return item.name === providerName;
        });
        const reasoning = provider
            ? resolveReasoningEffort(
                  provider.type,
                  modelParts.join(':'),
                  provider.models.some((model) => {
                      return model.modelId === modelParts.join(':') && Boolean(model.reasoning);
                  }),
                  effort,
              )
            : undefined;
        return {
            providerOptions:
                provider?.type === 'huggingface' && reasoning
                    ? { huggingface: { reasoningEffort: reasoning } }
                    : undefined,
            reasoning: reasoning,
            model: modelProviderRegistry.languageModel(modelIdentifier as `${string}:${string}`),
            tools: tools,
            hasTools: Object.keys(tools).length > 0,
        };
    }

    // Discover values on the same pooled session identity used by the next chat turn.
    public async getAgentThoughtOptions(input: AcpThoughtQuery): Promise<AcpSessionOptions> {
        const chat = await this.chatService.getChatById(input.chatId);
        if (!chat) throw new Error('Chat does not exist');
        const persona = input.personaId ? await this.personaService.getById(input.personaId) : undefined;
        if (persona?.modelIdentifier && persona.modelIdentifier !== `agent:${input.agentId}`)
            throw new Error('Persona agent does not match');
        const config = await this.buildAcpAgentStreamConfig(
            input.agentId,
            input.cwd,
            input.workspaceId ?? chat.workspaceId,
            input.chatId,
            new AbortController().signal,
            persona,
            input.mcpTools,
            undefined,
            input.agentModel,
            `options:${randomUUID()}`,
        );
        try {
            return { models: config.agentModelOptions ?? [], thoughts: config.thoughtOptions ?? [] };
        } finally {
            config.cleanup?.();
        }
    }

    private async buildAcpAgentStreamConfig(
        agentId: string,
        cwd: string | null | undefined,
        workspaceId: string | null | undefined,
        chatId: string,
        abortSignal: AbortSignal,
        persona?: Persona,
        selectedTools?: ChatSendMessageArgs['mcpTools'],
        thoughtLevel?: ChatSendMessageArgs['agentThoughtLevel'],
        agentModel?: ChatSendMessageArgs['agentModel'],
        leaseOwnerId = chatId,
    ): Promise<ChatStreamConfig> {
        let canonicalPath: string | null = null;
        let allowConcurrent = false;

        if (workspaceId) {
            const ws = await this.workspaceService.get(workspaceId);
            if (ws) {
                canonicalPath = ws.canonicalPath;
                allowConcurrent = ws.allowConcurrentSessions;
            }
        } else if (cwd) {
            canonicalPath = cwd;
        }

        if (canonicalPath) {
            const reachability = await this.workspaceService.validateReachability(canonicalPath);
            if (!reachability.reachable) {
                throw new Error(reachability.error ?? `Workspace path is inaccessible: ${canonicalPath}`);
            }
            canonicalPath = reachability.canonicalPath!;
            if (!workspaceId) {
                const workspace = await this.workspaceService.getByCanonicalPath(canonicalPath);
                allowConcurrent = workspace?.allowConcurrentSessions ?? false;
            }
            this.workspaceLockService.acquireLease(canonicalPath, 'chat', leaseOwnerId, abortSignal, allowConcurrent);
        }

        let provider: Awaited<ReturnType<AcpAgentRuntimeService['createProvider']>> | undefined;
        try {
            provider = await this.acpAgentRuntimeService.createProvider(
                agentId,
                canonicalPath,
                chatId,
                persona
                    ? persona.toolAccessMode === 'all'
                        ? null
                        : persona.toolAccessMode === 'custom'
                          ? persona.allowedMcpServers
                          : []
                    : null,
                selectedTools,
            );
            if (agentModel) await this.acpAgentRuntimeService.setModelOption(provider, agentModel);
            if (thoughtLevel) await this.acpAgentRuntimeService.setThoughtOption(provider, thoughtLevel);
            const agentModelOptions = (await this.acpAgentRuntimeService.getAvailableModels?.(provider)) ?? [];
            const thoughtOptions = this.acpAgentRuntimeService.getThoughtOptions?.(provider) ?? [];
            const model = provider.languageModel();
            const tools = (provider.tools ?? {}) as ToolSet;
            const activeProvider = provider;
            let cleanedUp = false;
            const cleanup = () => {
                if (cleanedUp) return;
                cleanedUp = true;
                if (canonicalPath) {
                    this.workspaceLockService.releaseLease(canonicalPath, leaseOwnerId);
                }
                activeProvider.cleanup();
            };

            return {
                model: model,
                tools: tools,
                hasTools: Object.keys(tools).length > 0,
                cleanup: cleanup,
                thoughtOptions: thoughtOptions,
                agentModelOptions: agentModelOptions,
            };
        } catch (error) {
            if (canonicalPath) {
                this.workspaceLockService.releaseLease(canonicalPath, leaseOwnerId);
            }
            provider?.cleanup();
            throw error;
        }
    }

    private async buildTools(persona?: Persona, selectedTools?: ChatSendMessageArgs['mcpTools']): Promise<ToolSet> {
        if (persona?.toolAccessMode === 'none') return {};
        const serverIds = persona?.toolAccessMode === 'custom' ? persona.allowedMcpServers : undefined;
        const tools =
            selectedTools === undefined
                ? await this.mcpClientManager.getAllTools(serverIds)
                : await this.mcpClientManager.getAllTools(serverIds, selectedTools);
        if (persona) return tools;
        const exaConfig = await this.webSearchConfigService.getEnabledExaConfig();

        if (!exaConfig) {
            return tools;
        }

        return {
            ...tools,
            webSearch: createExaWebSearchTool({
                apiKey: exaConfig.apiKey,
            }),
        };
    }
}
