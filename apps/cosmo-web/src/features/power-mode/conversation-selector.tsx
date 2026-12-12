'use client';

import { HistoryPanel } from '@/components/history-panel';
import { Button } from '@/components/ui/button';
import { useCreateChatMutation, useGetChatsQuery } from '@/features/chat/chat-api';
import type { Chat } from 'core/dto';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';

const GROUPS = ['Pinned', 'Recent'];

// Offer all chats in the desktop history through the shared history panel.
export function ConversationSelector({
    openIds,
    onSelect,
    autoFocus,
}: {
    openIds: ReadonlySet<string>;
    onSelect: (chat: Chat) => void;
    autoFocus: boolean;
}) {
    const [query, setQuery] = useState('');
    const { data, error, isLoading, mutate } = useGetChatsQuery(null);
    const [create] = useCreateChatMutation();
    const creating = useRef(false);

    return (
        <HistoryPanel
            className="min-h-0 flex-1"
            title="Select a conversation"
            action={{
                icon: Plus,
                ariaLabel: 'New chat',
                label: 'New chat',
                onClick: async () => {
                    if (creating.current) return;
                    creating.current = true;
                    try {
                        const result = await create({ title: 'New Chat' });
                        if ('data' in result && result.data) {
                            const chat = result.data;
                            await mutate(
                                (items = []) => {
                                    return items.some((item) => {
                                        return item.id === chat.id;
                                    })
                                        ? items
                                        : [chat, ...items];
                                },
                                {
                                    revalidate: false,
                                },
                            );
                            onSelect(chat);
                        }
                    } finally {
                        creating.current = false;
                    }
                },
            }}
            getItemGroup={(chat) => {
                return chat.pinned ? 'Pinned' : 'Recent';
            }}
            groupOrder={GROUPS}
            getItemKey={(chat) => {
                return chat.id;
            }}
            items={(data ?? []).filter((chat) => {
                return chat.title.toLowerCase().includes(query.trim().toLowerCase());
            })}
            renderPreview={(chat) => {
                return {
                    title: <span className="block truncate">{chat.title}</span>,
                    disabled: openIds.has(chat.id),
                    summary: openIds.has(chat.id) ? 'Already open' : null,
                    onSelect: () => {
                        return onSelect(chat);
                    },
                };
            }}
            searchAriaLabel="Search conversations"
            searchPlaceholder="Search conversations…"
            onSearch={setQuery}
            autoFocusSearch={autoFocus}
            emptyState={
                error ? (
                    <p role="alert" className="p-3 text-sm">
                        Could not load chats.{' '}
                        <Button
                            size="sm"
                            onClick={() => {
                                return void mutate();
                            }}
                        >
                            Retry
                        </Button>
                    </p>
                ) : (
                    <p role="status" className="p-3 text-sm text-muted-foreground">
                        {isLoading ? 'Loading chats…' : 'No conversations found.'}
                    </p>
                )
            }
        />
    );
}
