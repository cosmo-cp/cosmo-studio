'use client';

import { ChatConversationPane } from '@/components/chat-conversation-pane';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { FilePreviewPane } from '@/components/file-preview-pane';
import { HistoryPanel } from '@/components/history-panel';
import { PageEmptyState } from '@/components/page-empty-state';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { WorkspaceFileTree } from '@/components/workspace-file-tree';
import { WorkspaceGitChanges } from '@/components/workspace-git-changes';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
import { useChatPageState } from '@/features/chat/use-chat-page-state';
import { FileDiffPreviewContext, FilePreviewContext, useFilePreview } from '@/features/chat/use-file-preview';
import { formatHistoryTimestamp } from '@/lib/utils';
import { MessageCirclePlus, Pin, PinOff, Plus, Trash } from 'lucide-react';
import { JSX, useCallback, useState } from 'react';
import type { Chat } from 'core/dto';

const CHAT_GROUP_ORDER = ['Pinned', 'Today', 'Yesterday', 'Earlier'];

function MainChatPage(): JSX.Element {
    const [chatToDelete, setChatToDelete] = useState<Chat | null>(null);
    const {
        selectedChat,
        chatReady,
        isChatRunning,
        chatHistory,
        messages,
        status,
        searchQuery,
        currentMatchIndex,
        totalMatches,
        selectedWebSearchOptionId,
        addToolApprovalResponse,
        sendMessage,
        stop,
        createNewChat,
        searchChatHistory,
        selectChatById,
        deleteChatById,
        togglePinnedState,
        searchConversation,
        updateMatchCount,
        goToNextMatch,
        goToPreviousMatch,
        clearConversationQuery,
        changeSelectedModel,
        changeSelectedAgent,
        changeSelectedPersona,
        changeWebSearchOption,
        selectedWorkspaceId,
        isWorkspaceLocked,
        changeSelectedWorkspace,
    } = useChatPageState();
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
            <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
                    {selectedChat && chatReady ? (
                        <FilePreviewContext.Provider value={filePreview.open}>
                            <FileDiffPreviewContext.Provider value={filePreview.openDiff}>
                                <ChatConversationPane
                                    chat={selectedChat}
                                    status={status}
                                    messages={messages}
                                    searchQuery={searchQuery}
                                    currentMatchIndex={currentMatchIndex}
                                    totalMatches={totalMatches}
                                    selectedWebSearchOptionId={selectedWebSearchOptionId}
                                    addToolApprovalResponse={addToolApprovalResponse}
                                    sendMessage={sendMessage}
                                    stop={stop}
                                    onDeleteChat={deleteChatById}
                                    onPinChat={togglePinnedState}
                                    onSearch={searchConversation}
                                    onNextMatch={goToNextMatch}
                                    onPrevMatch={goToPreviousMatch}
                                    onClearSearch={clearConversationQuery}
                                    onMatchesFound={updateMatchCount}
                                    onModelChange={(providerName, modelId) => {
                                        return changeSelectedModel({ providerName: providerName, modelId: modelId });
                                    }}
                                    onAgentChange={(agentId, runtime) => {
                                        return changeSelectedAgent({ agentId: agentId, runtime: runtime });
                                    }}
                                    onPersonaChange={(personaId) => {
                                        return changeSelectedPersona({ personaId: personaId });
                                    }}
                                    onWebSearchChange={changeWebSearchOption}
                                    selectedWorkspaceId={selectedWorkspaceId}
                                    isWorkspaceLocked={isWorkspaceLocked}
                                    onWorkspaceChange={changeSelectedWorkspace}
                                    hideAgentControls={false}
                                    hideWebSearchControls
                                />
                            </FileDiffPreviewContext.Provider>
                        </FilePreviewContext.Provider>
                    ) : selectedChat ? (
                        <div className="p-4 text-sm text-muted-foreground" role="status">
                            Loading chat…
                        </div>
                    ) : (
                        <PageEmptyState
                            icon={MessageCirclePlus}
                            title="Start a new Chat"
                            description="Click on the button below to Start a new Chat"
                            action={
                                <Button variant="outline" size="sm" onClick={createNewChat}>
                                    New Chat
                                </Button>
                            }
                        />
                    )}
                </div>
                {filePreview.preview && (
                    <FilePreviewPane
                        preview={filePreview.preview}
                        onClose={filePreview.close}
                        workspaceTree={
                            selectedChat &&
                            filePreview.open && (
                                <WorkspaceFileTree
                                    key={`${selectedChat.id}:${filePreview.workspaceMessageId ?? selectedWorkspaceId ?? ''}`}
                                    chatId={selectedChat.id}
                                    workspaceId={selectedWorkspaceId ?? null}
                                    messageId={filePreview.workspaceMessageId}
                                    selectedPath={filePreview.preview.workspacePath}
                                    selectedUrl={filePreview.preview.fileUrl}
                                    onSelect={(url) => {
                                        return filePreview.open?.(url, undefined, filePreview.workspaceMessageId);
                                    }}
                                />
                            )
                        }
                        changedFiles={
                            selectedChat &&
                            filePreview.openWorkspaceDiff && (
                                <WorkspaceGitChanges
                                    chatId={selectedChat.id}
                                    workspaceId={selectedWorkspaceId ?? null}
                                    messageId={filePreview.workspaceMessageId}
                                    selectedPath={filePreview.preview.workspaceDiffPath}
                                    onSelect={filePreview.openWorkspaceDiff}
                                />
                            )
                        }
                    />
                )}
            </div>
        </div>
    );
}

export default function Page(): JSX.Element {
    return <MainChatPage />;
}
