'use client';

import { assistantTasks, TaskResults } from '@/features/tasks/components/task-results';
import { useExperimentalFlag } from '@/features/experimental/flags';
import {
    assistantDraft,
    ChatTaskCard,
    TaskReceipt,
    manualDraft,
    taskCommand,
    type ChatDraft,
} from '@/features/tasks/components/chat-task-card';
import { McpToolsSelector } from '@/components/mcp-tools-selector';
import { useGetMcpToolCatalogQuery } from '@/features/mcp-servers/mcp-servers-api';
import { IntelligenceSelector } from '@/components/intelligence-selector';
import {
    Attachment,
    AttachmentAction,
    AttachmentActions,
    AttachmentContent,
    AttachmentMedia,
    AttachmentTitle,
} from '@/components/ui/attachment';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from '@/components/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { WorkspaceSelector } from '@/components/workspace-selector';
import { useAcpThoughtOptionsQuery, useGetAcpAgentsQuery } from '@/features/acp-agents/acp-agents-api';
import { useOptionalChatSessions } from '@/features/chat/chat-session-provider';
import { serializeChatAttachments, useChatAttachments } from '@/features/chat/use-chat-attachments';
import { useExecuteCommandMutation } from '@/features/commands/commands-api';
import { useGetPersonasQuery } from '@/features/personas/personas-api';
import { useGetProvidersQuery } from '@/features/providers/providers-api';
import { useGetWebSearchOptionsQuery } from '@/features/web-search/web-search-api';
import { useAppStore } from '@/lib/store/hooks';
import { WEB_SEARCH_NONE_OPTION_ID, type WebSearchOption } from '@/lib/web-search-options';
import type { UseChatHelpers } from '@ai-sdk/react';
import type { FileUIPart, UIMessage } from 'ai';
import type { AcpAgentView, Chat, ProviderWithModels } from 'core/dto';
import { getReasoningEfforts, type ReasoningEffort } from 'core/reasoningEffort';
import { ArrowUp, BookOpen, FileText, Paperclip, SlidersHorizontal, Square, X } from 'lucide-react';
import Link from 'next/link';
import type { FocusEvent, KeyboardEvent } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

type PromptInputMessage = { text: string; files: FileUIPart[] };

const PERSONA_NONE_VALUE = '__persona_none__';

const parsePersonaDirective = (text: string) => {
    const match = text.match(/^\s*@persona(?:\s*[:=])?\s*(?:"([^"]+)"|'([^']+)'|([^\s]+))\s*/i);
    if (!match) {
        return { text: text, personaName: undefined };
    }

    const personaName = match[1] ?? match[2] ?? match[3];
    const remainingText = text.slice(match[0].length).trimStart();
    return {
        text: remainingText,
        personaName: personaName,
    };
};

const parseAgentDirective = (text: string) => {
    const match = text.match(/^\s*\/agent\s+(?:"([^"]+)"|'([^']+)'|([^\s]+))\s*/i);
    if (!match) {
        return { text: text, agentName: undefined };
    }
    const agentName = match[1] ?? match[2] ?? match[3];
    return {
        text: text.slice(match[0].length).trimStart(),
        agentName: agentName,
    };
};

const EMPTY_PROVIDERS: ProviderWithModels[] = [];

