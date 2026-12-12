'use client';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { HistoryPanel } from '@/components/history-panel';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import { useChatPageState } from '@/features/chat/use-chat-page-state';
import { useFilePreview } from '@/features/chat/use-file-preview';
import { formatHistoryTimestamp } from '@/lib/utils';
import { Pin, PinOff, Plus, Trash, Zap } from 'lucide-react';
import { ChatView } from '@/components/chat-view';
import Link from 'next/link';
import { JSX, useCallback, useState } from 'react';
import type { Chat } from 'core/dto';

const CHAT_GROUP_ORDER = ['Pinned', 'Today', 'Yesterday', 'Earlier'];

function MainChatPage(): JSX.Element {
    const [chatToDelete, setChatToDelete] = useState<Chat | null>(null);
    const state = useChatPageState();
    const {
        selectedChat,
        isChatRunning,
        chatHistory,
        createNewChat,
        searchChatHistory,
        selectChatById,
        deleteChatById,
        togglePinnedState,
    } = state;
    const filePreview = useFilePreview(selectedChat?.id);

    const getItemGroup = useCallback((chat: (typeof chatHistory)[number]) => {
        if (chat.pinned) return 'Pinned';
        const timestamp = chat.lastMessageAt || chat.createdAt;
        if (!timestamp) return 'Earlier';
        const date = new Date(timestamp);
        const now = new Date();
        if (date.toDateString() === now.toDateString()) {
            return 'Today';
        }
        const yesterday = new Date(now);
        yesterday.setDate(now.getDate() - 1);
        if (date.toDateString() === yesterday.toDateString()) {
            return 'Yesterday';
        }
        return 'Earlier';
    }, []);

    return (
        <div className="flex-1 min-h-0 flex rounded-b-lg border-t-0 overflow-hidden bg-background">
            <div className={filePreview.preview ? 'hidden xl:contents' : 'contents'}>
                <HistoryPanel
                    action={{
                        ariaLabel: 'New Chat',
                        icon: Plus,
                        label: 'New Chat',
                        onClick: createNewChat,
                    }}
                    getItemGroup={getItemGroup}
                    groupOrder={CHAT_GROUP_ORDER}
                    getItemKey={(chat) => {
                        return chat.id;
                    }}
                    items={chatHistory}
                    onSearch={searchChatHistory}
                    wrapPreview={(chat, preview) => {
                        return (
                            <ContextMenu>
                                <ContextMenuTrigger>{preview}</ContextMenuTrigger>
                                <ContextMenuContent>
                                    <ContextMenuItem
                                        onSelect={() => {
                                            return togglePinnedState(chat);
                                        }}
                                    >
                                        {chat.pinned ? <PinOff /> : <Pin />}
                                        {chat.pinned ? 'Unpin' : 'Pin'}
                                    </ContextMenuItem>
                                    <ContextMenuItem
                                        variant="destructive"
                                        onSelect={() => {
                                            return setChatToDelete(chat);
                                        }}
                                    >
                                        <Trash /> Delete
                                    </ContextMenuItem>
                                </ContextMenuContent>
                            </ContextMenu>
                        );
                    }}
                    renderPreview={(chat) => {
                        return {
                            className: 'items-center',
                            footerTrailing: isChatRunning(chat.id) ? (
                                <Spinner aria-label="Running" className="size-3 shrink-0 text-muted-foreground" />
                            ) : chat.pinned ? (
                                <Pin className="h-3 w-3 shrink-0 text-muted-foreground" fill="black" />
                            ) : null,
                            headerTrailing: formatHistoryTimestamp(chat.lastMessageAt),
                            onSelect: () => {
                                return selectChatById(chat);
                            },
                            selected: selectedChat?.id === chat.id,
                            summary: (
                                <p className="max-w-[140px] truncate pr-2 text-sm text-muted-foreground lg:max-w-[170px]">
                                    {chat.lastMessage}
                                </p>
                            ),
                            title: (
                                <h3 className="max-w-[160px] truncate font-medium lg:max-w-[180px]">{chat.title}</h3>
                            ),
                        };
                    }}
                    searchAriaLabel="Search chats"
                    searchPlaceholder="Search conversations..."
                    title="Chat"
                />
            </div>
            <ConfirmDialog
                open={chatToDelete !== null}
                onOpenChange={(open) => {
                    if (!open) setChatToDelete(null);
                }}
                title="Delete Chat"
                description="Are you sure you want to delete this chat? This action cannot be undone."
                confirmText="Delete"
                variant="destructive"
                onConfirm={() => {
                    if (chatToDelete) void deleteChatById(chatToDelete);
                    setChatToDelete(null);
                }}
            />
            <ChatView
                state={state}
                filePreview={filePreview}
                headerActions={
                    process.env.NEXT_PUBLIC_COSMO_BACKEND !== 'http' ? (
                        <Button asChild size="sm" variant="outline">
                            <Link
                                href={
                                    selectedChat
                                        ? `/power-mode/?chat=${encodeURIComponent(selectedChat.id)}`
                                        : '/power-mode/'
                                }
                            >
                                <Zap /> Power Mode
                            </Link>
                        </Button>
                    ) : null
                }
                emptyState={
                    process.env.NEXT_PUBLIC_COSMO_BACKEND !== 'http' && !selectedChat ? (
                        <div className="flex flex-1 flex-wrap items-center justify-center gap-3">
                            <Button onClick={createNewChat}>New Chat</Button>
                            <Button asChild variant="outline">
                                <Link href="/power-mode/">
                                    <Zap /> Power Mode
                                </Link>
                            </Button>
                        </div>
                    ) : undefined
                }
            />
        </div>
    );
}

export default function Page(): JSX.Element {
    return <MainChatPage />;
}
