import { StoreProvider } from '@/app/store-provider';
import { Messages } from '@/components/messages';
import { UiFeedbackHost } from '@/components/ui-feedback-host';
import { FilePreviewContext } from '@/features/chat/use-file-preview';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { UIMessage } from 'ai';
import { toast } from 'sonner';
import { describe, expect, it, vi } from 'vitest';

const initialPosition = vi.hoisted(() => {
    return vi.fn();
});
const scrollToEnd = vi.hoisted(() => {
    return vi.fn();
});
vi.mock('@/components/ui/message-scroller', async (importOriginal) => {
    const original = await importOriginal<typeof import('@/components/ui/message-scroller')>();
    return {
        ...original,
        MessageScrollerProvider: (props: React.ComponentProps<typeof original.MessageScrollerProvider>) => {
            initialPosition(props.defaultScrollPosition);
            return <original.MessageScrollerProvider {...props} />;
        },
        useMessageScroller: () => {
            return { scrollToEnd: scrollToEnd };
        },
    };
});

class ResizeObserverMock {
    // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
    observe() {}

    // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
    unobserve() {}

    // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
    disconnect() {}
}

describe('Messages', () => {
    it('shows each agent turn’s changed files and opens files that still exist', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const preview = vi.fn();
        const url = 'file:///tmp/project/README.md';
        const messages: UIMessage[] = [
            {
                id: 'assistant-1',
                role: 'assistant',
                parts: [{ type: 'text', text: 'Updated the docs.' }],
                metadata: {
                    changedFiles: [
                        { path: 'README.md', url: url, additions: 2, deletions: 1 },
                        { path: 'old.txt', deletions: 4 },
                    ],
                },
            },
        ];
        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <FilePreviewContext.Provider value={preview}>
                    <Messages chatId="chat-1" messages={messages} status="ready" />
                </FilePreviewContext.Provider>
            </StoreProvider>,
        );
        const summary = await screen.findByRole('region', { name: 'Files changed this turn' });
        expect(summary).toHaveTextContent('2 files changed');
        expect(summary).toHaveTextContent('+2');
        expect(summary).toHaveTextContent('old.txt');
        const file = screen.getByRole('button', { name: 'README.md' });
        fireEvent.click(file);
        expect(preview).toHaveBeenCalledWith(url, file, messages[0].id);
        expect(screen.queryByRole('button', { name: 'old.txt' })).not.toBeInTheDocument();
    });

    it('displays local file references as text while preserving web links and URL filtering', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const messages: UIMessage[] = [
            {
                id: 'assistant-1',
                role: 'assistant',
                parts: [
                    {
                        type: 'text',
                        text: [
                            '[**Report**](file:///tmp/my%20report.md)',
                            '<file:///tmp/notes.txt>',
                            '[](FILE:///C:/project/readme.md)',
                            '[Website](https://example.com)',
                            '[Script](javascript:example)',
                            '![Local image](file:///tmp/image.png)',
                        ].join('\n\n'),
                    },
                ],
            },
        ];
        const { container } = render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <Messages chatId="chat-1" messages={messages} status="ready" />
            </StoreProvider>,
        );

        expect(await screen.findByText('Report')).toBeInTheDocument();
        expect(screen.getByText('notes.txt')).toBeInTheDocument();
        expect(screen.getByText('readme.md')).toBeInTheDocument();
        expect(container).not.toHaveTextContent(/file:\/\//i);
        expect(screen.getByRole('button', { name: 'Website' })).toBeInTheDocument();
        expect(screen.getByText('Script [blocked]')).toBeInTheDocument();
        expect(screen.getByText(/Image blocked: Local image/)).toBeInTheDocument();
        expect(container.querySelector('[href^="file:" i], [src^="file:" i]')).toBeNull();
    });

    it('opens a desktop file link on activation and reports a failed open', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const showError = vi.spyOn(toast, 'error').mockReturnValue('test-error');
        const openLocalFile = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
        const url = 'file:///tmp/my%20report.md';
        const messages: UIMessage[] = [
            {
                id: 'assistant-1',
                role: 'assistant',
                parts: [{ type: 'text', text: `[Report](${url})\n\n<${url}>\n\n<span>Other text</span>` }],
            },
        ];
        render(
            <StoreProvider appDataSource={{ ...createMockAppDataSource(), openLocalFile: openLocalFile }}>
                <Messages chatId="chat-1" messages={messages} status="ready" />
                <UiFeedbackHost />
            </StoreProvider>,
        );

        const fileButton = await screen.findByRole('button', { name: 'Report' });
        const autolinkButton = screen.getByRole('button', { name: 'my report.md' });
        expect(screen.getByText('Other text').tagName).toBe('SPAN');
        expect(openLocalFile).not.toHaveBeenCalled();

        fireEvent.click(fileButton);
        expect(openLocalFile).toHaveBeenNthCalledWith(1, url);
        await waitFor(() => {
            expect(fileButton).toBeEnabled();
        });
        expect(showError).not.toHaveBeenCalled();

        fireEvent.click(autolinkButton);
        expect(openLocalFile).toHaveBeenNthCalledWith(2, url);
        await waitFor(() => {
            expect(showError).toHaveBeenCalledWith('Could not open the local file.');
        });
        showError.mockRestore();
    });

    it('links filenames in prose and passes the hidden URL and line range to the preview', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const preview = vi.fn();
        const url = 'file:///tmp/mcpc/README.md#L294-L296';
        const messages: UIMessage[] = [
            {
                id: 'assistant-1',
                role: 'assistant',
                parts: [
                    {
                        type: 'text',
                        text: `Updated README.md (${url}) to add a Contributors section.\n\nSee \`my report.md\` (file:///tmp/my%20report.md) and (file:///tmp/notes.md).`,
                    },
                ],
            },
        ];
        const { container } = render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <FilePreviewContext.Provider value={preview}>
                    <Messages chatId="chat-1" messages={messages} status="ready" />
                </FilePreviewContext.Provider>
            </StoreProvider>,
        );

        const filename = await screen.findByRole('button', { name: 'README.md' });
        expect(filename).toHaveClass('text-blue-700', 'dark:text-blue-300');
        expect(filename).not.toHaveAttribute('title');
        expect(filename.parentElement).toHaveTextContent('Updated README.md to add a Contributors section.');
        expect(container).not.toHaveTextContent('file://');
        expect(screen.getByRole('button', { name: 'my report.md' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'notes.md' })).toBeInTheDocument();
        fireEvent.click(filename);
        expect(preview).toHaveBeenCalledExactlyOnceWith(url, filename, messages[0].id);
    });

    it('shows agent names for messages and a fallback for missing agents', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const appDataSource = createMockAppDataSource({
            acpAgent: { getAll: vi.fn().mockResolvedValue([{ id: '123', name: 'Coding Agent' }]) },
        });
        const messages = [
            {
                id: 'one',
                role: 'assistant',
                metadata: { modelId: 'agent:123' },
                parts: [{ type: 'text', text: 'First response' }],
            },
            {
                id: 'two',
                role: 'assistant',
                metadata: { modelId: 'agent:missing', personaName: 'Researcher' },
                parts: [{ type: 'text', text: 'Second response' }],
            },
            {
                id: 'three',
                role: 'assistant',
                metadata: { modelId: 'provider:model-name' },
                parts: [{ type: 'text', text: 'Third response' }],
            },
        ] as UIMessage[];
        render(
            <StoreProvider appDataSource={appDataSource}>
                <Messages chatId="chat-1" messages={messages} status="ready" />
            </StoreProvider>,
        );
        expect(await screen.findByText('Coding Agent')).toBeInTheDocument();
        expect(screen.getByText('Researcher')).toBeInTheDocument();
        expect(screen.getByText('model-name')).toBeInTheDocument();
    });

    it('bounds the conversation and exposes a scrollable viewport', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);

        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <div className="h-96">
                    <Messages chatId="chat-1" messages={[] as UIMessage[]} status="ready" />
                </div>
            </StoreProvider>,
        );

        const conversation = screen.getByRole('log').closest('[data-slot="message-scroller"]');
        if (!conversation) throw new Error('Message scroller is missing');
        expect(conversation).toHaveClass('h-full', 'min-h-0');
        expect(conversation.querySelector('.overflow-y-auto')).not.toBeNull();
        expect(await screen.findByText('Start a conversation')).toBeInTheDocument();
    });

    it('only applies saved scroll positions when opening a conversation', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const source = createMockAppDataSource();
        const view = (text: string, visit = 1) => {
            const message: UIMessage = { id: 'reply', role: 'assistant', parts: [{ type: 'text', text: text }] };
            return (
                <StoreProvider appDataSource={source}>
                    <Messages key={visit} chatId="chat-1" messages={[message]} status="streaming" />
                </StoreProvider>
            );
        };
        const { rerender } = render(view('First'));
        const viewport = () => {
            const element = screen.getByRole('log').parentElement;
            if (!element) throw new Error('Missing viewport');
            element.scrollTo = vi.fn();
            Object.defineProperties(element, { clientHeight: { value: 200 }, scrollHeight: { value: 800 } });
            return element;
        };
        fireEvent.scroll(viewport(), { target: { scrollTop: 320 } });
        rerender(view('First chunk'));
        expect(initialPosition).toHaveBeenLastCalledWith(undefined);

        rerender(view('First chunk', 2));
        expect(initialPosition).toHaveBeenLastCalledWith('start');
        const reopened = viewport();
        await waitFor(() => {
            expect(reopened.scrollTop).toBe(320);
        });
        fireEvent.scroll(reopened, { target: { scrollTop: 600 } });
        rerender(view('First chunk continued', 2));
        expect(initialPosition).toHaveBeenLastCalledWith('start');
        rerender(view('First chunk continued', 3));
        expect(initialPosition).toHaveBeenLastCalledWith(undefined);
    });

    it('keeps new user messages in the bottom-following flow while responses stream', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const user: UIMessage = { id: 'user-1', role: 'user', parts: [{ type: 'text', text: 'Hello' }] };
        const view = (messages: UIMessage[], status: 'submitted' | 'streaming') => {
            return (
                <StoreProvider appDataSource={createMockAppDataSource()}>
                    <Messages chatId="chat-1" messages={messages} status={status} />
                </StoreProvider>
            );
        };
        scrollToEnd.mockClear();
        const { rerender } = render(view([], 'submitted'));
        expect(scrollToEnd).not.toHaveBeenCalled();
        rerender(view([user], 'submitted'));
        expect(scrollToEnd).toHaveBeenCalledWith({ behavior: 'auto' });
        const item = (await screen.findByText('Hello')).closest('[data-message-id]');
        expect(item).toHaveAttribute('data-scroll-anchor', 'false');
        rerender(
            view(
                [user, { id: 'assistant-1', role: 'assistant', parts: [{ type: 'text', text: 'Response' }] }],
                'streaming',
            ),
        );
        expect(await screen.findByText('Response')).toBeInTheDocument();
        expect(item).toHaveAttribute('data-scroll-anchor', 'false');
    });

    it('shows a tool approval request and sends the selected response', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const respond = vi.fn();
        const renderMessages = (state: 'approval-requested' | 'approval-responded') => {
            const nextMessages = [
                {
                    id: 'message-1',
                    role: 'assistant',
                    parts: [
                        {
                            type: 'dynamic-tool',
                            toolCallId: 'call-1',
                            toolName: 'readFile',
                            state: state,
                            input: { path: 'file.txt' },
                            approval:
                                state === 'approval-responded'
                                    ? { id: 'approval-1', approved: true }
                                    : { id: 'approval-1' },
                        },
                    ],
                },
            ] as UIMessage[];
            return (
                <StoreProvider appDataSource={createMockAppDataSource()}>
                    <Messages
                        chatId="chat-1"
                        messages={nextMessages}
                        status="ready"
                        addToolApprovalResponse={respond}
                    />
                </StoreProvider>
            );
        };
        const { rerender } = render(renderMessages('approval-requested'));
        expect(await screen.findByText('This tool requires your approval to run.')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Read 1 file/ })).toHaveAttribute('aria-expanded', 'true');
        fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
        expect(respond).toHaveBeenCalledWith({ id: 'approval-1', approved: false, reason: 'User denied tool call' });
        fireEvent.click(screen.getByRole('button', { name: 'Allow' }));
        expect(respond).toHaveBeenCalledWith({ id: 'approval-1', approved: true });

        rerender(renderMessages('approval-responded'));
        expect(screen.getByRole('button', { name: /Read 1 file/ })).toHaveAttribute('aria-expanded', 'false');
    });

    it('keeps running and finished tool calls closed by default and lets readers open them', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const message = (state: string) => {
            return [
                {
                    id: 'message-1',
                    role: 'assistant',
                    parts: [
                        {
                            type: 'dynamic-tool',
                            toolCallId: 'call-1',
                            toolName: 'readFile',
                            state: state,
                            input: { path: 'file.txt' },
                            output: 'contents',
                        },
                    ],
                },
            ] as UIMessage[];
        };
        const view = (state: string) => {
            return (
                <StoreProvider appDataSource={createMockAppDataSource()}>
                    <Messages chatId="chat-1" messages={message(state)} status="ready" />
                </StoreProvider>
            );
        };
        const { rerender } = render(view('input-available'));
        const summaryTrigger = await screen.findByRole('button', { name: /Read 1 file/ });
        expect(summaryTrigger).toHaveAttribute('aria-expanded', 'false');
        expect(summaryTrigger.querySelector('[data-slot="trace-line"]')).toHaveAttribute('data-status', 'running');

        rerender(view('output-available'));
        const collapsedSummary = screen.getByRole('button', { name: /Read 1 file/ });
        expect(collapsedSummary).toHaveAttribute('aria-expanded', 'false');

        fireEvent.click(collapsedSummary);
        expect(collapsedSummary).toHaveAttribute('aria-expanded', 'true');

        const completedTool = screen.getByRole('button', { name: /readFile.*Completed/ });
        expect(completedTool).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(completedTool);
        expect(completedTool).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByText('contents')).toBeInTheDocument();
    });

    it('renders grouped execution summary for commands, edited files, and read files', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const parts: UIMessage['parts'] = [];

        for (let i = 0; i < 5; i += 1) {
            parts.push({
                type: 'dynamic-tool',
                toolCallId: `cmd-${i}`,
                toolName: 'acp.acp_provider_agent_dynamic_tool',
                state: 'output-available',
                input: {
                    toolCallId: `cmd-${i}`,
                    toolName: `Run command ${i + 1}`,
                    args: { command: `echo ${i}` },
                },
                output: `out-${i}`,
            });
        }
        for (let i = 0; i < 3; i += 1) {
            parts.push({
                type: 'dynamic-tool',
                toolCallId: `edit-${i}`,
                toolName: 'edit_file',
                state: 'output-available',
                input: { path: `src/edited-${i}.ts` },
                output: 'ok',
            });
        }
        for (let i = 0; i < 8; i += 1) {
            parts.push({
                type: 'dynamic-tool',
                toolCallId: `read-${i}`,
                toolName: 'read_file',
                state: 'output-available',
                input: { path: `src/read-${i}.ts` },
                output: 'ok',
            });
        }
        parts.push({ type: 'text', text: 'All done.' });

        const messages: UIMessage[] = [
            {
                id: 'message-summary',
                role: 'assistant',
                parts: parts,
            },
        ];

        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <Messages chatId="chat-1" messages={messages} status="ready" />
            </StoreProvider>,
        );

        const summaryTrigger = await screen.findByRole('button', {
            name: 'Ran 5 commands, edited 3 files, read 8 files',
        });
        expect(summaryTrigger).toHaveAttribute('aria-expanded', 'false');
        expect(screen.getByText('All done.')).toBeInTheDocument();

        fireEvent.click(summaryTrigger);
        expect(summaryTrigger).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('button', { name: /Run command 1.*Completed/ })).toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: /edit_file.*Completed/ })).toHaveLength(3);
        expect(screen.getAllByRole('button', { name: /read_file.*Completed/ })).toHaveLength(8);
    });

    it('surfaces error state on grouped summary and splits groups around text parts', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const messages: UIMessage[] = [
            {
                id: 'message-split',
                role: 'assistant',
                parts: [
                    {
                        type: 'dynamic-tool',
                        toolCallId: 'cmd-err',
                        toolName: 'bash',
                        state: 'output-error',
                        input: { command: 'exit 1' },
                        errorText: 'Command failed with exit code 1',
                    },
                    { type: 'text', text: 'Retrying after inspection.' },
                    {
                        type: 'dynamic-tool',
                        toolCallId: 'tool-web',
                        toolName: 'webSearch',
                        state: 'output-available',
                        input: { query: 'fix error' },
                        output: 'docs',
                    },
                ],
            },
        ];

        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <Messages chatId="chat-1" messages={messages} status="ready" />
            </StoreProvider>,
        );

        const cmdSummary = await screen.findByRole('button', { name: 'Ran 1 command' });
        const traceLine = cmdSummary.querySelector('[data-slot="trace-line"]');
        expect(traceLine).toHaveAttribute('data-status', 'error');

        fireEvent.click(cmdSummary);
        const bashTrigger = screen.getByRole('button', { name: /bash.*Error/ });
        fireEvent.click(bashTrigger);
        expect(screen.getByText('Command failed with exit code 1')).toBeInTheDocument();

        expect(screen.getByRole('button', { name: 'Used 1 tool' })).toBeInTheDocument();
    });

    it('renders static tool-* parts inside grouped summary traces', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const messages = [
            {
                id: 'message-static-tool',
                role: 'assistant',
                parts: [
                    {
                        type: 'tool-editFile',
                        toolCallId: 'static-edit-1',
                        state: 'output-available',
                        input: { path: 'src/index.ts' },
                        output: 'updated',
                    },
                ],
            },
        ] as unknown as UIMessage[];

        render(
            <StoreProvider appDataSource={createMockAppDataSource()}>
                <Messages chatId="chat-1" messages={messages} status="ready" />
            </StoreProvider>,
        );

        const summary = await screen.findByRole('button', { name: 'Edited 1 file' });
        expect(summary).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(summary);
        const toolButton = screen.getByRole('button', { name: /editFile.*Completed/ });
        expect(toolButton).toBeInTheDocument();
        fireEvent.click(toolButton);
        expect(screen.getByText('updated')).toBeInTheDocument();
    });

    it('shows a loader while commands run with no displayed content and hides it once content arrives', async () => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        const renderView = (parts: UIMessage['parts'], status: 'streaming' | 'ready') => {
            const messages: UIMessage[] = [
                {
                    id: 'message-loading',
                    role: 'assistant',
                    parts: parts,
                },
            ];
            return (
                <StoreProvider appDataSource={createMockAppDataSource()}>
                    <Messages chatId="chat-1" messages={messages} status={status} />
                </StoreProvider>
            );
        };

        const { rerender } = render(
            renderView(
                [
                    {
                        type: 'dynamic-tool',
                        toolCallId: 'cmd-1',
                        toolName: 'bash',
                        state: 'input-available',
                        input: { command: 'pnpm test' },
                    },
                ],
                'streaming',
            ),
        );

        expect(await screen.findByRole('button', { name: 'Ran 1 command' })).toHaveAttribute('aria-expanded', 'false');
        expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();

        // Still shows loader after command finishes if still streaming without visible text yet.
        rerender(
            renderView(
                [
                    {
                        type: 'dynamic-tool',
                        toolCallId: 'cmd-1',
                        toolName: 'bash',
                        state: 'output-available',
                        input: { command: 'pnpm test' },
                        output: 'ok',
                    },
                ],
                'streaming',
            ),
        );
        expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();

        // Hides loader when waiting on user approval.
        rerender(
            renderView(
                [
                    {
                        type: 'dynamic-tool',
                        toolCallId: 'cmd-2',
                        toolName: 'bash',
                        state: 'approval-requested',
                        input: { command: 'rm -rf dist' },
                        approval: { id: 'app-1' },
                    },
                ],
                'streaming',
            ),
        );
        expect(screen.queryByRole('status', { name: 'Loading' })).not.toBeInTheDocument();

        // Hides loader once assistant text content is displayed.
        rerender(
            renderView(
                [
                    {
                        type: 'dynamic-tool',
                        toolCallId: 'cmd-1',
                        toolName: 'bash',
                        state: 'output-available',
                        input: { command: 'pnpm test' },
                        output: 'ok',
                    },
                    { type: 'text', text: 'Tests passed.' },
                ],
                'streaming',
            ),
        );
        expect(screen.queryByRole('status', { name: 'Loading' })).not.toBeInTheDocument();
        expect(screen.getByText('Tests passed.')).toBeInTheDocument();
    });
});