export function MultimodalInput({
    chat,
    localDrop = false,
    hideAgentControls = false,
    hideWebSearchControls = false,
    status,
    messages,
    sendMessage,
    onModelChange,
    onAgentChange,
    onPersonaChange,
    onWebSearchChange,
    selectedWebSearchOptionId,
    selectedWorkspaceId,
    isWorkspaceLocked = false,
    onWorkspaceChange,
    stop,
}: {
    chat: Chat;
    localDrop?: boolean;
    hideAgentControls?: boolean;
    hideWebSearchControls?: boolean;
    status: UseChatHelpers<UIMessage>['status'];
    messages: Array<UIMessage>;
    sendMessage: UseChatHelpers<UIMessage>['sendMessage'];
    className?: string;
    stillAnswering?: boolean;
    onModelChange: (providerName: string, modelId: string) => void;
    onAgentChange: (agentId: string | null, runtime: 'model' | 'agent') => void;
    onPersonaChange: (personaId: string | null) => void;
    onWebSearchChange: (optionId: string) => void;
    selectedWebSearchOptionId: string;
    selectedWorkspaceId?: string | null;
    isWorkspaceLocked?: boolean;
    onWorkspaceChange?: (workspaceId: string | null) => void;
    stop?: UseChatHelpers<UIMessage>['stop'];
}) {
    const parallelConfig = useAppStore((state) => {
        return state.parallelConfig;
    });
    const { data: providerData } = useGetProvidersQuery();
    const providers = providerData ?? EMPTY_PROVIDERS;
    const { data: personaData } = useGetPersonasQuery();
    const personas = personaData ?? [];
    const { data: agentData } = useGetAcpAgentsQuery();
    const agents = agentData ?? [];
    const { data: webSearchOptionsPayload } = useGetWebSearchOptionsQuery(parallelConfig);
    const [executeCommand] = useExecuteCommandMutation();
    const webSearchOptions = webSearchOptionsPayload?.options ?? [];
    const [excludedMcpTools, setExcludedMcpTools] = useState<{ serverId: string; name: string }[]>([]);
    const hasToolOverrides = !chat.selectedPersonaId && excludedMcpTools.length > 0;
    const { data: mcpCatalog } = useGetMcpToolCatalogQuery();
    const selectedPersona = personas.find((item) => {
        return item.id === chat.selectedPersonaId;
    });
    const allowedServerIds =
        selectedPersona?.toolAccessMode === 'none'
            ? []
            : selectedPersona?.toolAccessMode === 'custom'
              ? selectedPersona.allowedMcpServers
              : undefined;
    const selectedMcpTools =
        mcpCatalog &&
        Object.entries(mcpCatalog.toolsByServerId).flatMap(([serverId, tools]) => {
            return !allowedServerIds || allowedServerIds.includes(serverId)
                ? tools
                      .filter((tool) => {
                          return !excludedMcpTools.some((item) => {
                              return item.serverId === serverId && item.name === tool.name;
                          });
                      })
                      .map((tool) => {
                          return { serverId: serverId, name: tool.name };
                      })
                : [];
        });
    const sessions = useOptionalChatSessions();
    const [input, setInputState] = useState(() => {
        return sessions?.getDraft(chat.id) ?? '';
    });
    const setInput = useCallback(
        (value: string) => {
            setInputState(value);
            sessions?.setDraft(chat.id, value);
        },
        [chat.id, sessions],
    );
    const [agentCwd, setAgentCwd] = useState<string>('');
    const [internalWorkspaceId, setInternalWorkspaceId] = useState<string | null>(null);
    const activeWorkspaceId = selectedWorkspaceId !== undefined ? selectedWorkspaceId : internalWorkspaceId;

    const handleWorkspaceChange = useCallback(
        (workspaceId: string | null) => {
            setInternalWorkspaceId(workspaceId);
            onWorkspaceChange?.(workspaceId);
        },
        [onWorkspaceChange],
    );
    const [agentMenuOpen, setAgentMenuOpen] = useState(false);
    const [choosingAgent, setChoosingAgent] = useState(false);
    const [agentModelSelections, setAgentModelSelections] = useState<Record<string, { id: string; value: string }>>({});
    const [agentModelOptionsBySession, setAgentModelOptionsBySession] = useState<
        Record<string, import('core/dto').AcpThoughtOption | undefined>
    >({});
    const [agentThoughtSelections, setAgentThoughtSelections] = useState<Record<string, { id: string; value: string }>>(
        {},
    );
    const personaAgentId = selectedPersona?.modelIdentifier?.startsWith('agent:')
        ? selectedPersona.modelIdentifier.slice(6)
        : null;
    const personaAgentModel = personaAgentId ? (selectedPersona?.agentModel ?? null) : null;
    const personaAgentThought = personaAgentId ? (selectedPersona?.agentThoughtLevel ?? null) : null;
    const effectiveAgentId = selectedPersona?.modelIdentifier
        ? personaAgentId
        : chat.selectedRuntime === 'agent'
          ? chat.selectedAgentId
          : null;
    const activeAgentForOptions = agents.find((agent) => {
        return agent.id === effectiveAgentId;
    });
    const optionsWorkspaceId =
        activeWorkspaceId || chat.workspaceId || activeAgentForOptions?.defaultWorkspaceId || null;
    const optionsCwd = agentCwd.trim() || activeAgentForOptions?.defaultCwd || null;
    const agentNeedsWorkspace = Boolean(effectiveAgentId && !optionsWorkspaceId && !optionsCwd);
    const sessionInput =
        effectiveAgentId && (optionsWorkspaceId || optionsCwd) && (!hasToolOverrides || selectedMcpTools)
            ? {
                  chatId: chat.id,
                  agentId: effectiveAgentId,
                  workspaceId: optionsWorkspaceId,
                  cwd: optionsCwd,
                  personaId: chat.selectedPersonaId ?? null,
                  ...(hasToolOverrides && selectedMcpTools ? { mcpTools: selectedMcpTools } : {}),
              }
            : null;
    const sessionKey = JSON.stringify(sessionInput);
    const hasCustomAgentModel = Object.hasOwn(agentModelSelections, sessionKey);
    const chosenAgentModel = hasCustomAgentModel ? agentModelSelections[sessionKey] : (personaAgentModel ?? undefined);
    const thoughtInput =
        sessionInput && chosenAgentModel ? { ...sessionInput, agentModel: chosenAgentModel } : sessionInput;
    const thoughtQuery = useAcpThoughtOptionsQuery(thoughtInput, !agentMenuOpen || choosingAgent);
    const discoveredModelOption = thoughtQuery.data?.models[0];
    useEffect(() => {
        if (!sessionInput || !discoveredModelOption) return;
        setAgentModelOptionsBySession((current) => {
            if (current[sessionKey] === discoveredModelOption) return current;
            return { ...current, [sessionKey]: discoveredModelOption };
        });
    }, [discoveredModelOption, sessionInput, sessionKey]);
    const modelOption = discoveredModelOption ?? (sessionInput ? agentModelOptionsBySession[sessionKey] : undefined);
    const thoughtOption = thoughtQuery.data?.thoughts[0];
    const thoughtKey = JSON.stringify(thoughtInput);
    const switchedFromPersonaModel =
        hasCustomAgentModel &&
        (!personaAgentModel ||
            agentModelSelections[sessionKey]?.id !== personaAgentModel.id ||
            agentModelSelections[sessionKey]?.value !== personaAgentModel.value);
    const chosenThought = Object.hasOwn(agentThoughtSelections, thoughtKey)
        ? agentThoughtSelections[thoughtKey]
        : switchedFromPersonaModel
          ? undefined
          : (personaAgentThought ?? undefined);
    const thoughtValue = chosenThought?.value ?? thoughtOption?.currentValue;
    const [modelSelectorOpen, setModelSelectorOpen] = useState(false);
    const [effortSelections, setEffortSelections] = useState<Record<string, ReasoningEffort | null>>({});
    const effectiveIdentifier =
        selectedPersona?.modelIdentifier ??
        (chat.selectedProvider && chat.selectedModelId ? `${chat.selectedProvider}:${chat.selectedModelId}` : null);
    const effectiveIsAgent =
        selectedPersona?.modelIdentifier?.startsWith('agent:') ??
        (!hideAgentControls && chat.selectedRuntime === 'agent');
    const [effortProviderName, ...effortModelParts] = (effectiveIdentifier ?? '').split(':');
    const effortModelId = effortModelParts.join(':');
    const effortProvider = providers.find((provider) => {
        return provider.name === effortProviderName;
    });
    const effortModel = effortProvider?.models.find((model) => {
        return model.modelId === effortModelId;
    });
    const availableEfforts =
        !effectiveIsAgent && effortProvider
            ? getReasoningEfforts(effortProvider.type, effortModelId, effortModel?.reasoning ?? false)
            : [];
    const effortKey = `${chat.id}:${chat.selectedPersonaId ?? ''}:${effectiveIdentifier ?? ''}`;
    const personaEffort =
        availableEfforts.find((effort) => {
            return effort === selectedPersona?.reasoningEffort;
        }) ?? null;
    const selectedEffort = Object.hasOwn(effortSelections, effortKey) ? effortSelections[effortKey] : personaEffort;
    const effectiveEffort =
        availableEfforts.find((effort) => {
            return effort === selectedEffort;
        }) ?? null;
    const selectedRuntime = hideAgentControls ? 'model' : (chat.selectedRuntime ?? 'model');
    const selectedAgentId = hideAgentControls ? null : (chat.selectedAgentId ?? null);
    const resolvedWebSearchOptions =
        webSearchOptions.length > 0
            ? webSearchOptions
            : [
                  {
                      id: WEB_SEARCH_NONE_OPTION_ID,
                      label: 'Disabled',
                  },
              ];

    // Auto-select first available model if none selected.
    useEffect(() => {
        if (providers.length === 0) return;

        if (chat.selectedProvider && chat.selectedModelId) {
            return;
        }

        const firstProvider = providers.find((p) => {
            return p.models.length > 0;
        });
        if (firstProvider) {
            const firstModel = firstProvider.models[0];
            if (firstModel) {
                onModelChange(firstProvider.name, firstModel.modelId);
            }
        }
    }, [providers, chat.selectedProvider, chat.selectedModelId, onModelChange]);

    const tasksEnabled = useExperimentalFlag('tasks');
    const canDraft = tasksEnabled && (!chat.selectedPersonaId || selectedPersona?.toolAccessMode === 'all');
    const [receipt, setReceipt] = useState<{ id: string; title: string }>();
    const [manual, setManual] = useState<ChatDraft>();
    const [dismissed, setDismissed] = useState<string>();
    const result = assistantTasks(messages.at(-1));
    const proposal = assistantDraft(messages.at(-1));
    const draft = manual ?? (proposal?.requestId === dismissed ? undefined : proposal);
    // Clear only the form associated with the assistant response.
    function dismissReview() {
        const attempt = messages.at(-1)?.id;
        if (attempt) window.dispatchEvent(new CustomEvent('cosmo-dismiss-review', { detail: attempt }));
    }
    // Manual drafts leave the last assistant proposal in message metadata.
    function closeDraft() {
        if (manual) {
            setManual(undefined);
        } else {
            dismissReview();
            setDismissed(proposal?.requestId);
        }
    }

    const submitForm = useCallback(
        async (message: PromptInputMessage) => {
            if (taskCommand.test(message.text.trim())) {
                if (!canDraft) {
                    toast.error('Enable Tasks and use a chat with full tool access.');
                    return;
                }
                if (draft) {
                    toast.error('Finish reviewing the current task first.');
                    return;
                }
                setReceipt(undefined);
                setManual(manualDraft(message.text, messages));
                setInput('');
                return;
            }
            let runtime = selectedRuntime;
            let resolvedAgentId = selectedAgentId;
            let modelId =
                chat.selectedProvider && chat.selectedModelId
                    ? chat.selectedProvider + ':' + chat.selectedModelId
                    : undefined;
            const persona = personas.find((item) => {
                return item.id === chat.selectedPersonaId;
            });
            if (persona?.modelIdentifier) {
                if (persona.modelIdentifier.startsWith('agent:')) {
                    runtime = 'agent';
                    resolvedAgentId = persona.modelIdentifier.slice(6);
                } else {
                    runtime = 'model';
                    modelId = persona.modelIdentifier;
                }
            }
            const { text: cleanedText } = parsePersonaDirective(message.text);
            const agentDirective = hideAgentControls
                ? { text: cleanedText, agentName: undefined }
                : parseAgentDirective(cleanedText);
            let resolvedText = agentDirective.text;

            if (agentDirective.agentName) {
                const directiveAgent = agents.find((agent) => {
                    return agent.name.toLowerCase() === agentDirective.agentName!.toLowerCase();
                });
                if (!directiveAgent) {
                    toast.error(`ACP agent "${agentDirective.agentName}" was not found.`);
                    return;
                }
                runtime = 'agent';
                resolvedAgentId = directiveAgent.id;
            }

            if (resolvedText.trim().startsWith('/') && !resolvedText.trim().startsWith('/agent')) {
                const commandResult = await executeCommand({ input: resolvedText });
                if ('error' in commandResult) {
                    return;
                }
                resolvedText = commandResult.data.resolvedText;
            }

            const activeAgent = agents.find((agent) => {
                return agent.id === resolvedAgentId;
            });
            const effectiveWorkspaceId =
                activeWorkspaceId || chat.workspaceId || activeAgent?.defaultWorkspaceId || null;
            if (runtime === 'model' && !modelId) {
                return;
            }
            if (runtime === 'agent') {
                if (!activeAgent) {
                    toast.error('Select an ACP agent before sending.');
                    return;
                }
                if (!activeAgent.enabled) {
                    toast.error(`${activeAgent.name} is disabled.`);
                    return;
                }
                if (!effectiveWorkspaceId && !agentCwd.trim() && !activeAgent.defaultCwd) {
                    toast.error(`${activeAgent.name} requires a workspace.`);
                    return;
                }
                modelId = undefined;
            }

            if (hasToolOverrides && !selectedMcpTools) {
                toast.error('MCP tools are still loading. Please try again.');
                return;
            }
            setInput('');
            sendMessage(
                {
                    text: resolvedText,
                    files: message.files,
                },
                {
                    metadata: {
                        modelId: modelId,
                        ...(runtime === 'agent' && resolvedAgentId === effectiveAgentId && chosenAgentModel
                            ? { agentModel: chosenAgentModel }
                            : {}),
                        ...(runtime === 'agent' && resolvedAgentId === effectiveAgentId && chosenThought
                            ? { agentThoughtLevel: chosenThought }
                            : {}),
                        ...(runtime === 'model' && Object.hasOwn(effortSelections, effortKey)
                            ? { reasoningEffort: effectiveEffort }
                            : {}),
                        ...(hasToolOverrides && selectedMcpTools ? { mcpTools: selectedMcpTools } : {}),
                        runtime: runtime,
                        agentId: runtime === 'agent' ? resolvedAgentId : null,
                        agentCwd: runtime === 'agent' ? agentCwd.trim() || activeAgent?.defaultCwd || null : null,
                        workspaceId: runtime === 'agent' ? effectiveWorkspaceId : null,
                        personaId: chat.selectedPersonaId ?? null,
                        webSearchOptionId:
                            hideWebSearchControls || selectedWebSearchOptionId === WEB_SEARCH_NONE_OPTION_ID
                                ? null
                                : selectedWebSearchOptionId,
                    },
                },
            ).catch((error) => {
                const message = error instanceof Error ? error.message : String(error);
                if (
                    message.toLowerCase().includes('busy') ||
                    message.toLowerCase().includes('workspace') ||
                    message.includes('409')
                ) {
                    toast.error(message || 'Workspace is currently busy in another task or session.');
                } else {
                    toast.error(message);
                }
            });
        },
        [
            canDraft,
            draft,
            messages,
            selectedMcpTools,
            hasToolOverrides,
            effectiveEffort,
            chosenThought,
            chosenAgentModel,
            effectiveAgentId,
            effortSelections,
            effortKey,
            chat.selectedModelId,
            chat.selectedPersonaId,
            chat.selectedProvider,
            chat.workspaceId,
            activeWorkspaceId,
            agents,
            agentCwd,
            executeCommand,
            personas,
            hideAgentControls,
            hideWebSearchControls,
            selectedAgentId,
            selectedWebSearchOptionId,
            selectedRuntime,
            sendMessage,
            setInput,
        ],
    );

    const handlePersonaSelection = useCallback(
        (personaId: string | null) => {
            onPersonaChange(personaId);
        },
        [onPersonaChange],
    );

    const personaOptions = useMemo(() => {
        return personas
            .map((persona) => {
                return {
                    id: persona.id ?? persona.name ?? '',
                    name: persona.name ?? '',
                };
            })
            .filter((persona) => {
                return persona.id && persona.name;
            });
    }, [personas]);

    return (
        <>
            {canDraft && !draft && result && result.requestId !== dismissed && (
                <TaskResults
                    key={result.requestId}
                    result={result}
                    onReviewed={dismissReview}
                    onClose={() => {
                        dismissReview();
                        setDismissed(result.requestId);
                    }}
                    onChoose={(id) => {
                        setInput((input.trim() ? input.trim() + ' ' : '') + 'Task ID ' + id);
                    }}
                />
            )}
            {canDraft && receipt && !draft && (
                <TaskReceipt
                    saved={receipt}
                    onClose={() => {
                        setReceipt(undefined);
                    }}
                />
            )}
            {canDraft && draft && (
                <ChatTaskCard
                    key={draft.requestId}
                    onSaved={(task) => {
                        setReceipt(task);
                        closeDraft();
                    }}
                    draft={draft}
                    workspaceId={optionsWorkspaceId}
                    choice={
                        effectiveAgentId
                            ? 'agent:' + effectiveAgentId
                            : (selectedPersona?.modelIdentifier ??
                              (chat.selectedProvider && chat.selectedModelId
                                  ? chat.selectedProvider + ':' + chat.selectedModelId
                                  : null))
                    }
                    agents={agents}
                    providers={providers}
                    onClose={closeDraft}
                />
            )}
            <PromptInputContent
                localDrop={localDrop}
                chat={chat}
                agentModelOption={modelOption}
                agentModelValue={chosenAgentModel?.value ?? modelOption?.currentValue}
                onAgentModelChange={(value) => {
                    if (modelOption)
                        setAgentModelSelections((current) => {
                            return { ...current, [sessionKey]: { id: modelOption.id, value: value } };
                        });
                }}
                agentNeedsWorkspace={agentNeedsWorkspace}
                agentThoughtOption={thoughtOption}
                agentThoughtValue={thoughtValue}
                agentThoughtLoading={
                    thoughtQuery.isLoading || Boolean(effectiveAgentId && !agentNeedsWorkspace && !sessionInput)
                }
                agentThoughtError={Boolean(thoughtQuery.error)}
                agentMenuOpen={agentMenuOpen}
                onAgentMenuOpenChange={setAgentMenuOpen}
                onAgentChoosingChange={setChoosingAgent}
                onAgentThoughtChange={(value) => {
                    if (thoughtOption)
                        setAgentThoughtSelections((current) => {
                            return { ...current, [thoughtKey]: { id: thoughtOption.id, value: value } };
                        });
                }}
                availableEfforts={availableEfforts}
                selectedEffort={effectiveEffort}
                onEffortChange={(effort) => {
                    return setEffortSelections((current) => {
                        return { ...current, [effortKey]: effort };
                    });
                }}
                mcpSelector={
                    !chat.selectedPersonaId && (
                        <McpToolsSelector
                            excluded={excludedMcpTools}
                            allowedServerIds={allowedServerIds}
                            onToggle={(serverId, name) => {
                                return setExcludedMcpTools((current) => {
                                    return current.some((item) => {
                                        return item.serverId === serverId && item.name === name;
                                    })
                                        ? current.filter((item) => {
                                              return item.serverId !== serverId || item.name !== name;
                                          })
                                        : [...current, { serverId: serverId, name: name }];
                                });
                            }}
                        />
                    )
                }
                handlePersonaSelection={handlePersonaSelection}
                agents={agents}
                showAddAgent={agentData !== undefined && agentData.length === 0}
                agentCwd={agentCwd}
                input={input}
                modelSelectorOpen={modelSelectorOpen}
                onModelChange={onModelChange}
                onAgentChange={onAgentChange}
                onAgentCwdChange={setAgentCwd}
                personaOptions={personaOptions}
                showAddPersona={personaData !== undefined && personaData.length === 0}
                personaIntelligence={
                    personas.find((persona) => {
                        return persona.id === chat.selectedPersonaId;
                    })?.modelIdentifier ?? null
                }
                providers={providers}
                showAddProvider={providerData !== undefined && providerData.length === 0}
                selectedRuntime={selectedRuntime}
                selectedAgentId={selectedAgentId}
                selectedPersonaId={chat.selectedPersonaId ?? null}
                selectedWebSearchOptionId={selectedWebSearchOptionId}
                setInput={setInput}
                setModelSelectorOpen={setModelSelectorOpen}
                status={status}
                submitForm={submitForm}
                webSearchOptions={resolvedWebSearchOptions}
                showTaskWorkspace={Boolean(canDraft)}
                hideAgentControls={hideAgentControls}
                hideWebSearchControls={hideWebSearchControls}
                onWebSearchChange={onWebSearchChange}
                activeWorkspaceId={activeWorkspaceId}
                isWorkspaceLocked={isWorkspaceLocked}
                onWorkspaceChange={handleWorkspaceChange}
                stop={stop}
            />
        </>
    );
}

