import { StoreProvider } from '@/app/store-provider';
import { AgentFileChanges } from '@/components/agent-file-changes';
import { FilePreviewContext } from '@/features/chat/use-file-preview';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { DesktopApi, FilePreviewResult } from 'contracts/desktop-api';
import type { Chat } from 'core/dto';
import { useContext } from 'react';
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
            const open = useContext(FilePreviewContext);
            return (
                <div data-testid="chat-conversation-pane">
                    <AgentFileChanges
                        messageId="turn-1"
                        files={[{ path: 'deleted.txt', hasDiff: true, deletions: 1 }]}
                    />
                    {open && (
                        <>
                            <button
                                type="button"
                                onClick={(event) => {
                                    return open(
                                        'file:///tmp/project/docs/archive/report.md#L2',
                                        event.currentTarget,
                                        'turn-1',
                                    );
                                }}
                            >
                                Report link
                            </button>
                            <button
                                type="button"
                                onClick={(event) => {
                                    return open('file:///tmp/changes.patch', event.currentTarget);
                                }}
                            >
                                Patch link
                            </button>
                        </>
                    )}
                </div>
            );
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
    it('keeps the full-screen workspace tree and live Git changes visible while switching previews', async () => {
        const patch =
            'diff --git a/updated.md b/updated.md\n--- a/updated.md\n+++ b/updated.md\n@@ -1 +1 @@\n-before\n+after\n';
        const getWorkspaceGitDiff = vi.fn().mockResolvedValue(patch);
        const listWorkspaceGitChanges = vi.fn<DesktopApi['listWorkspaceGitChanges']>(async (_chat, messageId) => {
            return messageId === 'turn-1'
                ? {
                      status: 'listed',
                      files: [
                          { path: 'updated.md', code: ' M', additions: 1, workspacePath: ['docs', 'updated.md'] },
                          { path: 'staged.txt', code: 'A ' },
                          { path: 'untracked.txt', code: '??' },
                      ],
                  }
                : { status: 'listed', files: [{ path: 'current-workspace-only.md', code: '??' }] };
        });
        const listWorkspaceFiles = vi.fn<DesktopApi['listWorkspaceFiles']>(async (_chat, directory, messageId) => {
            if (messageId !== 'turn-1') return { status: 'unavailable' };
            return {
                status: 'listed',
                name: 'project',
                entries:
                    directory.length === 2
                        ? [{ kind: 'file', name: 'report.md', url: 'file:///tmp/project/docs/archive/report.md' }]
                        : directory.length
                          ? [
                                { kind: 'directory', name: 'archive' },
                                { kind: 'file', name: 'nested.md', url: 'file:///tmp/project/docs/nested.md' },
                                { kind: 'file', name: 'updated.md', url: 'file:///tmp/project/docs/updated.md' },
                            ]
                          : [{ kind: 'directory', name: 'docs' }],
            };
        });
        const filePreview = vi.fn<DesktopApi['filePreview']>(async (request) => {
            if (request.action === 'open')
                return {
                    status: 'opened',
                    name: request.url.includes('nested.md') ? 'nested.md' : 'report.md',
                    workspacePath: request.url.includes('nested.md')
                        ? ['docs', 'nested.md']
                        : ['docs', 'archive', 'report.md'],
                    size: 30,
                };
            if (request.action === 'read')
                return { status: 'chunk', text: 'Workspace file contents', bytesRead: 30, done: true };
            return { status: 'closed' };
        });
        useChatPageStateMock.mockReturnValue({
            selectedChat: buildChat({}),
            chatReady: true,
            chatHistory: [],
            selectedWorkspaceId: 'workspace-1',
            messages: [
                {
                    id: 'turn-1',
                    role: 'assistant',
                    metadata: { changedFiles: [{ path: 'already-committed.md', hasDiff: true, additions: 1 }] },
                },
            ],
        });
        render(
            <StoreProvider
                appDataSource={{
                    ...createMockAppDataSource(),
                    listWorkspaceGitChanges: listWorkspaceGitChanges,
                    getWorkspaceGitDiff: getWorkspaceGitDiff,
                    filePreview: filePreview,
                    listWorkspaceFiles: listWorkspaceFiles,
                }}
            >
                <ChatPage />
            </StoreProvider>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'Report link' }));
        expect(filePreview).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'open', chatId: 'chat-1', messageId: 'turn-1' }),
        );
        expect(listWorkspaceFiles).not.toHaveBeenCalled();
        expect(listWorkspaceGitChanges).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Full screen' }));
        const explorer = within(screen.getByRole('navigation', { name: 'Workspace files' }));
        const changed = within(screen.getByRole('complementary', { name: 'Git changes' }));
        expect(await changed.findByRole('button', { name: 'staged.txt' })).toBeInTheDocument();
        expect(changed.getByRole('button', { name: 'untracked.txt' })).toBeInTheDocument();
        expect(changed.queryByRole('button', { name: 'already-committed.md' })).not.toBeInTheDocument();
        const folder = await explorer.findByRole('button', { name: 'docs' });
        expect(await explorer.findByRole('button', { name: 'report.md' })).toHaveAttribute('aria-current', 'true');
        expect(explorer.getByRole('button', { name: 'archive' })).toHaveAttribute('aria-expanded', 'true');
        expect(folder).toHaveAttribute('aria-expanded', 'true');
        expect(listWorkspaceFiles).toHaveBeenCalledWith('chat-1', [], 'turn-1');
        expect(listWorkspaceFiles).toHaveBeenCalledWith('chat-1', ['docs', 'archive'], 'turn-1');
        expect(listWorkspaceGitChanges).toHaveBeenCalledWith('chat-1', 'turn-1');
        expect(changed.queryByRole('button', { name: 'current-workspace-only.md' })).not.toBeInTheDocument();
        fireEvent.click(await explorer.findByRole('button', { name: 'nested.md' }));
        expect(await screen.findByRole('heading', { name: 'nested.md' })).toBeInTheDocument();
        expect(await screen.findByText('Workspace file contents')).toBeVisible();
        expect(filePreview).toHaveBeenCalledWith(
            expect.objectContaining({ action: 'open', url: 'file:///tmp/project/docs/nested.md', messageId: 'turn-1' }),
        );
        expect(folder).toHaveAttribute('aria-expanded', 'true');

        fireEvent.click(changed.getByRole('button', { name: 'updated.md' }));
        expect(await screen.findByText('+after')).toBeVisible();
        expect(getWorkspaceGitDiff).toHaveBeenCalledExactlyOnceWith('chat-1', 'updated.md', 'turn-1');
        expect(explorer.getByRole('button', { name: 'updated.md' })).toHaveAttribute('aria-current', 'true');
        expect(screen.getByRole('dialog', { name: 'Local file preview' })).toBeVisible();
        expect(folder).toHaveAttribute('aria-expanded', 'true');
        fireEvent.click(screen.getByRole('button', { name: 'Exit full screen' }));
        expect(screen.queryByRole('navigation', { name: 'Workspace files' })).not.toBeInTheDocument();
        expect(screen.queryByRole('complementary', { name: 'Git changes' })).not.toBeInTheDocument();
        expect(screen.getByText('+after')).toBeVisible();
    });

    it('opens a deleted file’s saved turn diff without reading the workspace file', async () => {
        const patch =
            'diff --git a/deleted.txt b/deleted.txt\n--- a/deleted.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-removed content\n';
        const getFileDiff = vi.fn().mockResolvedValue(patch);
        const filePreview = vi.fn();
        useChatPageStateMock.mockReturnValue({
            selectedChat: buildChat({}),
            chatReady: true,
            chatHistory: [],
            messages: [],
        });
        render(
            <StoreProvider
                appDataSource={{
                    ...createMockAppDataSource({ message: { getFileDiff: getFileDiff } }),
                    filePreview: filePreview,
                }}
            >
                <ChatPage />
            </StoreProvider>,
        );

        fireEvent.click(screen.getByRole('button', { name: 'deleted.txt' }));
        const removed = (await screen.findByText('-removed content')).parentElement;
        expect(removed).toHaveAttribute('data-change', 'deletion');
        expect(getFileDiff).toHaveBeenCalledExactlyOnceWith('chat-1', 'turn-1', 'deleted.txt');
        expect(filePreview).not.toHaveBeenCalled();
    });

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

        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <ChatPage />
            </StoreProvider>,
        );

        const runningRow = screen.getByRole('button', { name: /active agent chat/i });
        expect(within(runningRow).queryByText('Hello')).not.toBeInTheDocument();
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

    it('assembles image chunks, zooms and releases the preview URL after a decode failure and close', async () => {
        const revoke = vi.fn();
        const create = vi.fn(() => {
            return 'blob:sample';
        });
        vi.stubGlobal(
            'URL',
            class extends URL {
                static override createObjectURL = create;
                static override revokeObjectURL = revoke;
            },
        );
        try {
            let count = 0;
            const filePreview = vi.fn<DesktopApi['filePreview']>(async (request) => {
                if (request.action === 'open') return { status: 'opened', name: 'plot.png', size: 2 };
                if (request.action === 'close') return { status: 'closed' };
                count += 1;
                return {
                    status: 'image',
                    mime: 'image/png',
                    data: new ArrayBuffer(1),
                    bytesRead: count,
                    done: count === 2,
                };
            });
            useChatPageStateMock.mockReturnValue({
                selectedChat: buildChat({}),
                chatReady: true,
                chatHistory: [],
                messages: [],
            });
            render(
                <StoreProvider appDataSource={{ ...createMockAppDataSource(), filePreview: filePreview }}>
                    <ChatPage />
                </StoreProvider>,
            );
            fireEvent.click(screen.getByRole('button', { name: 'Report link' }));
            const image = await screen.findByRole('img', { name: 'plot.png' });
            expect(create).toHaveBeenCalledWith(expect.objectContaining({ size: 2, type: 'image/png' }));
            fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
            expect(image).toHaveStyle({ width: '110%' });
            fireEvent.error(image);
            expect(screen.getByRole('alert')).toHaveTextContent('This image could not be displayed.');
            fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
            expect(revoke).toHaveBeenCalledWith('blob:sample');
        } finally {
            vi.unstubAllGlobals();
        }
    });

    it('opens the preview beside chat with a loading state, zoom, full screen, and focus restoration', async () => {
        const firstResult = Promise.withResolvers<FilePreviewResult>();
        const filePreview = vi.fn<DesktopApi['filePreview']>(async (request) => {
            if (request.action === 'open') return firstResult.promise;
            if (request.action === 'read')
                return { status: 'chunk', text: 'First line\n<script>text only</script>', bytesRead: 37, done: true };
            return { status: 'closed' };
        });
        useChatPageStateMock.mockReturnValue({
            selectedChat: buildChat({}),
            chatReady: true,
            chatHistory: [],
            messages: [],
        });
        render(
            <StoreProvider appDataSource={{ ...createMockAppDataSource(), filePreview: filePreview }}>
                <ChatPage />
            </StoreProvider>,
        );

        const link = screen.getByRole('button', { name: 'Report link' });
        fireEvent.click(link);
        const pane = screen.getByRole('complementary', { name: 'Local file preview' });
        expect(within(pane).getByRole('status')).toHaveTextContent('Loading file');
        expect(screen.getByTestId('chat-conversation-pane')).toBeVisible();
        expect(pane).toHaveClass('basis-1/2');
        await act(async () => {
            firstResult.resolve({ status: 'opened', name: 'report.md', size: 37 });
        });
        const highlighted = within(pane).getByText('<script>text only</script>').parentElement;
        expect(highlighted).toHaveClass('bg-accent');
        expect(highlighted).toContainElement(within(pane).getByText('2', { exact: true }));
        expect(within(pane).queryByRole('status')).not.toBeInTheDocument();
        fireEvent.click(within(pane).getByRole('button', { name: 'Zoom in' }));
        expect(within(pane).getByRole('button', { name: 'Reset zoom' })).toHaveTextContent('110%');
        fireEvent.click(within(pane).getByRole('button', { name: 'Zoom out' }));
        expect(within(pane).getByRole('button', { name: 'Reset zoom' })).toHaveTextContent('100%');
        fireEvent.click(within(pane).getByRole('button', { name: 'Full screen' }));
        expect(pane).toHaveClass('fixed');
        fireEvent.keyDown(within(pane).getByRole('button', { name: 'Exit full screen' }), { key: 'Escape' });
        expect(pane).toHaveClass('basis-1/2');
        fireEvent.click(within(pane).getByRole('button', { name: 'Close preview' }));
        expect(pane).not.toBeInTheDocument();
        expect(link).toHaveFocus();
        expect(filePreview).toHaveBeenLastCalledWith({ action: 'close', id: expect.any(String) });
    });

    it('displays diff line numbers, jumps to changed files, and toggles the original patch text', async () => {
        const patch = [
            'diff --git a/first.txt b/first.txt',
            '--- a/first.txt',
            '+++ b/first.txt',
            '@@ -8,36 +12,36 @@',
            '-old value',
            '+new value',
            ...Array<string>(35).fill(' context'),
            'diff --git a/second.txt b/second.txt',
            '--- a/second.txt',
            '+++ b/second.txt',
            '@@ -1 +1 @@',
            '-second before',
            '+second after',
        ].join('\n');
        const filePreview: DesktopApi['filePreview'] = async (request) => {
            if (request.action === 'open') return { status: 'opened', name: 'changes.patch', size: patch.length };
            if (request.action === 'read') return { status: 'chunk', text: patch, bytesRead: patch.length, done: true };
            return { status: 'closed' };
        };
        useChatPageStateMock.mockReturnValue({
            selectedChat: buildChat({}),
            chatReady: true,
            chatHistory: [],
            messages: [],
        });
        render(
            <StoreProvider appDataSource={{ ...createMockAppDataSource(), filePreview: filePreview }}>
                <ChatPage />
            </StoreProvider>,
        );
        fireEvent.click(screen.getByRole('button', { name: 'Patch link' }));

        const pane = within(screen.getByRole('complementary', { name: 'Local file preview' }));
        const added = (await pane.findByText('+new value')).parentElement;
        const removed = pane.getByText('-old value').parentElement;
        if (!added || !removed) throw new Error('Expected change rows');
        expect(added).toHaveClass('bg-diff-addition/15');
        expect(within(added).getByTitle('New line')).toHaveTextContent('12');
        expect(within(added).getByTitle('Old line')).toBeEmptyDOMElement();
        expect(removed).toHaveClass('bg-destructive/15');
        expect(within(removed).getByTitle('Old line')).toHaveTextContent('8');
        expect(within(removed).getByTitle('New line')).toBeEmptyDOMElement();

        const picker = pane.getByRole('combobox', { name: 'Jump to changed file' });
        expect(pane.getByRole('option', { name: 'first.txt' })).toBeInTheDocument();
        expect(pane.queryByText('+second after')).not.toBeInTheDocument();
        const secondFile = pane.getByRole<HTMLOptionElement>('option', { name: 'second.txt' });
        fireEvent.change(picker, { target: { value: secondFile.value } });
        expect(pane.getByText('+second after')).toBeInTheDocument();

        const raw = pane.getByRole('button', { name: 'Raw' });
        fireEvent.click(raw);
        const source = pane.getByText('+new value').parentElement;
        expect(raw).toHaveAttribute('aria-pressed', 'true');
        expect(source).toHaveTextContent('6+new value');
        expect(source).not.toHaveClass('bg-diff-addition/15');
        expect(pane.queryByRole('combobox')).not.toBeInTheDocument();
        fireEvent.click(raw);
        expect(pane.getByText('+second after')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Report link' }));
        expect(await screen.findByRole('button', { name: 'Raw', pressed: true })).toBeInTheDocument();
        expect(screen.getByText('--- a/first.txt').parentElement).toHaveClass('bg-accent');
    });
});
