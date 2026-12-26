import type { NotificationRepository } from 'core/repositories/NotificationRepository';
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
import type {
    AcpAgentOptionsQuery,
    AcpSessionOptions,
    AcpThoughtOption,
    AcpThoughtQuery,
    ChatSendMessageArgs,
    Persona,
    Workspace,
} from 'core/dto';
import { type StoredAgentFileChange, summarizeAgentFileChanges } from 'core/types/AgentFileChange';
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
import { WorkspaceMemoryError } from 'core/types/workspace-memory';
import { CORETYPES } from 'core/types/types';
import { inject, injectable, optional } from 'inversify';
import { z } from 'zod';
import { TYPES } from '../types';
import { AcpAgentRuntimeService } from './AcpAgentRuntimeService';
import { buildAgentSkillInstructions } from './agentSkillInstructions';
import { captureAgentWorkspace } from './agent-workspace-changes';
import { ChatRunRegistry } from './ChatRunRegistry';
import { UserProfileService } from 'core/services/UserProfileService';
import { evaluateExperimentalFlags } from '../flags/experimental';
import { TaskRepository } from 'core/repositories/TaskRepository';
import { managementTools, taskManagement } from './TaskManagement';
import { taskInput, taskInstructions, taskProposal, type DraftHandler } from './ChatTask';
import { createExaWebSearchTool } from './ExaWebSearchTool';
import { WorkspaceExecutionLockService } from './WorkspaceExecutionLockService';
import { resolveWorkspaceMemoryCallerId } from './workspace-memory/callerContext';
import { TurnReviewService, type AuthorizedTurnContext } from './workspace-memory/TurnReviewService';