// Keep composer interactions isolated from the page-level chat configuration.
function PromptInputContent({
    chat,
    agentNeedsWorkspace,
    agentModelOption,
    agentModelValue,
    onAgentModelChange,
    agentThoughtOption,
    agentThoughtValue,
    agentThoughtLoading,
    agentThoughtError,
    agentMenuOpen,
    onAgentMenuOpenChange,
    localDrop,
    onAgentChoosingChange,
    onAgentThoughtChange,
    availableEfforts,
    selectedEffort,
    onEffortChange,
    mcpSelector,
    handlePersonaSelection,
    agents,
    showAddAgent,
    agentCwd,
    input,
    modelSelectorOpen,
    showTaskWorkspace,
    hideAgentControls,
    hideWebSearchControls,
    onAgentChange,
    onAgentCwdChange,
    onModelChange,
    onWebSearchChange,
    personaOptions,
    showAddPersona,
    personaIntelligence,
    providers,
    showAddProvider,
    selectedRuntime,
    selectedAgentId,
    selectedPersonaId,
    selectedWebSearchOptionId,
    setInput,
    setModelSelectorOpen,
    status,
    submitForm,
    webSearchOptions,
    activeWorkspaceId,
    isWorkspaceLocked,
    onWorkspaceChange,
    stop,
}: {
    chat: Chat;
    localDrop: boolean;
    agentNeedsWorkspace: boolean;
    agentModelOption?: import('core/dto').AcpThoughtOption;
    agentModelValue?: string;
    onAgentModelChange: (value: string) => void;
    agentThoughtOption?: import('core/dto').AcpThoughtOption;
    agentThoughtValue?: string;
    agentThoughtLoading: boolean;
    agentThoughtError: boolean;
    agentMenuOpen: boolean;
    onAgentMenuOpenChange: (open: boolean) => void;
    onAgentChoosingChange: (choosing: boolean) => void;
    onAgentThoughtChange: (value: string) => void;
    availableEfforts: readonly ReasoningEffort[];
    selectedEffort: ReasoningEffort | null;
    onEffortChange: (effort: ReasoningEffort | null) => void;
    mcpSelector: React.ReactNode;
    handlePersonaSelection: (personaId: string | null) => void;
    agents: AcpAgentView[];
    showAddAgent: boolean;
    agentCwd: string;
    input: string;
    modelSelectorOpen: boolean;
    showTaskWorkspace: boolean;
    hideAgentControls: boolean;
    hideWebSearchControls: boolean;
    onAgentChange: (agentId: string | null, runtime: 'model' | 'agent') => void;
    onAgentCwdChange: (value: string) => void;
    onModelChange: (providerName: string, modelId: string) => void;
    onWebSearchChange: (optionId: string) => void;
    personaOptions: { id: string; name: string }[];
    showAddPersona: boolean;
    personaIntelligence: string | null;
    providers: ProviderWithModels[];
    showAddProvider: boolean;
    selectedRuntime: 'model' | 'agent';
    selectedAgentId: string | null;
    selectedPersonaId: string | null;
    selectedWebSearchOptionId: string;
    activeWorkspaceId?: string | null;
    isWorkspaceLocked?: boolean;
    onWorkspaceChange?: (workspaceId: string | null) => void;
    setInput: (value: string) => void;
    setModelSelectorOpen: (value: boolean) => void;
    status: UseChatHelpers<UIMessage>['status'];
    submitForm: (message: PromptInputMessage) => Promise<void>;
    webSearchOptions: WebSearchOption[];
    stop?: UseChatHelpers<UIMessage>['stop'];
}) {
    const attachments = useChatAttachments(chat.id, localDrop);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [personaSelectorOpen, setPersonaSelectorOpen] = useState(false);
    const [personaMode, setPersonaMode] = useState(Boolean(selectedPersonaId));
    const [webSearchSelectorOpen, setWebSearchSelectorOpen] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const personaTriggerRef = useRef<HTMLButtonElement | null>(null);
    const personaSelectorTriggeredByShortcutRef = useRef(false);
    const restorePersonaFocusRef = useRef(false);

    useEffect(() => {
        setPersonaMode(Boolean(selectedPersonaId));
    }, [selectedPersonaId]);

    const selectedPersonaValue = useMemo(() => {
        if (!selectedPersonaId) {
            return PERSONA_NONE_VALUE;
        }
        return personaOptions.some((persona) => {
            return persona.id === selectedPersonaId;
        })
            ? selectedPersonaId
            : PERSONA_NONE_VALUE;
    }, [personaOptions, selectedPersonaId]);
    const selectedPersonaLabel = useMemo(() => {
        if (selectedPersonaValue === PERSONA_NONE_VALUE) {
            return '@';
        }
        return (
            personaOptions.find((persona) => {
                return persona.id === selectedPersonaValue;
            })?.name ?? '@'
        );
    }, [personaOptions, selectedPersonaValue]);

    const selectedWebSearchValue = useMemo(() => {
        return webSearchOptions.some((option) => {
            return option.id === selectedWebSearchOptionId && !option.disabled;
        })
            ? selectedWebSearchOptionId
            : WEB_SEARCH_NONE_OPTION_ID;
    }, [selectedWebSearchOptionId, webSearchOptions]);

    const selectedAgent = useMemo(() => {
        return selectedAgentId
            ? agents.find((agent) => {
                  return agent.id === selectedAgentId;
              })
            : undefined;
    }, [agents, selectedAgentId]);
    const effectiveRuntime = personaIntelligence
        ? personaIntelligence.startsWith('agent:')
            ? 'agent'
            : 'model'
        : selectedRuntime;
    const effectiveAgent = personaIntelligence?.startsWith('agent:')
        ? agents.find((agent) => {
              return agent.id === personaIntelligence.slice(6);
          })
        : selectedAgent;
    const displayIdentifier =
        personaIntelligence && !personaIntelligence.startsWith('agent:')
            ? personaIntelligence
            : `${chat.selectedProvider ?? ''}:${chat.selectedModelId ?? ''}`;
    const [displayProvider, ...displayModelParts] = displayIdentifier.split(':');
    const displayModelId = displayModelParts.join(':');
    const selectedModelLabel =
        providers
            .find((provider) => {
                return provider.name === displayProvider;
            })
            ?.models.find((model) => {
                return model.modelId === displayModelId;
            })?.name ?? displayModelId;
    const selectedChoiceLabel = personaMode
        ? selectedPersonaValue === PERSONA_NONE_VALUE
            ? 'Select persona'
            : selectedPersonaLabel
        : selectedRuntime === 'agent'
          ? (selectedAgent?.name ?? 'Select agent')
          : selectedModelLabel || 'Select model';
    const hasPersonaOptions = personaOptions.length > 0;

    const focusTextarea = useCallback(() => {
        window.requestAnimationFrame(() => {
            textareaRef.current?.focus();
        });
    }, []);

    const handlePersonaValueChange = useCallback(
        (value: string) => {
            setPersonaMode(value !== PERSONA_NONE_VALUE);
            onAgentChange(null, 'model');
            handlePersonaSelection(value === PERSONA_NONE_VALUE ? null : value);
            personaSelectorTriggeredByShortcutRef.current = false;
            focusTextarea();
        },
        [focusTextarea, handlePersonaSelection, onAgentChange],
    );

    // Select persona mode and dismiss sibling popovers so mode switches happen on the first click.
    const activatePersonaMode = useCallback(() => {
        setModelSelectorOpen(false);
        onAgentMenuOpenChange(false);
        setPersonaMode(true);
        onAgentChange(null, 'model');
    }, [onAgentChange, onAgentMenuOpenChange, setModelSelectorOpen]);

    const handlePersonaSelectorOpenChange = useCallback(
        (open: boolean) => {
            setPersonaSelectorOpen(open);
            if (open) {
                if (!hideAgentControls && !personaSelectorTriggeredByShortcutRef.current) {
                    activatePersonaMode();
                } else {
                    setModelSelectorOpen(false);
                    onAgentMenuOpenChange(false);
                }
                return;
            }
            if (!selectedPersonaId && !hideAgentControls) {
                setPersonaMode(false);
            }
            if (personaSelectorTriggeredByShortcutRef.current) {
                personaSelectorTriggeredByShortcutRef.current = false;
                focusTextarea();
            }
        },
        [
            activatePersonaMode,
            focusTextarea,
            hideAgentControls,
            onAgentMenuOpenChange,
            selectedPersonaId,
            setModelSelectorOpen,
        ],
    );

    const handleWebSearchValueChange = useCallback(
        (value: string) => {
            onWebSearchChange(value);
            focusTextarea();
        },
        [focusTextarea, onWebSearchChange],
    );

    // Ignore empty form-sync events when selecting an agent, and keep the popover open for model/effort steps.
    const handleAgentValueChange = useCallback(
        (value: string) => {
            if (value === '') {
                return;
            }
            onAgentChange(value, 'agent');
            const nextAgent = agents.find((agent) => {
                return agent.id === value;
            });
            onAgentCwdChange(nextAgent?.defaultCwd ?? '');
            if (!isWorkspaceLocked && !activeWorkspaceId && !chat.workspaceId && nextAgent?.defaultWorkspaceId) {
                onWorkspaceChange?.(nextAgent.defaultWorkspaceId);
            }
        },
        [
            activeWorkspaceId,
            agents,
            chat.workspaceId,
            isWorkspaceLocked,
            onAgentChange,
            onAgentCwdChange,
            onWorkspaceChange,
        ],
    );

    const handleTextareaFocus = useCallback((event: FocusEvent<HTMLTextAreaElement>) => {
        textareaRef.current = event.currentTarget;
    }, []);

    const handleTextareaKeyDown = useCallback(
        (event: KeyboardEvent<HTMLTextAreaElement>) => {
            textareaRef.current = event.currentTarget;
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                const button = event.currentTarget.form?.querySelector<HTMLButtonElement>('button[type="submit"]');
                if (button && !button.disabled) event.currentTarget.form?.requestSubmit();
                return;
            }
            if (event.key === 'Backspace' && !event.currentTarget.value && attachments.files.length) {
                event.preventDefault();
                attachments.remove(attachments.files[attachments.files.length - 1].id);
                return;
            }
            const isPersonaShortcut = event.key === '@' && !event.altKey && !event.ctrlKey && !event.metaKey;
            if (!isPersonaShortcut) {
                return;
            }
            if (!hasPersonaOptions) {
                return;
            }

            const selectionStart = event.currentTarget.selectionStart ?? 0;
            const textBeforeCursor = event.currentTarget.value.slice(0, selectionStart);
            const isStartOfToken = textBeforeCursor.length === 0 || /\s$/.test(textBeforeCursor);
            if (!isStartOfToken) {
                return;
            }

            event.preventDefault();
            personaSelectorTriggeredByShortcutRef.current = true;
            personaTriggerRef.current?.focus();
            setPersonaSelectorOpen(true);
        },
        [hasPersonaOptions, attachments],
    );

    return (
        <form
            className="w-full"
            onDragOver={(event) => {
                if (localDrop && event.dataTransfer.types.includes('Files')) event.preventDefault();
            }}
            onDrop={(event) => {
                if (!localDrop || !event.dataTransfer.files.length) return;
                event.preventDefault();
                attachments.add(event.dataTransfer.files);
            }}
            onSubmit={async (event) => {
                event.preventDefault();
                try {
                    const files = await serializeChatAttachments(attachments.files);
                    await submitForm({ text: input, files: files });
                    attachments.clear();
                } catch (error) {
                    toast.error(error instanceof Error ? error.message : 'Could not read attachments');
                }
            }}
        >
            <input
                ref={fileInputRef}
                aria-label="Upload files"
                className="hidden"
                type="file"
                multiple
                onChange={(event) => {
                    if (event.currentTarget.files) attachments.add(event.currentTarget.files);
                    event.currentTarget.value = '';
                }}
            />
            <InputGroup className="overflow-hidden">
                <InputGroupAddon align="block-end" className="order-first flex-wrap gap-1">
                    <div className="flex flex-wrap gap-2">
                        {attachments.files.map((file) => (
                            <Attachment key={file.id} size="sm">
                                <AttachmentMedia variant={file.mediaType?.startsWith('image/') ? 'image' : 'icon'}>
                                    {file.mediaType?.startsWith('image/') ? (
                                        // Blob URLs are generated locally for selected files.
                                        // biome-ignore lint/performance/noImgElement: The image source is supplied at runtime.
                                        <img src={file.url} alt="" />
                                    ) : file.mediaType?.startsWith('video/') ? (
                                        <video className="size-full object-cover" muted src={file.url} />
                                    ) : (
                                        <FileText />
                                    )}
                                </AttachmentMedia>
                                <AttachmentContent>
                                    <AttachmentTitle>{file.filename ?? 'Attachment'}</AttachmentTitle>
                                </AttachmentContent>
                                <AttachmentActions>
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <AttachmentAction
                                                type="button"
                                                aria-label={`Remove ${file.filename ?? 'attachment'}`}
                                                onClick={() => {
                                                    return attachments.remove(file.id);
                                                }}
                                            >
                                                <X />
                                            </AttachmentAction>
                                        </TooltipTrigger>
                                        <TooltipContent>Remove attachment</TooltipContent>
                                    </Tooltip>
                                </AttachmentActions>
                            </Attachment>
                        ))}
                    </div>
                </InputGroupAddon>
                <div className="contents">
                    <InputGroupTextarea
                        className="field-sizing-content max-h-48 min-h-16"
                        placeholder="What would you like to know?"
                        onPaste={(event) => {
                            const files = Array.from(event.clipboardData.items)
                                .map((item) => {
                                    return item.kind === 'file' ? item.getAsFile() : null;
                                })
                                .filter((file): file is File => {
                                    return file !== null;
                                });
                            if (files.length) {
                                event.preventDefault();
                                attachments.add(files);
                            }
                        }}
                        onChange={(e) => {
                            return setInput(e.target.value);
                        }}
                        onFocus={handleTextareaFocus}
                        onKeyDown={handleTextareaKeyDown}
                        value={input}
                    />
                </div>
                <InputGroupAddon align="block-end" className="min-w-0 flex-wrap justify-start gap-1">
                    <div className="contents">
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer rounded-lg"
                                    onClick={() => {
                                        return fileInputRef.current?.click();
                                    }}
                                    aria-label="Add attachments"
                                >
                                    <Paperclip className="h-4 w-4" />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                                <p>Attach file</p>
                            </TooltipContent>
                        </Tooltip>

                        <div className="flex max-w-full flex-wrap items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5">
                            <IntelligenceSelector
                                providers={providers}
                                showAddProvider={showAddProvider}
                                agents={agents}
                                showAddAgent={showAddAgent}
                                agentLabel={effectiveAgent?.name ?? 'Select agent'}
                                agentThought={{
                                    agentSelected: Boolean(effectiveAgent),
                                    needsWorkspace: agentNeedsWorkspace,
                                    option: agentThoughtOption,
                                    value: agentThoughtValue,
                                    modelOption: agentModelOption,
                                    modelValue: agentModelValue,
                                    onModelChange: onAgentModelChange,
                                    loading: agentThoughtLoading,
                                    error: agentThoughtError,
                                    onOpenChange: onAgentMenuOpenChange,
                                    onChoosingAgentChange: onAgentChoosingChange,
                                    onChange: onAgentThoughtChange,
                                }}
                                reasoning={{
                                    modelLabel: selectedModelLabel || 'Select model',
                                    efforts: availableEfforts,
                                    selected: selectedEffort,
                                    onChange: onEffortChange,
                                }}
                                activeRuntime={personaMode ? null : selectedRuntime}
                                value={
                                    personaMode
                                        ? null
                                        : selectedRuntime === 'agent'
                                          ? selectedAgentId
                                              ? `agent:${selectedAgentId}`
                                              : null
                                          : chat.selectedProvider && chat.selectedModelId
                                            ? `${chat.selectedProvider}:${chat.selectedModelId}`
                                            : null
                                }
                                hideAgents={hideAgentControls}
                                modelOpen={modelSelectorOpen}
                                onModelOpenChange={(open) => {
                                    if (open) {
                                        onAgentMenuOpenChange(false);
                                        setPersonaSelectorOpen(false);
                                    }
                                    setModelSelectorOpen(open);
                                }}
                                agentOpen={agentMenuOpen}
                                onAgentOpenChange={(open) => {
                                    if (open) {
                                        setModelSelectorOpen(false);
                                        setPersonaSelectorOpen(false);
                                    }
                                    onAgentMenuOpenChange(open);
                                }}
                                onActivate={(runtime) => {
                                    setPersonaSelectorOpen(false);
                                    setPersonaMode(false);
                                    handlePersonaSelection(null);
                                    if (runtime === 'agent') {
                                        setModelSelectorOpen(false);
                                        onAgentChange(selectedAgentId, 'agent');
                                    } else {
                                        onAgentMenuOpenChange(false);
                                        onAgentChange(null, 'model');
                                    }
                                }}
                                onChange={(value) => {
                                    if (value.startsWith('agent:')) {
                                        setPersonaMode(false);
                                        handlePersonaSelection(null);
                                        handleAgentValueChange(value.slice(6));
                                    } else {
                                        const separator = value.indexOf(':');
                                        setPersonaMode(false);
                                        handlePersonaSelection(null);
                                        onAgentChange(null, 'model');
                                        onModelChange(value.slice(0, separator), value.slice(separator + 1));
                                    }
                                }}
                            />
                            {!hideAgentControls ? (
                                <>
                                    <DropdownMenu
                                        modal={false}
                                        onOpenChange={handlePersonaSelectorOpenChange}
                                        open={personaSelectorOpen}
                                    >
                                        <DropdownMenuTrigger asChild>
                                            <button
                                                aria-pressed={personaMode}
                                                className={
                                                    personaMode
                                                        ? 'h-7 rounded-md bg-background px-2.5 text-xs font-medium text-foreground shadow-xs'
                                                        : 'h-7 rounded-md px-2.5 text-xs text-muted-foreground hover:text-foreground'
                                                }
                                                ref={personaTriggerRef}
                                                type="button"
                                            >
                                                Persona
                                            </button>
                                        </DropdownMenuTrigger>
                                        <DropdownMenuContent
                                            align="start"
                                            className="max-h-72 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto p-1"
                                            onEscapeKeyDown={() => {
                                                restorePersonaFocusRef.current =
                                                    !personaSelectorTriggeredByShortcutRef.current;
                                            }}
                                            onCloseAutoFocus={(event) => {
                                                if (!restorePersonaFocusRef.current) {
                                                    event.preventDefault();
                                                }
                                                restorePersonaFocusRef.current = false;
                                            }}
                                        >
                                            <DropdownMenuRadioGroup
                                                onValueChange={handlePersonaValueChange}
                                                value={selectedPersonaValue}
                                            >
                                                {personaOptions.length === 0 && !showAddPersona ? (
                                                    <DropdownMenuRadioItem disabled value="__empty__">
                                                        No personas available
                                                    </DropdownMenuRadioItem>
                                                ) : null}
                                                {personaOptions.map((persona) => {
                                                    return (
                                                        <DropdownMenuRadioItem
                                                            className="rounded-md focus:bg-transparent focus:underline"
                                                            key={persona.id}
                                                            value={persona.id}
                                                        >
                                                            <span className="min-w-0 truncate">{persona.name}</span>
                                                        </DropdownMenuRadioItem>
                                                    );
                                                })}
                                            </DropdownMenuRadioGroup>
                                            {showAddPersona && (
                                                <div className="space-y-2 px-2 py-4 text-center text-sm">
                                                    <p>No personas available.</p>
                                                    <DropdownMenuItem
                                                        asChild
                                                        className="mx-auto w-fit rounded-md border px-3 py-1.5 font-medium"
                                                    >
                                                        <Link href="/settings/persona">Add persona</Link>
                                                    </DropdownMenuItem>
                                                </div>
                                            )}
                                        </DropdownMenuContent>
                                    </DropdownMenu>
                                </>
                            ) : null}
                        </div>
                        {(effectiveRuntime === 'agent' &&
                            (!hideAgentControls || personaIntelligence?.startsWith('agent:'))) ||
                        (effectiveRuntime === 'model' && showTaskWorkspace) ? (
                            <WorkspaceSelector
                                aria-label={effectiveRuntime === 'agent' ? 'Agent workspace' : 'Task workspace'}
                                className="h-8 max-w-[min(100%,12rem)] text-xs"
                                disabled={status === 'submitted' || status === 'streaming'}
                                locked={isWorkspaceLocked}
                                lockedReason="Workspace is locked while agent execution is in progress."
                                onChange={onWorkspaceChange}
                                placeholder={effectiveAgent?.defaultCwd ? 'Default Workspace' : 'Select Workspace'}
                                value={
                                    activeWorkspaceId || chat.workspaceId || effectiveAgent?.defaultWorkspaceId || null
                                }
                            />
                        ) : null}
                        {mcpSelector}
                        {!hideWebSearchControls ? (
                            <Select
                                onOpenChange={setWebSearchSelectorOpen}
                                onValueChange={handleWebSearchValueChange}
                                open={webSearchSelectorOpen}
                                value={selectedWebSearchValue}
                            >
                                <SelectTrigger aria-label="Web search" className="w-max max-w-full">
                                    <SelectValue placeholder="Web Search" />
                                </SelectTrigger>
                                <SelectContent>
                                    {webSearchOptions.map((option) => {
                                        return (
                                            <SelectItem disabled={option.disabled} key={option.id} value={option.id}>
                                                <div className="flex flex-col">
                                                    <span>{option.label}</span>
                                                    <span className="text-xs text-muted-foreground">
                                                        {option.label}
                                                    </span>
                                                </div>
                                            </SelectItem>
                                        );
                                    })}
                                </SelectContent>
                            </Select>
                        ) : null}
                        {hideAgentControls && hasPersonaOptions ? (
                            <DropdownMenu
                                modal={false}
                                onOpenChange={handlePersonaSelectorOpenChange}
                                open={personaSelectorOpen}
                            >
                                <DropdownMenuTrigger asChild>
                                    <button
                                        aria-label="Persona"
                                        className="inline-flex h-8 max-w-[min(100%,10rem)] items-center justify-center rounded-md px-2 text-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] outline-none"
                                        ref={personaTriggerRef}
                                        type="button"
                                    >
                                        <span
                                            aria-hidden
                                            className={
                                                selectedPersonaValue === PERSONA_NONE_VALUE
                                                    ? 'font-mono'
                                                    : 'max-w-full truncate'
                                            }
                                        >
                                            {selectedPersonaLabel}
                                        </span>
                                        <span className="sr-only">Persona</span>
                                    </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                    align="start"
                                    className="max-h-72 w-72 max-w-[calc(100vw-2rem)] overflow-y-auto p-1"
                                >
                                    <DropdownMenuRadioGroup
                                        onValueChange={handlePersonaValueChange}
                                        value={selectedPersonaValue}
                                    >
                                        <DropdownMenuRadioItem
                                            className="rounded-md focus:bg-transparent focus:underline"
                                            value={PERSONA_NONE_VALUE}
                                        >
                                            None
                                        </DropdownMenuRadioItem>
                                        {personaOptions.map((persona) => {
                                            return (
                                                <DropdownMenuRadioItem
                                                    className="rounded-md focus:bg-transparent focus:underline"
                                                    key={persona.id}
                                                    value={persona.id}
                                                >
                                                    <span className="min-w-0 truncate">{persona.name}</span>
                                                </DropdownMenuRadioItem>
                                            );
                                        })}
                                    </DropdownMenuRadioGroup>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        ) : null}
                    </div>

                    {/* Right actions toolbar */}
                    <div className="ml-auto flex min-w-0 max-w-full items-center gap-2">
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    hidden={true}
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-muted-foreground hover:text-foreground cursor-pointer rounded-lg"
                                    aria-label="Parameters"
                                >
                                    <SlidersHorizontal className="h-4 w-4" />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                                <p>Parameters</p>
                            </TooltipContent>
                        </Tooltip>

                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    hidden={true}
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-muted-foreground hover:text-foreground cursor-pointer rounded-lg"
                                    aria-label="Knowledge base"
                                >
                                    <BookOpen className="h-4 w-4" />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                                <p>Knowledge base</p>
                            </TooltipContent>
                        </Tooltip>

                        <span
                            className="min-w-0 max-w-32 truncate text-xs text-muted-foreground"
                            title={selectedChoiceLabel}
                        >
                            {selectedChoiceLabel}
                        </span>

                        <InputGroupButton
                            className="shrink-0"
                            aria-label={status === 'submitted' || status === 'streaming' ? 'Stop' : 'Submit'}
                            type={status === 'submitted' || status === 'streaming' ? 'button' : 'submit'}
                            onClick={status === 'submitted' || status === 'streaming' ? stop : undefined}
                            size="icon-sm"
                            variant="default"
                            disabled={
                                !taskCommand.test(input.trim()) &&
                                ((effectiveRuntime === 'model' && !personaIntelligence && !chat.selectedModelId) ||
                                    (effectiveRuntime === 'agent' &&
                                        (!effectiveAgent ||
                                            !effectiveAgent.enabled ||
                                            (!activeWorkspaceId &&
                                                !chat.workspaceId &&
                                                !effectiveAgent?.defaultWorkspaceId &&
                                                !agentCwd.trim() &&
                                                !effectiveAgent?.defaultCwd))) ||
                                    (!input && status !== 'submitted' && status !== 'streaming'))
                            }
                        >
                            {status === 'submitted' ? (
                                <Spinner />
                            ) : status === 'streaming' ? (
                                <Square aria-hidden="true" />
                            ) : (
                                <ArrowUp aria-hidden="true" />
                            )}
                        </InputGroupButton>
                    </div>
                </InputGroupAddon>
            </InputGroup>
        </form>
    );
}
