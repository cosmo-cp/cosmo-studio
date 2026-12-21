'use client';

import { ChatConversationPane } from '@/components/chat-conversation-pane';
import { FilePreviewPane } from '@/components/file-preview-pane';
import { PageEmptyState } from '@/components/page-empty-state';
import { Button } from '@/components/ui/button';
import { WorkspaceFileTree } from '@/components/workspace-file-tree';
import { WorkspaceGitChanges } from '@/components/workspace-git-changes';
import { FileDiffPreviewContext, FilePreviewContext, useFilePreview } from '@/features/chat/use-file-preview';
import type { useChatPageState } from '@/features/chat/use-chat-page-state';
import { MessageCirclePlus } from 'lucide-react';
import type { ReactNode } from 'react';

type ChatViewState = Pick<
    ReturnType<typeof useChatPageState>,
    | 'selectedChat'
    | 'chatReady'
    | 'messages'
    | 'status'
    | 'searchQuery'
    | 'currentMatchIndex'
    | 'totalMatches'
    | 'selectedWebSearchOptionId'
    | 'addToolApprovalResponse'
    | 'sendMessage'
    | 'stop'
    | 'createNewChat'
    | 'deleteChatById'
    | 'togglePinnedState'
    | 'searchConversation'
    | 'updateMatchCount'
    | 'goToNextMatch'
    | 'goToPreviousMatch'
    | 'clearConversationQuery'
    | 'changeSelectedModel'
    | 'changeSelectedAgent'
    | 'changeSelectedPersona'
    | 'changeWebSearchOption'
    | 'selectedWorkspaceId'
    | 'isWorkspaceLocked'
    | 'changeSelectedWorkspace'
>;

interface ChatViewProps {
    state: ChatViewState;
    filePreview: ReturnType<typeof useFilePreview>;
    headerActions?: ReactNode;
    titleAction?: ReactNode;
    emptyState?: ReactNode;
    enableFindShortcut?: boolean;
    localDrop?: boolean;
}

// Reuse the full conversation and local file preview in both chat surfaces.
export function ChatView({
    state,
    filePreview,
    headerActions,
    titleAction,
    emptyState,
    localDrop,
    enableFindShortcut,
}: ChatViewProps) {
    const {
        selectedChat,
        chatReady,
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
    } = state;
    return (
        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
                {selectedChat && chatReady ? (
                    <FilePreviewContext.Provider value={filePreview.open}>
                        <FileDiffPreviewContext.Provider value={filePreview.openDiff}>
                            <ChatConversationPane
                                key={selectedChat.id}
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
                                headerActions={headerActions}
                                titleAction={titleAction}
                                enableFindShortcut={enableFindShortcut}
                                localDrop={localDrop}
                                hideAgentControls={false}
                                hideWebSearchControls
                            />
                        </FileDiffPreviewContext.Provider>
                    </FilePreviewContext.Provider>
                ) : selectedChat ? (
                    <>
                        {titleAction && (
                            <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-2 py-1.5">
                                {titleAction}
                                {headerActions}
                            </div>
                        )}
                        <div className="p-4 text-sm text-muted-foreground" role="status">
                            Loading chat…
                        </div>
                    </>
                ) : (
                    (emptyState ?? (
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
                    ))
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
    );
}