interface ChatStreamConfig {
    model: unknown;
    tools: ToolSet;
    hasTools: boolean;
    cleanup?: () => void;
    workspacePath?: string;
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
        @inject(CORETYPES.UserProfileService) private readonly profile: UserProfileService,
        @inject(CORETYPES.TaskRepository) private readonly tasks: TaskRepository,
        @inject(CORETYPES.NotificationRepository) private readonly notices?: NotificationRepository,
        @optional() @inject(TYPES.TurnReviewService) private readonly turnReviewService?: TurnReviewService,
    ) {}

    // Capture only scope identifiers while a review is pending, never the chat transcript.
    private taskAccess(chatId: string, personaId?: string, workspaceId?: string, path?: string) {
        return async () => {
            if (!workspaceId) return;
            const chat = await this.chatService.getChatById(chatId);
            if (chat?.workspaceId !== workspaceId || (chat.selectedPersonaId ?? null) !== (personaId ?? null)) return;
            if (personaId && (await this.personaService.getById(personaId))?.toolAccessMode !== 'all') return;
            const flags = await evaluateExperimentalFlags(() => {
                return this.profile.getExperimentalFlags();
            });
            if (!flags.tasks) return;
            const current = await this.workspaceService.get(workspaceId);
            if (current?.canonicalPath === path) return current;
        };
    }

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
        if (lastUserMsg.role === 'user' && !z.uuid().safeParse(lastUserMsg.id).success) {
            throw new Error('User message ID must be a UUID');
        }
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

        const requestedWorkspaceId = (runtime === 'agent' ? args.workspaceId : null) ?? existingChat.workspaceId;
        let authorizedTurn: AuthorizedTurnContext | undefined;
        let consumedTurn = false;
        if (args.memoryReviewId) {
            if (!this.turnReviewService) {
                throw new WorkspaceMemoryError('UNAVAILABLE', 'Workspace Memory turn authorization is unavailable.');
            }
            if (lastUserMsg.role !== 'user') {
                throw new WorkspaceMemoryError('UNSUPPORTED', 'Memory-assisted turns require a user message.');
            }
            const hasAttachments = lastUserMsg.parts.some((part) => {
                return part.type !== 'text' && part.type !== 'reasoning';
            });
            const hasExplicitTools = Boolean(args.mcpTools && args.mcpTools.length > 0);
            authorizedTurn = await this.turnReviewService.authorizeAtDispatch({
                memoryReviewId: args.memoryReviewId,
                callerId: resolveWorkspaceMemoryCallerId(),
                chatId: args.chatId,
                userMessageId: lastUserMsg.id,
                rawPromptText: rawTxtMsg ?? '',
                modelIdentifier: modelIdentifier ?? '',
                personaId: args.personaId,
                personaName: args.personaName,
                reasoningEffort: args.reasoningEffort,
                runtime: runtime,
                hasTools: hasExplicitTools,
                hasAttachments: hasAttachments,
                abortSignal: abortSignal,
            });
        }

        try {
            const workspaceWithEpoch = requestedWorkspaceId
                ? await this.workspaceService.getWithEpochById(requestedWorkspaceId)
                : runtime === 'agent' && args.agentCwd
                  ? await this.workspaceService.getWithEpochByCanonicalPath(args.agentCwd)
                  : undefined;
            const workspace = workspaceWithEpoch?.workspace;
            const targetWorkspaceId = requestedWorkspaceId ?? workspace?.id;
            // Missing keys denote legacy provenance; explicit nulls denote a turn with no linked registration.
            const workspaceSnapshot =
                authorizedTurn?.isRetry && authorizedTurn.existingSnapshot
                    ? authorizedTurn.existingSnapshot
                    : authorizedTurn
                      ? {
                            path:
                                workspaceWithEpoch && workspaceWithEpoch.workspace.id === authorizedTurn.workspaceId
                                    ? workspaceWithEpoch.workspace.canonicalPath
                                    : null,
                            registrationId: authorizedTurn.workspaceId,
                            registrationEpoch: authorizedTurn.epoch,
                        }
                      : workspaceWithEpoch
                        ? {
                              path: workspaceWithEpoch.workspace.canonicalPath,
                              registrationId: workspaceWithEpoch.workspace.id,
                              registrationEpoch: workspaceWithEpoch.epoch,
                          }
                        : requestedWorkspaceId
                          ? { path: null }
                          : {
                                path: null,
                                registrationId: null,
                                registrationEpoch: null,
                            };
            abortSignal.throwIfAborted();
            if (!authorizedTurn?.isRetry) {
                await this.messageService.createMessage(
                    {
                        ...(lastUserMsg.role === 'user' && { id: lastUserMsg.id }),
                        chatId: args.chatId,
                        role: lastUserMsg.role,
                        text: sanitizedText ?? null,
                        reasoning: rsnMsg ?? null,
                        modelIdentifier: persistedModelIdentifier ?? null,
                    },
                    workspaceSnapshot,
                );
            }

            if (authorizedTurn) {
                // Attach the verified reference block as an untrusted user-level message for this turn only.
                modelMessages.unshift({
                    role: 'user',
                    content: authorizedTurn.referenceBlock,
                });
            }

            if (runtime === 'agent' && targetWorkspaceId && targetWorkspaceId !== existingChat.workspaceId) {
                await this.chatService.updateSelectedWorkspaceForChat(args.chatId, targetWorkspaceId);
            }

            const allowed =
                !authorizedTurn && (persona ? persona.toolAccessMode === 'all' : !args.personaId && !args.personaName);
            const proposal =
                allowed &&
                lastUserMsg.role === 'user' &&
                (
                    await evaluateExperimentalFlags(() => {
                        return this.profile.getExperimentalFlags();
                    })
                ).tasks
                    ? taskProposal(lastUserMsg.id)
                    : undefined;
            const management = taskManagement(
                this.tasks,
                this.taskAccess(args.chatId, persona?.id, workspace?.id, workspace?.canonicalPath),
            );
            // Serialize parallel tool calls so only one write preview survives the turn.
            let queue = Promise.resolve();
            const dispatch: DraftHandler = async (input, name) => {
                const turn = queue.then(async () => {
                    if (proposal?.draft || management.result?.change) return 'Finish reviewing the pending task first.';
                    return name ? management.execute(input, name) : proposal!.execute(input);
                });
                queue = turn.then(
                    (): void => {
                        return undefined;
                    },
                    (): void => {
                        return undefined;
                    },
                );
                return turn;
            };
            const personaAgentMatches = !persona?.modelIdentifier || persona.modelIdentifier === `agent:${agentId}`;
            const effectiveAgentModel =
                args.agentModel ?? (personaAgentMatches ? (persona?.agentModel ?? undefined) : undefined);
            const switchedAgentModel = Boolean(
                args.agentModel &&
                    (!persona?.agentModel ||
                        args.agentModel.id !== persona.agentModel.id ||
                        args.agentModel.value !== persona.agentModel.value),
            );
            const effectiveAgentThoughtLevel =
                args.agentThoughtLevel ??
                (personaAgentMatches && !switchedAgentModel ? (persona?.agentThoughtLevel ?? undefined) : undefined);
            const streamConfig =
                runtime === 'agent'
                    ? await this.buildAcpAgentStreamConfig(
                          agentId!,
                          targetWorkspaceId ? null : args.agentCwd,
                          workspace,
                          args.chatId,
                          abortSignal,
                          persona,
                          args.mcpTools,
                          effectiveAgentThoughtLevel,
                          effectiveAgentModel,
                          args.chatId,
                          proposal ? dispatch : undefined,
                      )
                    : await this.buildModelStreamConfig(
                          modelIdentifier!,
                          persona,
                          args.mcpTools,
                          args.reasoningEffort,
                          Boolean(authorizedTurn),
                      );

            if (proposal && runtime === 'model') {
                streamConfig.tools = {
                    ...streamConfig.tools,
                    ...Object.fromEntries(
                        Object.entries(managementTools).map(([name, tool]) => {
                            return [
                                name,
                                {
                                    ...tool,
                                    execute: (input: unknown) => {
                                        return dispatch(input, name);
                                    },
                                },
                            ];
                        }),
                    ),
                    create_task: {
                        description: taskInstructions,
                        inputSchema: taskInput,
                        execute: async (input: unknown) => {
                            return dispatch(input);
                        },
                    },
                };
                streamConfig.hasTools = true;
            }
            const compareWorkspace = streamConfig.workspacePath
                ? await captureAgentWorkspace(streamConfig.workspacePath)
                : undefined;
            const responseId = randomUUID();
            const source = { chatId: args.chatId };
            await this.notices?.resolve(source);
            let waiting = false;
            let failed = false;
            // Both the provider and the UI stream can report the same error.
            const reportFailure = () => {
                if (failed || abortSignal.aborted) return;
                failed = true;
                void this.notices?.resolve(source).then(() => {
                    return this.notices?.publish(source, responseId, 'chatError');
                });
            };
            let changedFiles: StoredAgentFileChange[] | undefined;
            let comparing: Promise<StoredAgentFileChange[]> | undefined;
            let saved = false;

            // Reuse the same final snapshot for the persisted response and the renderer's finish event.
            async function collectWorkspaceChanges() {
                if (!compareWorkspace) return;
                comparing ??= compareWorkspace().catch((): StoredAgentFileChange[] => {
                    return [];
                });
                changedFiles = await comparing;
            }

            const saveAssistant = async (text: string | null, reasoning: string | null) => {
                if (saved) return;
                saved = true;
                await this.messageService.createMessage(
                    {
                        id: responseId,
                        chatId: args.chatId,
                        role: 'assistant',
                        text: text,
                        reasoning: reasoning,
                        modelIdentifier: persistedModelIdentifier ?? null,
                        personaName: persona?.name ?? null,
                        ...(changedFiles?.length && { changedFiles: changedFiles }),
                    },
                    workspaceSnapshot,
                );
            };

            // Save a filesystem summary even when the agent stops before writing its final response.
            const finishInterrupted = async () => {
                try {
                    await collectWorkspaceChanges();
                    if (changedFiles?.length) await saveAssistant(null, null);
                } finally {
                    streamConfig.cleanup?.();
                }
            };

            const guardedModel = wrapLanguageModel({
                // @ts-expect-error/type-does-not-exist
                model: streamConfig.model,
                middleware: this.guardrailsService.createMiddleware(),
            });

            if (authorizedTurn) {
                abortSignal.throwIfAborted();
                authorizedTurn.consume();
                consumedTurn = true;
            }

            const result = streamText({
                model: guardedModel,
                reasoning: streamConfig.reasoning,
                providerOptions: streamConfig.providerOptions,
                instructions: persona?.systemPrompt || persona?.details || undefined,
                messages: modelMessages,
                tools: authorizedTurn ? undefined : streamConfig.tools,
                stopWhen: authorizedTurn ? undefined : streamConfig.hasTools ? stepCountIs(5) : undefined,
                ...(authorizedTurn ? { maxRetries: 0 } : {}),
                abortSignal: abortSignal,
                experimental_transform: smoothStream({ delayInMs: 30 }),
                onAbort: async () => {
                    await this.notices?.resolve(source);
                    await finishInterrupted();
                },
                onChunk: async ({ chunk }) => {
                    if (chunk.type === 'tool-approval-request' && !chunk.isAutomatic) {
                        waiting = true;
                        await this.notices?.publish(source, responseId, 'approval', chunk.approvalId);
                    }
                },
                onFinish: async (result) => {
                    await collectWorkspaceChanges();
                    streamConfig.cleanup?.();
                    let assistantText = result.text ?? null;
                    if (assistantText) {
                        const evalResult = await this.guardrailsService.evaluateText(assistantText, 'assistant');
                        if (evalResult.redacted && evalResult.sanitizedText) {
                            assistantText = evalResult.sanitizedText;
                        }
                    }
                    await saveAssistant(assistantText, result.reasoningText ?? null);
                    if (
                        result.finishReason === 'error' ||
                        result.finishReason === 'content-filter' ||
                        result.finishReason === 'length'
                    )
                        reportFailure();
                    if (!waiting && !failed && !abortSignal.aborted) {
                        await this.notices?.publish(
                            source,
                            responseId,
                            proposal?.draft || management.result?.change
                                ? 'review'
                                : runtime === 'agent'
                                  ? 'agent'
                                  : 'response',
                        );
                    }
                },
                onError: (error) => {
                    reportFailure();
                    getCoreLogger().error('Stream error:', error);
                    const cause = RetryError.isInstance(error) ? error.lastError : (error.error ?? error);
                    if (compareWorkspace) {
                        return finishInterrupted().then(() => {
                            throw cause;
                        });
                    }
                    streamConfig.cleanup?.();
                    throw cause;
                },
            });

            // Publish the finish event after the SDK has persisted the patches in its onFinish callback.
            let finish: typeof result.stream extends ReadableStream<infer Part> ? Part : never;
            const stream = compareWorkspace
                ? result.stream.pipeThrough(
                      new TransformStream({
                          transform: function (part, controller) {
                              if (part.type === 'finish') finish = part;
                              else controller.enqueue(part);
                          },
                          flush: function (controller) {
                              if (finish) controller.enqueue(finish);
                          },
                      }),
                  )
                : result.stream;
            return toUIMessageStream({
                stream: stream,
                // The SDK assigns a server message ID only when original messages are supplied.
                originalMessages: [],
                generateMessageId: () => {
                    return responseId;
                },
                sendReasoning: true,
                sendSources: true,
                messageMetadata: () => {
                    return {
                        modelId: persistedModelIdentifier,
                        ...(authorizedTurn && { memoryUsed: true }),
                        ...(proposal?.draft && { taskDraft: proposal.draft }),
                        ...(!proposal?.draft && management.result && { taskResult: management.result }),
                        ...(persona?.name && { personaName: persona.name }),
                        ...(changedFiles?.length && { changedFiles: summarizeAgentFileChanges(changedFiles) }),
                    };
                },
                onError: (error) => {
                    reportFailure();
                    streamConfig.cleanup?.();
                    getCoreLogger().error('Failed during chat UI message stream:', error);
                    if (error instanceof Error) {
                        return error.message;
                    }
                    return 'Stream Error';
                },
            });
        } finally {
            if (authorizedTurn && !consumedTurn) {
                authorizedTurn.release();
            }
        }
    }

    private async buildModelStreamConfig(
        modelIdentifier: string,
        persona?: Persona,
        selectedTools?: ChatSendMessageArgs['mcpTools'],
        requestedEffort?: ChatSendMessageArgs['reasoningEffort'],
        skipTools = false,
    ): Promise<ChatStreamConfig> {
        const model =
            skipTools && typeof this.modelProviderService.getNoRedirectLanguageModel === 'function'
                ? await this.modelProviderService.getNoRedirectLanguageModel(modelIdentifier)
                : (await this.modelProviderService.getModelProviderRegistry()).languageModel(
                      modelIdentifier as `${string}:${string}`,
                  );
        const tools = skipTools ? {} : await this.buildTools(persona, selectedTools);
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
            model: model,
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
        const workspaceId = input.workspaceId ?? chat.workspaceId;
        const workspace = workspaceId ? await this.workspaceService.get(workspaceId) : undefined;
        const config = await this.buildAcpAgentStreamConfig(
            input.agentId,
            workspaceId ? null : input.cwd,
            workspace,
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

    // Discover agent models and effort levels outside a chat session (e.g. persona configuration).
    public async getAgentOptions(input: AcpAgentOptionsQuery): Promise<AcpSessionOptions> {
        const workspace = input.workspaceId ? await this.workspaceService.get(input.workspaceId) : undefined;
        const config = await this.buildAcpAgentStreamConfig(
            input.agentId,
            input.workspaceId ? null : input.cwd,
            workspace,
            undefined,
            new AbortController().signal,
            undefined,
            [],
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

    // Start the ACP session with the same workspace selection captured for the turn.
    private async buildAcpAgentStreamConfig(
        agentId: string,
        cwd: string | null | undefined,
        workspace: Workspace | undefined,
        chatId: string | undefined,
        abortSignal: AbortSignal,
        persona?: Persona,
        selectedTools?: ChatSendMessageArgs['mcpTools'],
        thoughtLevel?: ChatSendMessageArgs['agentThoughtLevel'],
        agentModel?: ChatSendMessageArgs['agentModel'],
        leaseOwnerId = chatId ?? `options:${randomUUID()}`,
        draft?: DraftHandler,
    ): Promise<ChatStreamConfig> {
        let canonicalPath = workspace?.canonicalPath ?? (cwd || null);
        let allowConcurrent = workspace?.allowConcurrentSessions ?? false;

        if (canonicalPath) {
            const reachability = await this.workspaceService.validateReachability(canonicalPath);
            if (!reachability.reachable) {
                throw new Error(reachability.error ?? `Workspace path is inaccessible: ${canonicalPath}`);
            }
            canonicalPath = reachability.canonicalPath!;
            if (!workspace) {
                const registeredWorkspace = await this.workspaceService.getByCanonicalPath(canonicalPath);
                allowConcurrent = registeredWorkspace?.allowConcurrentSessions ?? false;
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
                ...(draft ? [draft] : []),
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
                workspacePath: canonicalPath ?? this.acpAgentRuntimeService.getWorkingDirectory?.(provider),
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
