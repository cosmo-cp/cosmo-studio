'use client';

import { ChatHeader } from '@/components/chat-header';
import { Messages } from '@/components/messages';
import { MultimodalInput } from '@/components/multimodal-input';
import { cn } from '@/lib/utils';
import type { ComponentProps, JSX, ReactNode } from 'react';

type ChatHeaderProps = ComponentProps<typeof ChatHeader>;
type MessagesProps = ComponentProps<typeof Messages>;
type MultimodalInputProps = ComponentProps<typeof MultimodalInput>;

interface ChatConversationPaneProps {
    headerActions?: ReactNode;
    titleAction?: ReactNode;
    enableFindShortcut?: boolean;
    localDrop?: boolean;
    chat: ChatHeaderProps['chat'];
    status: MessagesProps['status'];
    messages: MessagesProps['messages'];
    searchQuery: MessagesProps['searchQuery'];
    currentMatchIndex: NonNullable<MessagesProps['currentMatchIndex']>;
    totalMatches: ChatHeaderProps['totalMatches'];
    selectedWebSearchOptionId: MultimodalInputProps['selectedWebSearchOptionId'];
    addToolApprovalResponse: MessagesProps['addToolApprovalResponse'];
    sendMessage: MultimodalInputProps['sendMessage'];
    stop: MultimodalInputProps['stop'];
    onDeleteChat: ChatHeaderProps['onDeleteChat'];
    onPinChat: ChatHeaderProps['onPinChat'];
    onSearch: ChatHeaderProps['onSearch'];
    onNextMatch: ChatHeaderProps['onNextMatch'];
    onPrevMatch: ChatHeaderProps['onPrevMatch'];
    onClearSearch: ChatHeaderProps['onClearSearch'];
    onMatchesFound: MessagesProps['onMatchesFound'];
    onModelChange: MultimodalInputProps['onModelChange'];
    onAgentChange: MultimodalInputProps['onAgentChange'];
    onPersonaChange: MultimodalInputProps['onPersonaChange'];
    onWebSearchChange: MultimodalInputProps['onWebSearchChange'];
    selectedWorkspaceId?: MultimodalInputProps['selectedWorkspaceId'];
    isWorkspaceLocked?: MultimodalInputProps['isWorkspaceLocked'];
    onWorkspaceChange?: MultimodalInputProps['onWorkspaceChange'];
    hideAgentControls?: MultimodalInputProps['hideAgentControls'];
    hideWebSearchControls?: MultimodalInputProps['hideWebSearchControls'];
}

// Keep the selected-chat column reusable so pages only orchestrate chat state.
export function ChatConversationPane({
    headerActions,
    titleAction,
    enableFindShortcut,
    localDrop,
    chat,
    status,
    messages,
    searchQuery,
    currentMatchIndex,
    totalMatches,
    selectedWebSearchOptionId,
    addToolApprovalResponse,
    sendMessage,
    stop,
    onDeleteChat,
    onPinChat,
    onSearch,
    onNextMatch,
    onPrevMatch,
    onClearSearch,
    onMatchesFound,
    onModelChange,
    onAgentChange,
    onPersonaChange,
    onWebSearchChange,
    selectedWorkspaceId,
    isWorkspaceLocked,
    onWorkspaceChange,
    hideAgentControls,
    hideWebSearchControls,
}: ChatConversationPaneProps): JSX.Element {
    return (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div
                className={cn(
                    'flex items-center gap-2 border-b shrink-0',
                    titleAction ? 'min-h-11 px-2 py-1.5 bg-muted/50' : 'h-16 px-4 bg-background',
                )}
            >
                <div className="min-w-0 flex-1">
                    <ChatHeader
                        titleAction={titleAction}
                        panelActions={titleAction ? headerActions : undefined}
                        enableFindShortcut={enableFindShortcut}
                        chat={chat}
                        onDeleteChat={onDeleteChat}
                        onPinChat={onPinChat}
                        onSearch={onSearch}
                        currentMatch={currentMatchIndex}
                        totalMatches={totalMatches}
                        onNextMatch={onNextMatch}
                        onPrevMatch={onPrevMatch}
                        onClearSearch={onClearSearch}
                    />
                </div>
                {!titleAction && headerActions}
            </div>
            <div className="flex-1 min-h-0">
                <Messages
                    chatId={chat.id}
                    status={status}
                    messages={messages}
                    searchQuery={searchQuery}
                    currentMatchIndex={currentMatchIndex}
                    onMatchesFound={onMatchesFound}
                    addToolApprovalResponse={addToolApprovalResponse}
                />
            </div>
            <div className="p-4 bg-background shrink-0 max-w-3xl mx-auto w-full border-t">
                <MultimodalInput
                    localDrop={localDrop}
                    chat={chat}
                    status={status}
                    messages={messages}
                    sendMessage={sendMessage}
                    onModelChange={onModelChange}
                    onAgentChange={onAgentChange}
                    onPersonaChange={onPersonaChange}
                    onWebSearchChange={onWebSearchChange}
                    selectedWorkspaceId={selectedWorkspaceId}
                    isWorkspaceLocked={isWorkspaceLocked}
                    onWorkspaceChange={onWorkspaceChange}
                    hideAgentControls={hideAgentControls}
                    hideWebSearchControls={hideWebSearchControls}
                    selectedWebSearchOptionId={selectedWebSearchOptionId}
                    stop={stop}
                />
            </div>
        </div>
    );
}
