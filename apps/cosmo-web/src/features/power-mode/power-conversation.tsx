'use client';

import { ChatView } from '@/components/chat-view';
import { useDeleteChatMutation, useGetChatsQuery, useTogglePinnedChatMutation } from '@/features/chat/chat-api';
import { useChatSessions } from '@/features/chat/chat-session-provider';
import { useConversationState } from '@/features/chat/use-conversation-state';
import { useFilePreview } from '@/features/chat/use-file-preview';
import type { Chat } from 'core/dto';
import { type ReactNode, useCallback, useState } from 'react';

// Bind the shared chat surface to one conversation and one in-panel search.
export function PowerConversation({
    chat,
    focus,
    onDeleted,
    titleAction,
    headerActions,
}: {
    chat: Chat;
    focus: boolean;
    onDeleted: () => void;
    titleAction: ReactNode;
    headerActions: ReactNode;
}) {
    const { mutate } = useGetChatsQuery(null);
    const syncChat = useCallback(
        (id: string, changes: Partial<Chat>) => {
            void mutate(
                (chats = []) => {
                    return chats.map((item) => {
                        return item.id === id ? { ...item, ...changes } : item;
                    });
                },
                {
                    revalidate: false,
                },
            );
        },
        [mutate],
    );
    const conversation = useConversationState(chat, syncChat);
    const sessions = useChatSessions();
    const [remove] = useDeleteChatMutation();
    const [pin] = useTogglePinnedChatMutation();
    const filePreview = useFilePreview(chat.id);
    const [search, setSearch] = useState({ query: '', index: 0, count: 0 });

    return (
        <>
            {conversation.error && (
                <p className="border-b px-4 py-2 text-sm text-destructive" role="alert">
                    {conversation.error.message}
                </p>
            )}
            <ChatView
                filePreview={filePreview}
                enableFindShortcut={focus}
                localDrop
                titleAction={titleAction}
                headerActions={headerActions}
                state={{
                    ...conversation,
                    selectedChat: chat,
                    searchQuery: search.query,
                    currentMatchIndex: search.index,
                    totalMatches: search.count,
                    createNewChat: async () => {
                        return onDeleted();
                    },
                    searchConversation: (query) => {
                        return setSearch({ query: query, index: 0, count: 0 });
                    },
                    clearConversationQuery: () => {
                        return setSearch({ query: '', index: 0, count: 0 });
                    },
                    updateMatchCount: (count) => {
                        return setSearch((previous) => {
                            const index = count ? Math.max(1, Math.min(previous.index, count)) : 0;
                            return previous.count === count && previous.index === index
                                ? previous
                                : { ...previous, count: count, index: index };
                        });
                    },
                    goToNextMatch: () => {
                        return setSearch((previous) => {
                            return {
                                ...previous,
                                index: previous.count ? (previous.index % previous.count) + 1 : 0,
                            };
                        });
                    },
                    goToPreviousMatch: () => {
                        return setSearch((previous) => {
                            return {
                                ...previous,
                                index: previous.index > 1 ? previous.index - 1 : previous.count,
                            };
                        });
                    },
                    togglePinnedState: async (item) => {
                        syncChat(item.id, { pinned: !item.pinned });
                        await pin({ chatId: item.id, pinned: !item.pinned });
                    },
                    deleteChatById: async (item) => {
                        if (sessions.isDeleting(item.id)) return;
                        try {
                            await sessions.beginDeletion(item.id);
                            const result = await remove(item.id);
                            sessions.endDeletion(item.id, 'data' in result);
                            if ('data' in result) onDeleted();
                        } catch {
                            sessions.endDeletion(item.id, false);
                        }
                    },
                }}
            />
        </>
    );
}
