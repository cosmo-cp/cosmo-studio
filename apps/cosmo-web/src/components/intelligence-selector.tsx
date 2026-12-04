'use client';

import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { AcpAgentView, AcpThoughtOption, ProviderWithModels } from 'core/dto';
import type { ReasoningEffort } from 'core/reasoningEffort';
import { ArrowLeft, CheckIcon, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

// Offers the same configured intelligence choices wherever a model or agent is selected.
export function IntelligenceSelector({
    providers,
    agents,
    value,
    onChange,
    onActivate,
    activeRuntime,
    hideAgents = false,
    showAddProvider = false,
    showAddAgent = false,
    modelOpen,
    onModelOpenChange,
    agentOpen,
    onAgentOpenChange,
    reasoning,
    agentLabel,
    agentThought,
}: {
    providers: ProviderWithModels[];
    agents: AcpAgentView[];
    value: string | null;
    onChange: (value: string) => void;
    onActivate?: (runtime: 'model' | 'agent') => void;
    activeRuntime?: 'model' | 'agent' | null;
    hideAgents?: boolean;
    showAddProvider?: boolean;
    showAddAgent?: boolean;
    modelOpen?: boolean;
    onModelOpenChange?: (open: boolean) => void;
    agentOpen?: boolean;
    onAgentOpenChange?: (open: boolean) => void;
    agentLabel?: string;
    agentThought?: {
        agentSelected?: boolean;
        needsWorkspace?: boolean;
        option?: AcpThoughtOption;
        value?: string;
        modelOption?: AcpThoughtOption;
        modelValue?: string;
        onModelChange: (value: string) => void;
        loading: boolean;
        error: boolean;
        onOpenChange: (open: boolean) => void;
        onChange: (value: string) => void;
        onChoosingAgentChange?: (choosing: boolean) => void;
    };
    reasoning?: {
        modelLabel: string;
        efforts: readonly ReasoningEffort[];
        selected: ReasoningEffort | null;
        onChange: (effort: ReasoningEffort | null) => void;
    };
}) {
    const [internalModelOpen, setInternalModelOpen] = useState(false);
    const [choosingModel, setChoosingModel] = useState(false);
    const [internalAgentOpen, setInternalAgentOpen] = useState(false);
    const [choosingAgent, setChoosingAgent] = useState(false);
    const restoreModelFocusRef = useRef(false);
    const restoreAgentFocusRef = useRef(false);
    const resolvedModelOpen = modelOpen ?? internalModelOpen;
    const setModelOpen = onModelOpenChange ?? setInternalModelOpen;
    const resolvedAgentOpen = agentOpen ?? internalAgentOpen;
    const onAgentThoughtOpenChange = agentThought?.onOpenChange;
    const setAgentOpen = useCallback(
        (open: boolean) => {
            onAgentOpenChange?.(open);
            setInternalAgentOpen(open);
            onAgentThoughtOpenChange?.(open);
        },
        [onAgentOpenChange, onAgentThoughtOpenChange],
    );
    const isAgent = value?.startsWith('agent:') ?? false;
    const resolvedRuntime = activeRuntime !== undefined ? activeRuntime : value ? (isAgent ? 'agent' : 'model') : null;
    const isModelSelected = resolvedRuntime === 'model';
    const isAgentSelected = resolvedRuntime === 'agent';
    const hasSelectedAgent = agentThought?.agentSelected ?? isAgent;
    const hasAgentModels = Boolean(agentThought?.modelOption && agentThought.modelOption.options.length > 0);
    const onChoosingAgentChange = agentThought?.onChoosingAgentChange;
    const updateChoosingAgent = useCallback(
        (next: boolean) => {
            setChoosingAgent(next);
            onChoosingAgentChange?.(next);
        },
        [onChoosingAgentChange],
    );

    // Reset sub-views whenever a popover closes, including programmatic closes when switching modes.
    useEffect(() => {
        if (!resolvedModelOpen) {
            setChoosingModel(false);
        }
    }, [resolvedModelOpen]);

    useEffect(() => {
        if (!resolvedAgentOpen) {
            updateChoosingAgent(false);
        }
    }, [resolvedAgentOpen, updateChoosingAgent]);

    const buttonClass = (selected: boolean) => {
        return selected
            ? 'h-7 rounded-md bg-background px-2.5 text-xs font-medium text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            : 'h-7 rounded-md px-2.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
    };
    return (
        <>
            <Popover
                open={resolvedModelOpen}
                onOpenChange={(open) => {
                    if (!open) setChoosingModel(false);
                    setModelOpen(open);
                }}
            >
                <PopoverTrigger asChild>
                    <button
                        type="button"
                        aria-pressed={isModelSelected}
                        className={buttonClass(isModelSelected)}
                        onClick={() => {
                            setAgentOpen(false);
                            return onActivate?.('model');
                        }}
                    >
                        Model
                    </button>
                </PopoverTrigger>
                <PopoverContent
                    align="start"
                    side="top"
                    sideOffset={8}
                    onEscapeKeyDown={() => {
                        restoreModelFocusRef.current = true;
                    }}
                    onCloseAutoFocus={(event) => {
                        if (!restoreModelFocusRef.current) {
                            event.preventDefault();
                        }
                        restoreModelFocusRef.current = false;
                    }}
                    className="w-72 overflow-hidden rounded-xl border bg-popover p-0 text-popover-foreground shadow-xl"
                >
                    {reasoning && !choosingModel && !(showAddProvider && providers.length === 0) ? (
                        <div className="space-y-4 p-4">
                            <button
                                type="button"
                                aria-label={`Change model, ${reasoning.modelLabel || 'Select model'}`}
                                className="flex w-full items-center justify-between gap-3 rounded-md text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                onClick={() => {
                                    return setChoosingModel(true);
                                }}
                            >
                                <span>Model</span>
                                <span className="ml-auto truncate text-muted-foreground">
                                    {reasoning.modelLabel || 'Select model'}
                                </span>
                                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                            </button>
                            {reasoning.efforts.length > 0 && (
                                <div className="space-y-3">
                                    <div className="flex justify-between text-sm">
                                        <label htmlFor="chat-reasoning-effort">Effort</label>
                                        <span className="capitalize text-muted-foreground">
                                            {reasoning.selected ?? 'Default'}
                                        </span>
                                    </div>
                                    <input
                                        id="chat-reasoning-effort"
                                        aria-valuetext={reasoning.selected ?? 'Default'}
                                        type="range"
                                        min={0}
                                        max={reasoning.efforts.length}
                                        step={1}
                                        value={
                                            reasoning.selected ? reasoning.efforts.indexOf(reasoning.selected) + 1 : 0
                                        }
                                        onChange={(event) => {
                                            return reasoning.onChange(
                                                reasoning.efforts[Number(event.target.value) - 1] ?? null,
                                            );
                                        }}
                                        className="w-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    />
                                    <div className="flex justify-between text-xs text-muted-foreground">
                                        <span>Default</span>
                                        <span>High</span>
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <Command>
                            {reasoning && !(showAddProvider && providers.length === 0) && (
                                <button
                                    type="button"
                                    className="flex items-center gap-2 px-3 pt-3 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => {
                                        return setChoosingModel(false);
                                    }}
                                >
                                    <ArrowLeft className="size-4" /> Back
                                </button>
                            )}
                            <CommandInput placeholder="Search models..." />
                            <CommandList>
                                <CommandEmpty>
                                    {showAddProvider && providers.length === 0 ? (
                                        <div className="space-y-2">
                                            <p>No providers added yet.</p>
                                            <Link
                                                href="/settings/provider"
                                                className="inline-flex rounded-md border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                onClick={() => {
                                                    setModelOpen(false);
                                                }}
                                            >
                                                Add provider
                                            </Link>
                                        </div>
                                    ) : (
                                        'No models found.'
                                    )}
                                </CommandEmpty>
                                {providers.map((provider) => {
                                    return (
                                        <CommandGroup heading={provider.name} key={provider.name}>
                                            {provider.models.map((model) => {
                                                const id = `${provider.name}:${model.modelId}`;
                                                return (
                                                    <CommandItem
                                                        key={model.modelId}
                                                        value={`${provider.name} ${model.name} ${model.modelId}`}
                                                        className="rounded-md [&>svg:last-child]:hidden"
                                                        onSelect={() => {
                                                            onChange(id);
                                                            if (reasoning) setChoosingModel(false);
                                                            else setModelOpen(false);
                                                        }}
                                                    >
                                                        <span className="min-w-0 flex-1 truncate">{model.name}</span>
                                                        {value === id ? <CheckIcon className="ml-auto size-4" /> : null}
                                                    </CommandItem>
                                                );
                                            })}
                                        </CommandGroup>
                                    );
                                })}
                            </CommandList>
                        </Command>
                    )}
                </PopoverContent>
            </Popover>
            {!hideAgents && reasoning && (
                <Popover
                    open={resolvedAgentOpen}
                    onOpenChange={(open) => {
                        setAgentOpen(open);
                        updateChoosingAgent(open ? !hasSelectedAgent : false);
                    }}
                >
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            aria-pressed={isAgentSelected}
                            className={buttonClass(isAgentSelected)}
                            onClick={() => {
                                setModelOpen(false);
                                return onActivate?.('agent');
                            }}
                        >
                            Agent
                        </button>
                    </PopoverTrigger>
                    <PopoverContent
                        align="start"
                        side="top"
                        sideOffset={8}
                        onEscapeKeyDown={() => {
                            restoreAgentFocusRef.current = true;
                        }}
                        onCloseAutoFocus={(event) => {
                            if (!restoreAgentFocusRef.current) {
                                event.preventDefault();
                            }
                            restoreAgentFocusRef.current = false;
                        }}
                        className="w-72 overflow-hidden rounded-xl border bg-popover p-0 text-popover-foreground shadow-xl"
                    >
                        {choosingAgent || !hasSelectedAgent ? (
                            <Command>
                                {hasSelectedAgent && (
                                    <button
                                        type="button"
                                        className="flex items-center gap-2 px-3 pt-3 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        onClick={() => {
                                            return updateChoosingAgent(false);
                                        }}
                                    >
                                        <ArrowLeft className="size-4" /> Back
                                    </button>
                                )}
                                <CommandInput placeholder="Search agents..." />
                                <CommandList>
                                    <CommandEmpty>
                                        {showAddAgent && agents.length === 0 ? (
                                            <div className="space-y-2">
                                                <p>No agents added yet.</p>
                                                <Link
                                                    href="/settings/agents/"
                                                    className="inline-flex rounded-md border px-3 py-1.5 text-sm font-medium text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                    onClick={() => {
                                                        setAgentOpen(false);
                                                    }}
                                                >
                                                    Add agent
                                                </Link>
                                            </div>
                                        ) : (
                                            'No agents found.'
                                        )}
                                    </CommandEmpty>
                                    {agents.map((agent) => {
                                        return (
                                            <CommandItem
                                                key={agent.id}
                                                value={agent.name}
                                                className="mx-1 rounded-md [&>svg:last-child]:hidden"
                                                disabled={!agent.enabled}
                                                onSelect={() => {
                                                    onChange(`agent:${agent.id}`);
                                                    updateChoosingAgent(false);
                                                }}
                                            >
                                                <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                                                {value === `agent:${agent.id}` && (
                                                    <CheckIcon className="ml-auto size-4" />
                                                )}
                                            </CommandItem>
                                        );
                                    })}
                                </CommandList>
                            </Command>
                        ) : (
                            <div className="space-y-4 p-4">
                                <button
                                    type="button"
                                    aria-label={`Change agent, ${agentLabel || 'Select agent'}`}
                                    className="flex w-full items-center justify-between gap-3 rounded-md text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => {
                                        return updateChoosingAgent(true);
                                    }}
                                >
                                    <span>Agent</span>
                                    <span className="ml-auto truncate text-muted-foreground">
                                        {agentLabel || 'Select agent'}
                                    </span>
                                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                                </button>
                                {hasSelectedAgent ? (
                                    <>
                                        {agentThought?.needsWorkspace ? (
                                            <div className="flex justify-between gap-3 text-sm">
                                                <span>Model</span>
                                                <span className="text-muted-foreground">Select workspace</span>
                                            </div>
                                        ) : hasAgentModels ? (
                                            <div className="flex items-center justify-between gap-3 text-sm">
                                                <label htmlFor="agent-session-model">Model</label>
                                                <select
                                                    id="agent-session-model"
                                                    className="min-w-0 max-w-44 rounded-md border border-input bg-background px-2 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                    value={agentThought?.modelValue ?? ''}
                                                    onChange={(event) => {
                                                        return agentThought?.onModelChange(event.target.value);
                                                    }}
                                                >
                                                    {!agentThought?.modelValue && (
                                                        <option value="" disabled>
                                                            Select model
                                                        </option>
                                                    )}
                                                    {agentThought?.modelOption?.options.map((option) => {
                                                        return (
                                                            <option key={option.value} value={option.value}>
                                                                {option.name}
                                                            </option>
                                                        );
                                                    })}
                                                </select>
                                            </div>
                                        ) : agentThought?.loading ? (
                                            <div className="flex justify-between gap-3 text-sm">
                                                <span>Model</span>
                                                <span className="text-muted-foreground">Loading…</span>
                                            </div>
                                        ) : agentThought?.error ? (
                                            <div className="flex justify-between gap-3 text-sm">
                                                <span>Model</span>
                                                <span className="text-muted-foreground">Unavailable</span>
                                            </div>
                                        ) : null}
                                        {!agentThought?.needsWorkspace &&
                                            !(agentThought?.loading && !hasAgentModels) &&
                                            !(agentThought?.error && !hasAgentModels) &&
                                            (!hasAgentModels || Boolean(agentThought?.modelValue)) &&
                                            (agentThought?.loading ? (
                                                <div className="flex justify-between gap-3 text-sm">
                                                    <span>Effort</span>
                                                    <span className="text-muted-foreground">Loading…</span>
                                                </div>
                                            ) : agentThought?.error ? (
                                                <div className="flex justify-between gap-3 text-sm">
                                                    <span>Effort</span>
                                                    <span className="text-muted-foreground">Unavailable</span>
                                                </div>
                                            ) : agentThought?.option && agentThought.option.options.length > 0 ? (
                                                <div className="space-y-3">
                                                    <div className="flex justify-between gap-3 text-sm">
                                                        <label htmlFor="agent-thought-level">Effort</label>
                                                        <span className="text-muted-foreground">
                                                            {agentThought.option.options.find((item) => {
                                                                return item.value === agentThought.value;
                                                            })?.name ?? agentThought.value}
                                                        </span>
                                                    </div>
                                                    <input
                                                        id="agent-thought-level"
                                                        type="range"
                                                        min={0}
                                                        max={agentThought.option.options.length - 1}
                                                        step={1}
                                                        value={Math.max(
                                                            0,
                                                            agentThought.option.options.findIndex((item) => {
                                                                return item.value === agentThought.value;
                                                            }),
                                                        )}
                                                        aria-valuetext={
                                                            agentThought.option.options.find((item) => {
                                                                return item.value === agentThought.value;
                                                            })?.name ?? agentThought.value
                                                        }
                                                        onChange={(event) => {
                                                            const item =
                                                                agentThought.option?.options[
                                                                    Number(event.target.value)
                                                                ];
                                                            if (item) agentThought.onChange(item.value);
                                                        }}
                                                        className="w-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                    />
                                                </div>
                                            ) : (
                                                <div className="flex justify-between gap-3 text-sm">
                                                    <span>Effort</span>
                                                    <span className="text-muted-foreground">Agent default</span>
                                                </div>
                                            ))}
                                    </>
                                ) : null}
                            </div>
                        )}
                    </PopoverContent>
                </Popover>
            )}
            {!hideAgents && !reasoning && (
                <DropdownMenu
                    modal={false}
                    onOpenChange={(open) => {
                        if (open) setModelOpen(false);
                    }}
                >
                    <DropdownMenuTrigger asChild>
                        <button
                            type="button"
                            aria-pressed={isAgentSelected}
                            className={buttonClass(isAgentSelected)}
                            onClick={() => {
                                setModelOpen(false);
                                return onActivate?.('agent');
                            }}
                        >
                            Agent
                        </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                        {showAddAgent && agents.length === 0 && (
                            <DropdownMenuItem asChild>
                                <Link href="/settings/agents/">Add agent</Link>
                            </DropdownMenuItem>
                        )}
                        <DropdownMenuRadioGroup
                            value={isAgent ? value?.slice(6) : ''}
                            onValueChange={(id) => {
                                return onChange(`agent:${id}`);
                            }}
                        >
                            {agents.map((agent) => {
                                return (
                                    <DropdownMenuRadioItem disabled={!agent.enabled} key={agent.id} value={agent.id}>
                                        {agent.name}
                                    </DropdownMenuRadioItem>
                                );
                            })}
                        </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
        </>
    );
}
