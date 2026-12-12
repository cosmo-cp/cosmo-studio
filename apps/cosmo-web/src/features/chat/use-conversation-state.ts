'use client';

import {
    useUpdateSelectedAgentMutation,
    useUpdateSelectedModelMutation,
    useUpdateSelectedPersonaMutation,
    useUpdateSelectedWorkspaceMutation,
} from '@/features/chat/chat-api';
import { useChatSessions } from '@/features/chat/chat-session-provider';
import { useAppStore } from '@/lib/store/hooks';
import { WEB_SEARCH_NONE_OPTION_ID } from '@/lib/web-search-options';
import { Chat as ActiveChat, useChat } from '@ai-sdk/react';
import type { UIMessage } from 'ai';
import type { Chat } from 'core/dto';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';

interface ModelChangePayload {
    providerName: string;
    modelId: string;
}

interface AgentChangePayload {
    agentId: string | null;
    runtime: 'model' | 'agent';
}

interface PersonaChangePayload {
    personaId: string | null;
}

// Connect either chat surface to the renderer-owned session.
export function useConversationState(
    selectedChat: Chat | null,
    syncChatQuery: (chatId: string, updates: Partial<Chat>) => void,
) {
    const sessions = useChatSessions();
    useSyncExternalStore(sessions.subscribe, sessions.snapshot, sessions.snapshot);
    const selectedWebSearchOptionByChatId = useAppStore((state) => {
        return state.selectedWebSearchOptionByChatId;
    });
    const setSelectedWebSearchOption = useAppStore((state) => {
        return state.setSelectedWebSearchOption;
    });
    const [session, setSession] = useState<ActiveChat<UIMessage> | null>(null);
    const fallback = useMemo(() => {
        return new ActiveChat<UIMessage>({ id: 'unselected' });
    }, []);
    const [updateSelectedModel] = useUpdateSelectedModelMutation();
    const [updateSelectedAgent] = useUpdateSelectedAgentMutation();
    const [updateSelectedPersona] = useUpdateSelectedPersonaMutation();
    const [updateSelectedWorkspace] = useUpdateSelectedWorkspaceMutation();

    const selectedId = selectedChat?.id;
    useEffect(() => {
        let current = true;
        if (selectedId) {
            void sessions
                .acquire(selectedId)
                .then((chat) => {
                    if (current) setSession(chat);
                })
                .catch((error) => {
                    if (current) toast.error('Failed to load chat', { description: String(error) });
                });
        }
        return () => {
            current = false;
        };
    }, [selectedId, sessions]);
    const activeSession = session?.id === selectedId ? session : null;
    const { messages, sendMessage, status, error, addToolApprovalResponse, stop } = useChat<UIMessage>({
        chat: activeSession ?? fallback,
    });

    const changeSelectedModel = useCallback(
        ({ providerName, modelId }: ModelChangePayload) => {
            if (!selectedChat) {
                return;
            }

            syncChatQuery(selectedChat.id, {
                selectedProvider: providerName,
                selectedModelId: modelId,
                selectedRuntime: 'model',
            });

            void updateSelectedModel({
                chatId: selectedChat.id,
                modelIdentifier: {
                    selectedProvider: providerName,
                    selectedModelId: modelId,
                },
            });
        },
        [selectedChat, syncChatQuery, updateSelectedModel],
    );

    const changeSelectedAgent = useCallback(
        ({ agentId, runtime }: AgentChangePayload) => {
            if (!selectedChat) {
                return;
            }

            syncChatQuery(selectedChat.id, {
                selectedAgentId: agentId,
                selectedRuntime: runtime,
            });

            void updateSelectedAgent({
                chatId: selectedChat.id,
                agentIdentifier: {
                    selectedAgentId: agentId,
                    selectedRuntime: runtime,
                },
            });
        },
        [selectedChat, syncChatQuery, updateSelectedAgent],
    );

    const changeSelectedPersona = useCallback(
        ({ personaId }: PersonaChangePayload) => {
            if (!selectedChat) {
                return;
            }

            syncChatQuery(selectedChat.id, {
                selectedPersonaId: personaId,
            });

            void updateSelectedPersona({
                chatId: selectedChat.id,
                personaIdentifier: {
                    selectedPersonaId: personaId,
                },
            });
        },
        [selectedChat, syncChatQuery, updateSelectedPersona],
    );

    const changeWebSearchOption = useCallback(
        (optionId: string) => {
            if (!selectedChat) {
                return;
            }

            setSelectedWebSearchOption({ chatId: selectedChat.id, optionId: optionId });
        },
        [selectedChat, setSelectedWebSearchOption],
    );

    const changeSelectedWorkspace = useCallback(
        (workspaceId: string | null) => {
            if (!selectedChat) {
                return;
            }

            syncChatQuery(selectedChat.id, {
                workspaceId: workspaceId,
            });

            void updateSelectedWorkspace({
                chatId: selectedChat.id,
                workspaceId: workspaceId,
            });
        },
        [selectedChat, syncChatQuery, updateSelectedWorkspace],
    );

    const selectedWorkspaceId = selectedChat?.workspaceId ?? null;
    const isChatActive = selectedChat ? sessions.isRunning(selectedChat.id) : false;
    const isWorkspaceLocked = isChatActive || status === 'submitted' || status === 'streaming';

    const selectedWebSearchOptionId = selectedChat
        ? (selectedWebSearchOptionByChatId[selectedChat.id] ?? WEB_SEARCH_NONE_OPTION_ID)
        : WEB_SEARCH_NONE_OPTION_ID;

    return {
        chatReady: !!activeSession && !sessions.isDeleting(selectedChat?.id ?? ''),
        messages: messages,
        status: status,
        error: error,
        addToolApprovalResponse: addToolApprovalResponse,
        sendMessage: sendMessage,
        stop: stop,
        selectedWorkspaceId: selectedWorkspaceId,
        selectedWebSearchOptionId: selectedWebSearchOptionId,
        isWorkspaceLocked: isWorkspaceLocked,
        changeSelectedModel: changeSelectedModel,
        changeSelectedAgent: changeSelectedAgent,
        changeSelectedPersona: changeSelectedPersona,
        changeWebSearchOption: changeWebSearchOption,
        changeSelectedWorkspace: changeSelectedWorkspace,
    };
}
