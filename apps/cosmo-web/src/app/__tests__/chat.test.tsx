import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Chat } from 'core/dto';
import { describe, expect, it, vi } from 'vitest';
import ChatPage from '../(main)/chat/page';

const { useChatPageStateMock } = vi.hoisted(() => {
    return {
        useChatPageStateMock: vi.fn(),
    };
});

vi.mock('@/features/chat/use-chat-page-state', () => {
    return {
        useChatPageState: useChatPageStateMock,
    };
});

vi.mock('@/components/chat-conversation-pane', () => {
    return {
        ChatConversationPane: () => {
            return <div data-testid="chat-conversation-pane" />;
        },
    };
});

function buildChat(overrides: Partial<Chat>): Chat {
    return {
        id: 'chat-1',
        organizationId: null,
        userId: null,
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
        title: 'Chat',
        pinned: false,
        pinnedAt: null,
        selectedProvider: 'openai',
        selectedModelId: 'gpt-4o',
        selectedPersonaId: null,
        selectedAgentId: null,
        selectedRuntime: 'model',
        selected: false,
        lastMessage: 'Hello',
        lastMessageAt: new Date('2026-12-01T10:00:00.000Z'),
        workspaceId: null,
        ...overrides,
    };
}

describe('MainChatPage', () => {
    it('shows running chats and deletes the chosen history item after confirmation', async () => {
        const runningChat = buildChat({
            id: 'chat-running',
            title: 'Active Agent Chat',
            pinned: false,
            selected: true,
        });
        const pinnedChat = buildChat({ id: 'chat-pinned', title: 'Idle Pinned Chat', pinned: true });

        useChatPageStateMock.mockReturnValue({
            selectedChat: runningChat,
            chatReady: true,
            isChatRunning: (id: string) => {
                return id === 'chat-running';
            },
            chatHistory: [runningChat, pinnedChat],
            messages: [],
            status: 'streaming',
            searchQuery: '',
            currentMatchIndex: 0,
            totalMatches: 0,
            selectedWebSearchOptionId: 'none',
            addToolApprovalResponse: vi.fn(),
            sendMessage: vi.fn(),
            stop: vi.fn(),
            createNewChat: vi.fn(),
            searchChatHistory: vi.fn(),
            selectChatById: vi.fn(),
            deleteChatById: vi.fn(),
            togglePinnedState: vi.fn(),
            searchConversation: vi.fn(),
            updateMatchCount: vi.fn(),
            goToNextMatch: vi.fn(),
            goToPreviousMatch: vi.fn(),
            clearConversationQuery: vi.fn(),
            changeSelectedModel: vi.fn(),
            changeSelectedAgent: vi.fn(),
            changeSelectedPersona: vi.fn(),
            changeWebSearchOption: vi.fn(),
            selectedWorkspaceId: null,
            isWorkspaceLocked: true,
            changeSelectedWorkspace: vi.fn(),
        });

        render(<ChatPage />);

        const runningRow = screen.getByRole('button', { name: /active agent chat/i });
        const spinner = within(runningRow).getByRole('status', { name: 'Running' });
        expect(spinner).toHaveAttribute('data-slot', 'spinner');
        expect(spinner).toHaveClass('animate-spin');
        expect(within(runningRow).queryByText('Running')).not.toBeInTheDocument();

        const pinnedRow = screen.getByRole('button', { name: /idle pinned chat/i });
        expect(within(pinnedRow).queryByRole('status', { name: 'Running' })).not.toBeInTheDocument();

        fireEvent.contextMenu(runningRow);
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Pin' }));
        expect(useChatPageStateMock.mock.results.at(-1)?.value.togglePinnedState).toHaveBeenCalledWith(runningChat);

        fireEvent.contextMenu(pinnedRow);
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Unpin' }));
        expect(useChatPageStateMock.mock.results.at(-1)?.value.togglePinnedState).toHaveBeenCalledWith(pinnedChat);

        fireEvent.contextMenu(pinnedRow);
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
        expect(useChatPageStateMock.mock.results.at(-1)?.value.deleteChatById).not.toHaveBeenCalled();
        fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
        expect(useChatPageStateMock.mock.results.at(-1)?.value.deleteChatById).toHaveBeenCalledWith(pinnedChat);
    });
});
