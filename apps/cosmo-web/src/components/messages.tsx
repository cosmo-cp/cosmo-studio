import { AgentFileChanges } from '@/components/agent-file-changes';
import { ChatMarkdown } from '@/components/chat-markdown';
import { useOptionalChatSessions } from '@/features/chat/chat-session-provider';
import { FilePreviewMessageContext } from '@/features/chat/use-file-preview';
import { PreviewAttachment } from '@/components/preview-attachment';
import ProviderIcon from '@/components/provider-icon';
import { Bubble, BubbleContent } from '@/components/ui/bubble';
import { Button } from '@/components/ui/button';
import { CodeBlock, CodeBlockActions, CodeBlockContent, CodeBlockCopyButton } from '@/components/ui/code-block';
import { Item, ItemActions, ItemContent, ItemTitle } from '@/components/ui/item';
import { Message, MessageContent, MessageFooter } from '@/components/ui/message';
import {
    MessageScroller,
    MessageScrollerButton,
    MessageScrollerContent,
    MessageScrollerItem,
    MessageScrollerProvider,
    MessageScrollerViewport,
    useMessageScroller,
} from '@/components/ui/message-scroller';
import { Spinner as Loader } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
    Trace,
    TraceCollapsible,
    TraceCollapsibleContent,
    TraceCollapsibleTrigger,
    TraceIcon,
    TraceLine,
    TraceTitle,
} from '@/components/ui/trace';
import { useGetAcpAgentsQuery } from '@/features/acp-agents/acp-agents-api';
import { useGetProvidersQuery } from '@/features/providers/providers-api';
import {
    groupMessageParts,
    isToolPart,
    type NormalizedToolPart,
    type ToolExecutionCategory,
    type ToolGroupSummary,
} from '@/lib/tool-execution-summary';
import { cn } from '@/lib/utils';
import type { UseChatHelpers } from '@ai-sdk/react';
import { DynamicToolUIPart, UIMessage } from 'ai';
import type { ProviderWithModels } from 'core/dto';
import type { AgentFileChange } from 'core/types/AgentFileChange';
import equal from 'fast-deep-equal';
import {
    BrainIcon,
    CopyIcon,
    FilePenIcon,
    FileTextIcon,
    GlobeIcon,
    MessageSquare,
    TerminalIcon,
    WrenchIcon,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';

// Return to the newest message when the user starts a new turn, even after scrolling up.
function ScrollToSentMessage({ chatId, messages }: { chatId: string; messages: UIMessage[] }) {
    const { scrollToEnd } = useMessageScroller();
    const previous = useRef({ chatId: chatId, lastId: messages.at(-1)?.id });

    useEffect(() => {
        const last = messages.at(-1);
        if (previous.current.chatId === chatId && last?.role === 'user' && last.id !== previous.current.lastId) {
            scrollToEnd({ behavior: 'auto' });
        }
        previous.current = { chatId: chatId, lastId: last?.id };
    }, [chatId, messages, scrollToEnd]);
    return null;
}

// Keep streaming reasoning visible until it has finished, then allow the reader to reopen it.
function ReasoningTrace({ text, isStreaming }: { text: string; isStreaming: boolean }) {
    const [open, setOpen] = useState(isStreaming);
    const [duration, setDuration] = useState<number>();
    const started = useRef<number | null>(null);
    const hasStreamed = useRef(isStreaming);
    useEffect(() => {
        if (isStreaming) {
            hasStreamed.current = true;
            started.current ??= Date.now();
            const timer = setTimeout(() => {
                return setOpen(true);
            }, 0);
            return () => {
                return clearTimeout(timer);
            };
        }
        if (started.current !== null) {
            const elapsed = Math.ceil((Date.now() - started.current) / 1000);
            setTimeout(() => {
                return setDuration(elapsed);
            }, 0);
            started.current = null;
        }
        if (hasStreamed.current) {
            const timer = setTimeout(() => {
                return setOpen(false);
            }, 1000);
            return () => {
                return clearTimeout(timer);
            };
        }
    }, [isStreaming]);
    return (
        <Trace className="not-prose mb-4 w-full">
            <TraceCollapsible open={open} onOpenChange={setOpen}>
                <TraceCollapsibleTrigger>
                    <TraceLine status={isStreaming ? 'running' : undefined}>
                        <TraceIcon>
                            <BrainIcon />
                        </TraceIcon>
                        <TraceTitle>
                            {isStreaming
                                ? 'Thinking...'
                                : duration === undefined
                                  ? 'Thought for a few seconds'
                                  : `Thought for ${duration} seconds`}
                        </TraceTitle>
                    </TraceLine>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent className="mt-4 text-sm text-muted-foreground">
                    <ChatMarkdown>{text}</ChatMarkdown>
                </TraceCollapsibleContent>
            </TraceCollapsible>
        </Trace>
    );
}

// Present structured tool input and output with a copy action.
function ToolData({ label, value, error = false }: { label: string; value: unknown; error?: boolean }) {
    if (value === undefined || value === null || value === '') return null;
    const content = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    return (
        <div className="space-y-2 overflow-hidden break-words">
            <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</h4>
            <CodeBlock variant={error ? 'destructive' : 'default'}>
                <CodeBlockActions className="opacity-100">
                    <CodeBlockCopyButton value={content} />
                </CodeBlockActions>
                <CodeBlockContent lineNumbers wrap className="py-3 font-mono text-xs">
                    {content}
                </CodeBlockContent>
            </CodeBlock>
        </div>
    );
}

const MODEL_NAME_COLORS = [
    'text-emerald-600 dark:text-emerald-400',
    'text-sky-600 dark:text-sky-400',
    'text-amber-600 dark:text-amber-400',
    'text-violet-600 dark:text-violet-400',
    'text-rose-600 dark:text-rose-400',
    'text-teal-600 dark:text-teal-400',
    'text-lime-600 dark:text-lime-400',
    'text-orange-600 dark:text-orange-400',
    'text-cyan-600 dark:text-cyan-400',
    'text-fuchsia-600 dark:text-fuchsia-400',
] as const;

type MessageMetadata = {
    modelId?: string;
    personaName?: string;
    changedFiles?: AgentFileChange[];
};

// Normalize a model identifier into provider/model parts for display.
const splitModelIdentifier = (modelIdentifier: string) => {
    const [providerName, ...modelParts] = modelIdentifier.split(':');
    if (modelParts.length === 0) {
        return { providerName: undefined, modelId: modelIdentifier };
    }
    return { providerName: providerName, modelId: modelParts.join(':') };
};

// Extract the model identifier from message metadata so UI can render per-model badges.
const getMessageModelIdentifier = (message: UIMessage) => {
    const metadata = message.metadata as MessageMetadata | undefined;
    return metadata?.modelId;
};

// --- Pure helper: highlight search matches in text (module-scope, no re-creation) ---
function highlightText(
    text: string,
    query: string,
    messageId: string,
    partIndex: number,
    matchStartIndexMap: Record<string, number>,
): string {
    if (!query) return text;
    const partKey = `${messageId}-${partIndex}`;
    const startIndex = matchStartIndexMap[partKey];
    if (startIndex === undefined) return text;

    try {
        const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(`(${escapedQuery})`, 'gi');

        let matchCount = 0;
        return text.replace(regex, (match) => {
            const globalIndex = startIndex + matchCount;
            matchCount++;
            const style = 'background-color: #fef08a; color: black;';
            return `<mark id="match-${globalIndex}" style="${style}">${match}</mark>`;
        });
    } catch (e) {
        console.error('Error highlighting text', e);
        return text;
    }
}

// --- Precompute per-message derived data in a single pass ---
type ReasoningPart = Extract<UIMessage['parts'][number], { type: 'reasoning' }>;
type SourceUrlPart = Extract<UIMessage['parts'][number], { type: 'source-url' }>;

interface MessageDerivedData {
    reasoningParts: ReasoningPart[];
    sourcesParts: SourceUrlPart[];
    hasTextContent: boolean;
    hasVisibleContent: boolean;
    hasAnyContent: boolean;
}

function computeMessageData(parts: UIMessage['parts']): MessageDerivedData {
    const reasoningParts: ReasoningPart[] = [];
    const sourcesParts: SourceUrlPart[] = [];
    let hasTextContent = false;
    let hasVisibleContent = false;
    let hasAnyContent = false;

    for (const part of parts) {
        switch (part.type) {
            case 'reasoning':
                reasoningParts.push(part);
                hasAnyContent = true;
                break;
            case 'source-url':
                sourcesParts.push(part);
                hasAnyContent = true;
                break;
            case 'file':
                hasVisibleContent = true;
                hasAnyContent = true;
                break;
            case 'text':
                if (part.text.length > 0) {
                    hasTextContent = true;
                    hasVisibleContent = true;
                    hasAnyContent = true;
                }
                break;
            default:
                if (isToolPart(part)) {
                    hasAnyContent = true;
                }
                break;
        }
    }

    return {
        reasoningParts: reasoningParts,
        sourcesParts: sourcesParts,
        hasTextContent: hasTextContent,
        hasVisibleContent: hasVisibleContent,
        hasAnyContent: hasAnyContent,
    };
}

// Render the icon matching a tool execution category.
function ToolCategoryIcon({ category }: { category: ToolExecutionCategory }) {
    switch (category) {
        case 'command':
            return <TerminalIcon />;
        case 'edit':
            return <FilePenIcon />;
        case 'read':
            return <FileTextIcon />;
        default:
            return <WrenchIcon />;
    }
}

// --- Memoized ToolPartRenderer: prevents re-render of static tool parts ---

interface ToolPartRendererProps {
    normalizedPart: NormalizedToolPart;
    messageId: string;
    addToolApprovalResponse?: UseChatHelpers<UIMessage>['addToolApprovalResponse'];
}

const ToolPartRenderer = memo(function ToolPartRenderer({
    normalizedPart,
    messageId,
    addToolApprovalResponse,
}: ToolPartRendererProps) {
    const part = normalizedPart.part as DynamicToolUIPart;
    const { state = 'input-available' } = part;
    const approval = part.approval;
    const { displayName, toolInput, category, partIndex } = normalizedPart;
    const hasOutput = state === 'output-available' || state === 'output-error';
    const isError = state === 'output-error';
    const isApprovalRequested = state === 'approval-requested';
    const [open, setOpen] = useState(isApprovalRequested);
    const [wasApprovalRequested, setWasApprovalRequested] = useState(isApprovalRequested);
    if (isApprovalRequested !== wasApprovalRequested) {
        setWasApprovalRequested(isApprovalRequested);
        setOpen(isApprovalRequested);
    }

    const handleDeny = useCallback(() => {
        addToolApprovalResponse?.({
            id: approval!.id,
            approved: false,
            reason: 'User denied tool call',
        });
    }, [addToolApprovalResponse, approval]);

    const handleAllow = useCallback(() => {
        addToolApprovalResponse?.({
            id: approval!.id,
            approved: true,
        });
    }, [addToolApprovalResponse, approval]);

    const labels: Record<DynamicToolUIPart['state'], string> = {
        'approval-requested': 'Awaiting Approval',
        'approval-responded': 'Responded',
        'input-available': 'Running',
        'input-streaming': 'Pending',
        'output-available': 'Completed',
        'output-denied': 'Denied',
        'output-error': 'Error',
    };
    const responded = state === 'approval-responded' || state === 'output-denied' || state === 'output-available';
    return (
        <Trace key={`${messageId}-${partIndex}`} className="not-prose">
            <TraceCollapsible open={open} onOpenChange={setOpen}>
                <TraceCollapsibleTrigger>
                    <TraceLine status={isError ? 'error' : state === 'input-available' ? 'running' : undefined}>
                        <TraceIcon>
                            <ToolCategoryIcon category={category} />
                        </TraceIcon>
                        <TraceTitle>
                            {displayName} · {labels[state]}
                        </TraceTitle>
                    </TraceLine>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent className="space-y-4">
                    {!!toolInput && <ToolData label="Parameters" value={toolInput} />}
                    {hasOutput ? (
                        <ToolData
                            label={isError ? 'Error' : 'Result'}
                            value={isError ? part.errorText : part.output}
                            error={isError}
                        />
                    ) : (
                        approval &&
                        state !== 'input-streaming' &&
                        state !== 'input-available' && (
                            <Item variant="outline" size="sm">
                                <ItemContent>
                                    <ItemTitle>This tool requires your approval to run.</ItemTitle>
                                    {responded &&
                                        (approval.approved ? 'Tool execution approved.' : 'Tool call was denied.')}
                                </ItemContent>
                                {state === 'approval-requested' && (
                                    <ItemActions>
                                        <Button type="button" size="sm" variant="outline" onClick={handleDeny}>
                                            Deny
                                        </Button>
                                        <Button type="button" size="sm" onClick={handleAllow}>
                                            Allow
                                        </Button>
                                    </ItemActions>
                                )}
                            </Item>
                        )
                    )}
                </TraceCollapsibleContent>
            </TraceCollapsible>
        </Trace>
    );
});

// Group contiguous tool, file, and command calls into a single collapsible summary trace.
interface ToolGroupRendererProps {
    messageId: string;
    groupId: string;
    items: NormalizedToolPart[];
    summary: ToolGroupSummary;
    addToolApprovalResponse?: UseChatHelpers<UIMessage>['addToolApprovalResponse'];
}

const ToolGroupRenderer = memo(function ToolGroupRenderer({
    messageId,
    groupId,
    items,
    summary,
    addToolApprovalResponse,
}: ToolGroupRendererProps) {
    const [open, setOpen] = useState(summary.hasPendingApproval);
    const [hadPendingApproval, setHadPendingApproval] = useState(summary.hasPendingApproval);
    if (summary.hasPendingApproval !== hadPendingApproval) {
        setHadPendingApproval(summary.hasPendingApproval);
        setOpen(summary.hasPendingApproval);
    }

    return (
        <Trace key={`${messageId}-${groupId}`} className="not-prose mb-4">
            <TraceCollapsible open={open} onOpenChange={setOpen}>
                <TraceCollapsibleTrigger>
                    <TraceLine status={summary.lineStatus}>
                        <TraceIcon>
                            <ToolCategoryIcon category={summary.primaryCategory} />
                        </TraceIcon>
                        <TraceTitle>{summary.text}</TraceTitle>
                    </TraceLine>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent>
                    <Trace>
                        {items.map((item) => {
                            return (
                                <ToolPartRenderer
                                    key={`${messageId}-${item.partIndex}`}
                                    normalizedPart={item}
                                    messageId={messageId}
                                    addToolApprovalResponse={addToolApprovalResponse}
                                />
                            );
                        })}
                    </Trace>
                </TraceCollapsibleContent>
            </TraceCollapsible>
        </Trace>
    );
});

// --- Memoized MessageItem: the critical optimization ---

interface MessageItemProps {
    message: UIMessage;
    isLastMessage: boolean;
    status: UseChatHelpers<UIMessage>['status'];
    searchQuery?: string;
    matchStartIndexMap: Record<string, number>;
    modelInfo?: { identifier: string; label: string; providerType?: ProviderWithModels['type'] };
    modelColorClass?: string;
    resolvedTheme?: string;
    addToolApprovalResponse?: UseChatHelpers<UIMessage>['addToolApprovalResponse'];
}

const MessageItem = memo(
    function MessageItem({
        message,
        isLastMessage,
        status,
        searchQuery,
        matchStartIndexMap,
        modelInfo,
        modelColorClass,
        resolvedTheme,
        addToolApprovalResponse,
    }: MessageItemProps) {
        const isAssistant = message.role === 'assistant';
        const changedFiles = (message.metadata as MessageMetadata | undefined)?.changedFiles;

        // Single-pass computation of derived data
        const { reasoningParts, sourcesParts, hasTextContent, hasVisibleContent, hasAnyContent } = useMemo(() => {
            return computeMessageData(message.parts);
        }, [message.parts]);

        const segments = useMemo(() => {
            return groupMessageParts(message.parts);
        }, [message.parts]);

        const hasRunningTools = segments.some((segment) => {
            return segment.kind === 'tool-group' && segment.summary.isRunning;
        });
        const hasPendingApproval = segments.some((segment) => {
            return segment.kind === 'tool-group' && segment.summary.hasPendingApproval;
        });

        const isReasoningStreaming = status === 'streaming' && !hasTextContent;
        const isStreamingActive = status === 'streaming' || status === 'submitted';
        const isLoading =
            isAssistant &&
            isLastMessage &&
            !hasPendingApproval &&
            !hasVisibleContent &&
            (hasRunningTools ||
                (isStreamingActive && (!hasAnyContent || (reasoningParts.length === 0 && sourcesParts.length === 0))));

        const iconTheme = resolvedTheme === 'light' ? 'light' : 'dark';
        const modelLabel = modelInfo?.label ?? 'Assistant';

        const assistantAvatar = isAssistant ? (
            <div className="flex size-8 items-center justify-center rounded-full border border-border/70 bg-muted/50">
                {modelInfo?.providerType ? (
                    <ProviderIcon
                        className="mr-0 rounded-full"
                        size={14}
                        theme={iconTheme}
                        type={modelInfo.providerType}
                    />
                ) : (
                    <MessageSquare className="size-3 text-muted-foreground" />
                )}
            </div>
        ) : null;

        const assistantName = isAssistant ? (
            <span
                className={cn('text-xs font-medium', modelColorClass ?? 'text-muted-foreground')}
                title={modelInfo?.identifier ?? modelLabel}
            >
                {modelLabel}
            </span>
        ) : null;

        // Stable copy handler
        const handleCopy = useCallback((text: string) => {
            navigator.clipboard.writeText(text);
        }, []);

        const renderedParts = segments.map((segment) => {
            switch (segment.kind) {
                case 'text': {
                    const { part, partIndex: i } = segment;
                    const highlighted = searchQuery
                        ? highlightText(part.text, searchQuery, message.id, i, matchStartIndexMap)
                        : null;
                    return (
                        <Message
                            key={`${message.id}-${i}`}
                            align={message.role === 'user' ? 'end' : 'start'}
                            className={isAssistant ? 'flex-col gap-1' : undefined}
                            id={`message-${message.id}-part-${i}`}
                        >
                            <MessageContent>
                                {message.role === 'user' ? (
                                    <Bubble align="end" variant="muted" className="max-w-[90%] sm:max-w-[80%]">
                                        <BubbleContent className="rounded-2xl rounded-br-md px-4 py-3">
                                            {highlighted ? (
                                                <div
                                                    key={searchQuery}
                                                    className="prose dark:prose-invert prose-sm max-w-none"
                                                    dangerouslySetInnerHTML={{ __html: highlighted }}
                                                />
                                            ) : (
                                                <ChatMarkdown className="size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
                                                    {part.text}
                                                </ChatMarkdown>
                                            )}
                                        </BubbleContent>
                                    </Bubble>
                                ) : highlighted ? (
                                    <div
                                        key={searchQuery}
                                        className="size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 prose dark:prose-invert prose-sm max-w-none"
                                        dangerouslySetInnerHTML={{ __html: highlighted }}
                                    />
                                ) : (
                                    <ChatMarkdown className="size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
                                        {part.text}
                                    </ChatMarkdown>
                                )}
                            </MessageContent>
                            {message.role === 'assistant' && (
                                <MessageFooter className="px-0">
                                    <TooltipProvider>
                                        <Tooltip>
                                            <TooltipTrigger asChild>
                                                <Button
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    aria-label="Copy"
                                                    className="text-muted-foreground"
                                                    onClick={() => {
                                                        return handleCopy(part.text);
                                                    }}
                                                >
                                                    <CopyIcon className="size-3" />
                                                </Button>
                                            </TooltipTrigger>
                                            <TooltipContent>Copy</TooltipContent>
                                        </Tooltip>
                                    </TooltipProvider>
                                </MessageFooter>
                            )}
                        </Message>
                    );
                }
                case 'file': {
                    const { part, partIndex: i } = segment;
                    return (
                        <div key={`${message.id}-${i}`} className="flex flex-row justify-end gap-2 m-2">
                            <PreviewAttachment
                                attachment={{
                                    name: part.filename ?? 'file',
                                    contentType: part.mediaType,
                                    url: part.url,
                                }}
                            />
                        </div>
                    );
                }
                case 'tool-group':
                    return (
                        <ToolGroupRenderer
                            key={`${message.id}-${segment.id}`}
                            messageId={message.id}
                            groupId={segment.id}
                            items={segment.items}
                            summary={segment.summary}
                            addToolApprovalResponse={addToolApprovalResponse}
                        />
                    );
            }
        });

        return (
            <div key={message.id}>
                {isAssistant ? (
                    <div className="flex items-start gap-3">
                        <div className="shrink-0">{assistantAvatar}</div>
                        <div className="flex min-w-0 flex-1 flex-col gap-2 pt-1.5">
                            {assistantName}
                            {reasoningParts.length > 0 &&
                                reasoningParts.map((part, i) => {
                                    return (
                                        <ReasoningTrace
                                            key={`${message.id}-reasoning-${i}`}
                                            isStreaming={isReasoningStreaming}
                                            text={part.text}
                                        />
                                    );
                                })}
                            {sourcesParts.length > 0 && (
                                <Trace className="not-prose mb-4">
                                    <TraceCollapsible>
                                        <TraceCollapsibleTrigger>
                                            <TraceLine>
                                                <TraceIcon>
                                                    <GlobeIcon />
                                                </TraceIcon>
                                                <TraceTitle>Used {sourcesParts.length} sources</TraceTitle>
                                            </TraceLine>
                                        </TraceCollapsibleTrigger>
                                        <TraceCollapsibleContent>
                                            <Trace>
                                                {sourcesParts.map((part, idx) => {
                                                    return (
                                                        <a
                                                            key={`${message.id}-source-${idx}`}
                                                            href={part.url}
                                                            rel="noreferrer"
                                                            target="_blank"
                                                        >
                                                            <TraceLine>
                                                                <TraceIcon>
                                                                    <GlobeIcon />
                                                                </TraceIcon>
                                                                <TraceTitle>
                                                                    {part.url}
                                                                    <span className="sr-only">
                                                                        {' '}
                                                                        (opens in a new tab)
                                                                    </span>
                                                                </TraceTitle>
                                                            </TraceLine>
                                                        </a>
                                                    );
                                                })}
                                            </Trace>
                                        </TraceCollapsibleContent>
                                    </TraceCollapsible>
                                </Trace>
                            )}
                            {renderedParts}
                            {Boolean(changedFiles?.length) && changedFiles && (
                                <AgentFileChanges messageId={message.id} files={changedFiles} />
                            )}
                            {isLoading && <Loader className="mt-2 self-start" />}
                        </div>
                    </div>
                ) : (
                    renderedParts
                )}
            </div>
        );
    },
    (prevProps, nextProps) => {
        // Fast-path: skip re-render when nothing relevant changed
        if (prevProps.searchQuery !== nextProps.searchQuery) return false;
        if (prevProps.status !== nextProps.status) return false;
        if (prevProps.isLastMessage !== nextProps.isLastMessage) return false;
        if (prevProps.modelColorClass !== nextProps.modelColorClass) return false;
        if (prevProps.resolvedTheme !== nextProps.resolvedTheme) return false;

        // If streaming the last message, always re-render it for token updates
        if (nextProps.isLastMessage && nextProps.status === 'streaming') return false;

        // Deep compare the message object only for non-streaming states
        return (
            equal(prevProps.message, nextProps.message) &&
            prevProps.matchStartIndexMap === nextProps.matchStartIndexMap &&
            prevProps.modelInfo === nextProps.modelInfo
        );
    },
);

// --- Main Messages container (slimmed down) ---

interface MessagesProps {
    chatId: string;
    status: UseChatHelpers<UIMessage>['status'];
    messages: UIMessage[];
    searchQuery?: string;
    currentMatchIndex?: number;
    onMatchesFound?: (count: number) => void;
    addToolApprovalResponse?: UseChatHelpers<UIMessage>['addToolApprovalResponse'];
}

function PureMessages({
    chatId,
    status,
    messages,
    searchQuery,
    currentMatchIndex,
    onMatchesFound,
    addToolApprovalResponse,
}: MessagesProps) {
    const { data: providers = [] } = useGetProvidersQuery();
    const { data: agents = [] } = useGetAcpAgentsQuery();
    const { resolvedTheme } = useTheme();
    const prevMatchIndexRef = useRef<number | null>(null);

    const providersByName = useMemo(() => {
        return new Map(
            providers.map((provider) => {
                return [provider.name, provider];
            }),
        );
    }, [providers]);

    const { matches, matchStartIndexMap } = useMemo(() => {
        if (!searchQuery) {
            return { matches: [], matchStartIndexMap: {} };
        }

        const newMatches: { messageId: string; partIndex: number }[] = [];
        const newMatchStartIndexMap: Record<string, number> = {};

        messages.forEach((m) => {
            m.parts.forEach((p, pIndex) => {
                if (p.type === 'text') {
                    const text = p.text.toLowerCase();
                    const query = searchQuery.toLowerCase();
                    let startIndex = 0;
                    let index;

                    const partKey = `${m.id}-${pIndex}`;
                    newMatchStartIndexMap[partKey] = newMatches.length;

                    // biome-ignore lint/suspicious/noAssignInExpressions: The loop advances through each match.
                    while ((index = text.indexOf(query, startIndex)) > -1) {
                        newMatches.push({ messageId: m.id, partIndex: pIndex });
                        startIndex = index + query.length;
                    }
                }
            });
        });

        return { matches: newMatches, matchStartIndexMap: newMatchStartIndexMap };
    }, [searchQuery, messages]);

    useEffect(() => {
        if (onMatchesFound) {
            onMatchesFound(matches.length);
        }
    }, [matches.length, onMatchesFound]);

    const modelColorMap = useMemo(() => {
        const map = new Map<string, string>();
        let index = 0;
        messages.forEach((message) => {
            if (message.role !== 'assistant') return;
            const modelIdentifier = getMessageModelIdentifier(message);
            if (!modelIdentifier || map.has(modelIdentifier)) return;
            map.set(modelIdentifier, MODEL_NAME_COLORS[index % MODEL_NAME_COLORS.length]);
            index += 1;
        });
        return map;
    }, [messages]);

    const modelInfoByMessageId = useMemo(() => {
        const map = new Map<string, { identifier: string; label: string; providerType?: ProviderWithModels['type'] }>();
        messages.forEach((message) => {
            if (message.role !== 'assistant') return;
            const modelIdentifier = getMessageModelIdentifier(message);
            if (!modelIdentifier) return;
            const { providerName, modelId } = splitModelIdentifier(modelIdentifier);
            const provider = providerName ? providersByName.get(providerName) : undefined;
            const personaName = (message.metadata as MessageMetadata | undefined)?.personaName;
            const label =
                personaName ||
                (providerName === 'agent'
                    ? (agents.find((agent) => {
                          return agent.id === modelId;
                      })?.name ?? 'Agent')
                    : (modelId ?? modelIdentifier));
            map.set(message.id, {
                identifier: modelIdentifier,
                label: label,
                providerType: provider?.type,
            });
        });
        return map;
    }, [messages, providersByName, agents]);

    const viewport = useRef<HTMLDivElement>(null);
    const sessions = useOptionalChatSessions();

    // Changing the initial position during a stream makes the scroller jump back to the start.
    const initialScroll = useMemo(() => {
        return { offset: sessions?.getScrollOffset(chatId) };
    }, [chatId, sessions]);

    useEffect(() => {
        const element = viewport.current;
        const { offset } = initialScroll;
        if (!element || offset === undefined) return;
        const frame = requestAnimationFrame(() => {
            element.scrollTop = offset;
        });
        return () => {
            return cancelAnimationFrame(frame);
        };
    }, [initialScroll]);

    useEffect(() => {
        let highlightTimer: number | undefined;
        let fallbackResetTimer: number | undefined;

        // Reset previous match style
        if (prevMatchIndexRef.current !== null) {
            const prevIndex = prevMatchIndexRef.current - 1;
            const prevEl = viewport.current?.querySelector<HTMLElement>(`#match-${prevIndex}`);
            if (prevEl) {
                prevEl.style.backgroundColor = '#fef08a';
                prevEl.style.color = 'black';
            }
        }

        if (currentMatchIndex && currentMatchIndex > 0 && currentMatchIndex <= matches.length) {
            const matchIndex = currentMatchIndex - 1;
            // We need a small delay to allow render to update the DOM with new IDs if search query changed
            highlightTimer = window.setTimeout(() => {
                const matchElement = viewport.current?.querySelector<HTMLElement>(`#match-${matchIndex}`);
                if (matchElement) {
                    matchElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    matchElement.style.backgroundColor = '#f97316';
                    matchElement.style.color = 'white';
                    prevMatchIndexRef.current = currentMatchIndex;
                } else {
                    // Fallback to message scrolling if specific match element not found
                    const match = matches[matchIndex];
                    if (match) {
                        const elementId = `message-${match.messageId}-part-${match.partIndex}`;
                        const element = viewport.current?.querySelector<HTMLElement>(`#${CSS.escape(elementId)}`);
                        if (element) {
                            element.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            element.classList.add('bg-muted');
                            fallbackResetTimer = window.setTimeout(() => {
                                return element.classList.remove('bg-muted');
                            }, 2000);
                        }
                    }
                }
            }, 100);
        } else {
            prevMatchIndexRef.current = null;
        }

        return () => {
            if (highlightTimer) {
                window.clearTimeout(highlightTimer);
            }
            if (fallbackResetTimer) {
                window.clearTimeout(fallbackResetTimer);
            }
        };
    }, [currentMatchIndex, matches]);

    return (
        <MessageScrollerProvider
            autoScroll
            defaultScrollPosition={initialScroll.offset === undefined ? undefined : 'start'}
        >
            <ScrollToSentMessage chatId={chatId} messages={messages} />
            <MessageScroller className="relative h-full min-h-0 flex-1 overflow-y-hidden">
                <MessageScrollerViewport
                    ref={viewport}
                    className="overflow-y-auto"
                    onScroll={(event) => {
                        const { scrollHeight, clientHeight, scrollTop } = event.currentTarget;
                        if (clientHeight)
                            sessions?.setScrollOffset(
                                chatId,
                                scrollHeight - clientHeight - scrollTop > 16 ? scrollTop : undefined,
                            );
                    }}
                >
                    <MessageScrollerContent className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 py-6 sm:px-6">
                        {messages.length === 0 ? (
                            <div className="flex size-full flex-col items-center justify-center gap-3 p-8 text-center">
                                <div className="flex size-12 items-center justify-center rounded-2xl border bg-muted/50 text-muted-foreground">
                                    <MessageSquare className="size-5" />
                                </div>
                                <div className="space-y-1">
                                    <h3 className="text-sm font-medium">Start a conversation</h3>
                                    <p className="text-sm text-muted-foreground">
                                        Type a message below to begin chatting
                                    </p>
                                </div>
                            </div>
                        ) : (
                            messages.map((message, index) => {
                                const isAssistant = message.role === 'assistant';
                                const modelInfo = isAssistant ? modelInfoByMessageId.get(message.id) : undefined;
                                const modelColorClass = modelInfo ? modelColorMap.get(modelInfo.identifier) : undefined;

                                return (
                                    <MessageScrollerItem key={message.id} messageId={message.id}>
                                        <FilePreviewMessageContext.Provider value={message.id}>
                                            <MessageItem
                                                message={message}
                                                isLastMessage={index === messages.length - 1}
                                                status={status}
                                                searchQuery={searchQuery}
                                                matchStartIndexMap={matchStartIndexMap}
                                                modelInfo={modelInfo}
                                                modelColorClass={modelColorClass}
                                                resolvedTheme={resolvedTheme}
                                                addToolApprovalResponse={addToolApprovalResponse}
                                            />
                                        </FilePreviewMessageContext.Provider>
                                    </MessageScrollerItem>
                                );
                            })
                        )}
                        {status === 'submitted' && messages[messages.length - 1]?.role !== 'assistant' && (
                            <div className="self-start">
                                <Loader />
                            </div>
                        )}
                    </MessageScrollerContent>
                </MessageScrollerViewport>
                <MessageScrollerButton />
            </MessageScroller>
        </MessageScrollerProvider>
    );
}

export const Messages = memo(PureMessages, (prevProps, nextProps) => {
    if (prevProps.chatId !== nextProps.chatId) return false;
    if (prevProps.searchQuery !== nextProps.searchQuery) return false;
    if (prevProps.currentMatchIndex !== nextProps.currentMatchIndex) return false;
    if (prevProps.status !== nextProps.status) return false;

    // Always re-render when streaming to ensure token updates are reflected immediately
    if (nextProps.status === 'streaming') return false;

    // Use deep comparison for static states to avoid unnecessary re-renders
    return equal(prevProps.messages, nextProps.messages);
});
