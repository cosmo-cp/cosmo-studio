import { ChatRequestOptions, ChatTransport, DefaultChatTransport, UIMessage, UIMessageChunk } from 'ai';

import { getHttpSessionId } from 'contracts/http-api/common';

// Note: The global AbortSignal type is used directly, no import needed for modern browsers/environments.
// Note: The browser's native ReadableStream is used, no import needed.

export class IpcChatTransport implements ChatTransport<UIMessage> {
    // Electron does not replay a stream after the renderer disconnects.
    reconnectToStream(): Promise<null> {
        return Promise.resolve(null);
    }

    async sendMessages(
        options: {
            trigger: 'submit-message' | 'regenerate-message';
            chatId: string;
            messageId: string | undefined;
            messages: UIMessage[];
            abortSignal: AbortSignal | undefined;
        } & ChatRequestOptions,
    ): Promise<ReadableStream<UIMessageChunk>> {
        const chatId = options.chatId;
        const streamChannel = `chat-stream-${chatId}-${crypto.randomUUID()}`;
        let cleanup = () => {
            window.api.streaming.removeListeners(streamChannel);
        };

        // Get modelId from metadata or fetch from chat
        const metadata = options?.metadata as
            | {
                  modelId?: string;
                  reasoningEffort?: 'low' | 'medium' | 'high' | null;
                  agentThoughtLevel?: { id: string; value: string };
                  agentModel?: { id: string; value: string };
                  mcpTools?: { serverId: string; name: string }[];
                  personaId?: string;
                  runtime?: 'model' | 'agent';
                  agentId?: string | null;
                  agentCwd?: string | null;
                  workspaceId?: string | null;
                  memoryReviewId?: string;
              }
            | undefined;
        const runtime = metadata?.runtime ?? 'model';
        let modelId = metadata?.modelId;
        let personaId = metadata?.personaId;
        let agentId = metadata?.agentId ?? null;

        // Fallback: fetch from chat if not in metadata (e.g., tool approval continuation - modelId is not passed from sendMessage)
        if ((runtime === 'model' && !modelId) || (runtime === 'agent' && !agentId)) {
            try {
                const chat = await window.api.chat?.getChatById(chatId);
                if (!modelId && chat?.selectedProvider && chat?.selectedModelId) {
                    modelId = `${chat.selectedProvider}:${chat.selectedModelId}`;
                    personaId = personaId || chat.selectedPersonaId || undefined;
                }
                agentId = agentId || chat?.selectedAgentId || null;
            } catch (e) {
                console.error('Failed to fetch chat for model info:', e);
            }
        }

        if (runtime === 'model' && !modelId) {
            return Promise.reject(new Error('modelId is required'));
        }
        if (runtime === 'agent' && !agentId) {
            return Promise.reject(new Error('agentId is required'));
        }
        if (options.abortSignal?.aborted) {
            throw new Error('Aborted by user');
        }

        const stream = new ReadableStream<UIMessageChunk>({
            start: function (controller) {
                const abortSignal = options.abortSignal;

                const onData = (chunk: unknown) => {
                    controller.enqueue(chunk as UIMessageChunk);
                };
                const onEnd = () => {
                    cleanup();
                    controller.close();
                };
                // biome-ignore lint/suspicious/noExplicitAny: Electron errors have an unknown, variable shape.
                const onError = (err: any) => {
                    cleanup();
                    // we don't know the structure of err, so being defensive
                    const msg = err?.error?.message || err?.message || err || 'Stream Error';
                    controller.error(new Error(msg));
                };
                const handleAbort = () => {
                    cleanup();
                    window.api.streaming.abortMessage({ streamChannel: streamChannel });
                    controller.error(new Error('Aborted by user'));
                };

                cleanup = () => {
                    window.api.streaming.removeListeners(streamChannel);
                    abortSignal?.removeEventListener('abort', handleAbort);
                };

                window.api.streaming.onData(`${streamChannel}`, onData);
                window.api.streaming.onEnd(`${streamChannel}`, onEnd);
                window.api.streaming.onError(`${streamChannel}`, onError);

                // Send to main process
                const messages = options.messages;

                try {
                    window.api.streaming.sendMessage({
                        chatId: chatId,
                        messages: messages,
                        streamChannel: streamChannel,
                        modelIdentifier: modelId,
                        reasoningEffort: metadata?.reasoningEffort,
                        agentThoughtLevel: metadata?.agentThoughtLevel,
                        agentModel: metadata?.agentModel,
                        mcpTools: metadata?.mcpTools,
                        personaId: personaId ?? undefined,
                        runtime: runtime,
                        agentId: agentId,
                        agentCwd: metadata?.agentCwd ?? null,
                        workspaceId: metadata?.workspaceId ?? null,
                        ...(metadata?.memoryReviewId ? { memoryReviewId: metadata.memoryReviewId } : {}),
                    });
                } catch (error) {
                    cleanup();
                    controller.error(error instanceof Error ? error : new Error('Failed to send message'));
                    return;
                }

                if (abortSignal) {
                    abortSignal.addEventListener('abort', handleAbort, { once: true });
                }
            },
            cancel: function () {
                // A canceled consumer cannot receive completion; stop its backend run too.
                cleanup();
                window.api.streaming.abortMessage({ streamChannel: streamChannel });
            },
        });
        return Promise.resolve(stream);
    }
}

export function createChatTransport(): ChatTransport<UIMessage> {
    const backend = process.env.NEXT_PUBLIC_COSMO_BACKEND ?? 'electron';

    if (backend === 'http') {
        const apiBase = process.env.NEXT_PUBLIC_COSMO_API_BASE ?? '/api';
        const normalizedBase = apiBase.endsWith('/') ? apiBase.slice(0, -1) : apiBase;
        return new DefaultChatTransport({
            api: `${normalizedBase}/chat`,
            headers: () => {
                return {
                    'x-cosmo-session': getHttpSessionId(),
                };
            },
            prepareSendMessagesRequest: (options) => {
                return {
                    body: {
                        ...options.body,
                        id: options.id,
                        messages: options.messages,
                        trigger: options.trigger,
                        messageId: options.messageId,
                        metadata: options.requestMetadata,
                    },
                };
            },
        });
    }

    return new IpcChatTransport();
}
