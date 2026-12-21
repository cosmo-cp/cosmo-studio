'use client';

import {
    useCreateChatMutation,
    useDeleteChatMutation,
    useGetChatsQuery,
    useSelectChatMutation,
    useTogglePinnedChatMutation,
} from '@/features/chat/chat-api';
import { useChatSessions } from '@/features/chat/chat-session-provider';
import { useAppStore } from '@/lib/store/hooks';
import type { Chat } from 'core/dto';
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useConversationState } from './use-conversation-state';

// Keep the chat page API small so the page component stays presentational.
export function useChatPageState() {
    const {
        selectedChatId,
        searchHistoryQuery,
        searchQuery,
        currentMatchIndex,
        totalMatches,
        clearConversationSearch,
        ensureChatDefaults,
        setChatHistorySearchQuery,
        setConversationSearchQuery,
        setCurrentMatchIndex,
        setSelectedChatId,
        setTotalMatches,
    } = useAppStore(
        useShallow((state) => {
            return {
                selectedChatId: state.selectedChatId,
                searchHistoryQuery: state.searchHistoryQuery,
                searchQuery: state.searchQuery,
                currentMatchIndex: state.currentMatchIndex,
                totalMatches: state.totalMatches,
                clearConversationSearch: state.clearConversationSearch,
                ensureChatDefaults: state.ensureChatDefaults,
                setChatHistorySearchQuery: state.setChatHistorySearchQuery,
                setConversationSearchQuery: state.setConversationSearchQuery,
                setCurrentMatchIndex: state.setCurrentMatchIndex,
                setSelectedChatId: state.setSelectedChatId,
                setTotalMatches: state.setTotalMatches,
            };
        }),
    );

    const sessions = useChatSessions();
    useSyncExternalStore(sessions.subscribe, sessions.snapshot, sessions.snapshot);
    const { data: rawChatHistory = [], mutate: mutateChatHistory } = useGetChatsQuery(searchHistoryQuery);
    const chatHistory = useMemo(() => {
        const seen = new Set<string>();
        return rawChatHistory.filter((chat) => {
            if (seen.has(chat.id)) return false;
            seen.add(chat.id);
            return true;
        });
    }, [rawChatHistory]);
    const chatHistoryIds = useMemo(() => {
        return chatHistory.map((chat) => {
            return chat.id;
        });
    }, [chatHistory]);
    const chatHistoryIdsKey = useMemo(() => {
        return chatHistoryIds.join('\0');
    }, [chatHistoryIds]);
    const selectedChat = useMemo(() => {
        return (
            chatHistory.find((chat) => {
                return chat.id === selectedChatId;
            }) ??
            chatHistory.find((chat) => {
                return chat.selected;
            }) ??
            chatHistory[0] ??
            null
        );
    }, [chatHistory, selectedChatId]);
    const [createChat] = useCreateChatMutation();
    const [selectChat] = useSelectChatMutation();
    const [deleteChat] = useDeleteChatMutation();
    const [togglePinnedChat] = useTogglePinnedChatMutation();
    const syncChatQuery = useCallback(
        (chatId: string, updates: Partial<Chat>) => {
            void mutateChatHistory(
                (currentChats = []) => {
                    return currentChats.map((chat) => {
                        return chat.id === chatId ? { ...chat, ...updates } : chat;
                    });
                },
                { revalidate: false },
            );
        },
        [mutateChatHistory],
    );

    const conversation = useConversationState(selectedChat, syncChatQuery);

    const markSelectedChat = useCallback(
        (chatId: string) => {
            void mutateChatHistory(
                (currentChats = []) => {
                    return currentChats.map((chat) => {
                        return {
                            ...chat,
                            selected: chat.id === chatId,
                        };
                    });
                },
                { revalidate: false },
            );
        },
        [mutateChatHistory],
    );

    // biome-ignore lint/correctness/useExhaustiveDependencies: Track changes to chat identifiers for default initialization.
    useEffect(() => {
        ensureChatDefaults(chatHistoryIds);
    }, [chatHistoryIds, chatHistoryIdsKey, ensureChatDefaults]);

    useEffect(() => {
        if (selectedChat?.id !== selectedChatId) {
            setSelectedChatId(selectedChat?.id ?? null);
        }
    }, [selectedChat?.id, selectedChatId, setSelectedChatId]);

    const createNewChat = useCallback(async () => {
        if (searchHistoryQuery) {
            setChatHistorySearchQuery(null);
        }
        const result = await createChat({ title: 'New Chat' });
        if ('data' in result && result.data) {
            const newChat = result.data;
            setSelectedChatId(newChat.id);
            void mutateChatHistory(
                (currentChats = []) => {
                    return [
                        newChat,
                        ...currentChats
                            .filter((c) => {
                                return c.id !== newChat.id;
                            })
                            .map((c) => {
                                return { ...c, selected: false };
                            }),
                    ];
                },
                { revalidate: false },
            );
        }
    }, [createChat, mutateChatHistory, searchHistoryQuery, setChatHistorySearchQuery, setSelectedChatId]);

    const searchChatHistory = useCallback(
        (nextSearchQuery: string) => {
            setChatHistorySearchQuery(nextSearchQuery || null);
        },
        [setChatHistorySearchQuery],
    );

    const selectChatById = useCallback(
        async (chat: Chat) => {
            setSelectedChatId(chat.id);
            markSelectedChat(chat.id);
            await selectChat(chat.id);
        },
        [markSelectedChat, selectChat, setSelectedChatId],
    );

    const deleteChatById = useCallback(
        async (chat: Chat) => {
            if (sessions.isDeleting(chat.id)) return;
            const isDeletingSelected = selectedChat?.id === chat.id;
            const currentIndex = chatHistory.findIndex((c) => {
                return c.id === chat.id;
            });
            const remainingChats = chatHistory.filter((c) => {
                return c.id !== chat.id;
            });
            const nextChat =
                remainingChats.length > 0
                    ? remainingChats[Math.min(Math.max(0, currentIndex), remainingChats.length - 1)]
                    : null;

            if (isDeletingSelected) {
                setSelectedChatId(nextChat?.id ?? null);
            }
            void mutateChatHistory(
                remainingChats.map((c) => {
                    return {
                        ...c,
                        selected: isDeletingSelected
                            ? nextChat
                                ? c.id === nextChat.id
                                : false
                            : c.id === selectedChat?.id,
                    };
                }),
                { revalidate: false },
            );

            await sessions.beginDeletion(chat.id);
            const result = await deleteChat(chat.id);
            sessions.endDeletion(chat.id, 'data' in result);

            if ('data' in result && isDeletingSelected && nextChat) {
                await selectChat(nextChat.id);
            }
        },
        [chatHistory, deleteChat, mutateChatHistory, selectChat, selectedChat?.id, sessions, setSelectedChatId],
    );

    const togglePinnedState = useCallback(
        async (chat: Chat) => {
            syncChatQuery(chat.id, { pinned: !chat.pinned });
            await togglePinnedChat({ chatId: chat.id, pinned: !chat.pinned });
        },
        [syncChatQuery, togglePinnedChat],
    );

    const searchConversation = useCallback(
        (query: string) => {
            if (!query) {
                clearConversationSearch();
                return;
            }

            setConversationSearchQuery(query);
        },
        [clearConversationSearch, setConversationSearchQuery],
    );

    const updateMatchCount = useCallback(
        (count: number) => {
            setTotalMatches(count);
            if (count > 0) {
                if (currentMatchIndex === 0) {
                    setCurrentMatchIndex(1);
                    return;
                }
                if (currentMatchIndex > count) {
                    setCurrentMatchIndex(count);
                }
            } else {
                setCurrentMatchIndex(0);
            }
        },
        [currentMatchIndex, setCurrentMatchIndex, setTotalMatches],
    );

    const goToNextMatch = useCallback(() => {
        if (totalMatches > 0) {
            setCurrentMatchIndex(currentMatchIndex < totalMatches ? currentMatchIndex + 1 : 1);
        }
    }, [currentMatchIndex, setCurrentMatchIndex, totalMatches]);

    const goToPreviousMatch = useCallback(() => {
        if (totalMatches > 0) {
            setCurrentMatchIndex(currentMatchIndex > 1 ? currentMatchIndex - 1 : totalMatches);
        }
    }, [currentMatchIndex, setCurrentMatchIndex, totalMatches]);

    const clearConversationQuery = useCallback(() => {
        clearConversationSearch();
    }, [clearConversationSearch]);

    return {
        selectedChat: selectedChat,
        ...conversation,
        isChatRunning: (id: string) => {
            return sessions.isRunning(id);
        },
        chatHistory: chatHistory,
        searchQuery: searchQuery,
        currentMatchIndex: currentMatchIndex,
        totalMatches: totalMatches,
        createNewChat: createNewChat,
        searchChatHistory: searchChatHistory,
        selectChatById: selectChatById,
        deleteChatById: deleteChatById,
        togglePinnedState: togglePinnedState,
        searchConversation: searchConversation,
        updateMatchCount: updateMatchCount,
        goToNextMatch: goToNextMatch,
        goToPreviousMatch: goToPreviousMatch,
        clearConversationQuery: clearConversationQuery,
    };
}
