'use client';

/**
 * Shared model and ACP agent selection control reused across Chat, Tasks, and Persona forms.
 *
 * Owns the segmented Model/Agent trigger styling, searchable `<Popover>` + `<Command>` lists,
 * optional provider reasoning effort slider, and optional ACP agent model/effort panel.
 * Delegates persistence, validation, and option discovery queries to feature callers.
 */
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { formatAgentIdentifier, formatModelIdentifier, getIntelligenceLabel } from '@/lib/intelligence';
import { cn } from '@/lib/utils';
import type { AcpAgentView, AcpThoughtOption, ProviderWithModels } from 'core/dto';
import type { ReasoningEffort } from 'core/reasoningEffort';
import { ArrowLeft, CheckIcon, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';

/** Shared container styling for the segmented Model/Agent control bar. */
export const intelligenceSelectorGroupClass =
    'inline-flex max-w-full flex-wrap items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5';

export interface IntelligenceReasoningConfig {
    modelLabel: string;
    efforts: readonly ReasoningEffort[];
    selected: ReasoningEffort | null;
    defaultLabel?: string;
    onChange: (effort: ReasoningEffort | null) => void;
}

export interface IntelligenceAgentOptionsConfig {
    agentSelected?: boolean;
    needsWorkspace?: boolean;
    disabledMessage?: string;
    workspaceControl?: ReactNode;
    option?: AcpThoughtOption;
    value?: string;
    modelOption?: AcpThoughtOption;
    modelValue?: string;
    modelLoading?: boolean;
    modelError?: boolean;
    allowDefault?: boolean;
    defaultLabel?: string;
    savedModelUnavailable?: boolean;
    savedEffortUnavailable?: boolean;
    onModelChange: (value: string) => void;
    loading: boolean;
    error: boolean;
    onOpenChange?: (open: boolean) => void;
    onChange: (value: string) => void;
    onChoosingAgentChange?: (choosing: boolean) => void;
}

export interface IntelligenceSelectorProps {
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
    agentThought?: IntelligenceAgentOptionsConfig;
    reasoning?: IntelligenceReasoningConfig;
    /** Omit the outer pill wrapper when embedded inside a shared toolbar group (such as chat). */
    embedded?: boolean;
    className?: string;
    groupLabel?: string;
    side?: 'top' | 'bottom' | 'left' | 'right';
}

interface EffortOptionItem {
    value: string;
    name: string;
}

/**
 * Returns the segmented trigger button classes for active or inactive state.
 *
 * Shared by both the Model and Agent triggers so visual states stay consistent.
 */
function getTriggerButtonClass(selected: boolean): string {
    return selected
        ? 'h-7 rounded-md bg-background px-2.5 text-xs font-medium text-foreground shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        : 'h-7 rounded-md px-2.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
}

/**
 * Renders the shared range slider for both provider reasoning effort and ACP agent effort.
 *
 * Uses a caller-supplied unique `id` so multiple mounted selectors never collide.
 * When `defaultLabel` is provided, index `0` represents clearing back to the default (`''`).
 */
function EffortRangeControl({
    id,
    label,
    options,
    value,
    onChange,
    defaultLabel,
    unavailableLabel,
    capitalizeValue = false,
    showEndpoints = false,
}: {
    id: string;
    label: string;
    options: readonly EffortOptionItem[];
    value: string | null | undefined;
    onChange: (nextValue: string) => void;
    defaultLabel?: string;
    unavailableLabel?: string;
    capitalizeValue?: boolean;
    showEndpoints?: boolean;
}) {
    const hasDefaultSlot = Boolean(defaultLabel);
    const matchedIndex = options.findIndex((item) => {
        return item.value === value;
    });
    const isUnknownSavedValue = Boolean(value && matchedIndex === -1);
    const sliderIndex = hasDefaultSlot ? (matchedIndex >= 0 ? matchedIndex + 1 : 0) : Math.max(0, matchedIndex);
    const maxIndex = hasDefaultSlot ? options.length : Math.max(0, options.length - 1);
    const displayValue = isUnknownSavedValue
        ? (unavailableLabel ?? value ?? '')
        : matchedIndex >= 0
          ? options[matchedIndex].name
          : (defaultLabel ?? value ?? '');

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 text-sm">
                <label htmlFor={id}>{label}</label>
                <span className={cn('truncate text-muted-foreground', capitalizeValue && 'capitalize')}>
                    {displayValue}
                </span>
            </div>
            <input
                id={id}
                type="range"
                min={0}
                max={maxIndex}
                step={1}
                value={sliderIndex}
                aria-valuetext={displayValue}
                onChange={(event) => {
                    const index = Number(event.target.value);
                    if (hasDefaultSlot) {
                        onChange(index === 0 ? '' : (options[index - 1]?.value ?? ''));
                        return;
                    }
                    const item = options[index];
                    if (item) onChange(item.value);
                }}
                className="w-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {showEndpoints && defaultLabel ? (
                <div className="flex justify-between text-xs text-muted-foreground">
                    <span>{defaultLabel}</span>
                    <span>High</span>
                </div>
            ) : null}
        </div>
    );
}

/**
 * Renders the searchable provider/model `<Command>` list used in every Model popover.
 *
 * Includes an optional Back button when nested under the model settings summary,
 * and links to provider settings when `showAddProvider` is enabled and none exist.
 */
function ModelCommandList({
    providers,
    value,
    showAddProvider,
    showBack,
    onBack,
    onSelectModel,
    onClose,
}: {
    providers: ProviderWithModels[];
    value: string | null;
    showAddProvider: boolean;
    showBack: boolean;
    onBack: () => void;
    onSelectModel: (id: string) => void;
    onClose: () => void;
}) {
    return (
        <Command>
            {showBack && (
                <button
                    type="button"
                    className="flex items-center gap-2 px-3 pt-3 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={onBack}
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
                                onClick={onClose}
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
                                const id = formatModelIdentifier(provider.name, model.modelId);
                                return (
                                    <CommandItem
                                        key={model.modelId}
                                        value={`${provider.name} ${model.name} ${model.modelId}`}
                                        className="rounded-md [&>svg:last-child]:hidden"
                                        onSelect={() => {
                                            onSelectModel(id);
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
    );
}

/**
 * Renders the searchable ACP agent `<Command>` list used in every Agent popover.
 *
 * Replaces the former `<DropdownMenu>` branch so Chat, Tasks, and Persona share
 * identical search, empty-state, disabled, and selection behavior.
 */
function AgentCommandList({
    agents,
    value,
    showAddAgent,
    showBack,
    onBack,
    onSelectAgent,
    onClose,
}: {
    agents: AcpAgentView[];
    value: string | null;
    showAddAgent: boolean;
    showBack: boolean;
    onBack: () => void;
    onSelectAgent: (id: string) => void;
    onClose: () => void;
}) {
    return (
        <Command>
            {showBack && (
                <button
                    type="button"
                    className="flex items-center gap-2 px-3 pt-3 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={onBack}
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
                                onClick={onClose}
                            >
                                Add agent
                            </Link>
                        </div>
                    ) : (
                        'No agents found.'
                    )}
                </CommandEmpty>
                {agents.map((agent) => {
                    const id = formatAgentIdentifier(agent.id);
                    return (
                        <CommandItem
                            key={agent.id}
                            value={agent.name}
                            className="mx-1 rounded-md [&>svg:last-child]:hidden"
                            disabled={!agent.enabled}
                            onSelect={() => {
                                onSelectAgent(id);
                            }}
                        >
                            <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                            {value === id && <CheckIcon className="ml-auto size-4" />}
                        </CommandItem>
                    );
                })}
            </CommandList>
        </Command>
    );
}

/**
 * Renders the Model popover summary panel with drill-down button and optional effort slider.
 *
 * Used by callers that support provider reasoning effort (Chat and Persona).
 */
function ModelSettingsPanel({
    reasoning,
    effortInputId,
    onChooseModel,
}: {
    reasoning: IntelligenceReasoningConfig;
    effortInputId: string;
    onChooseModel: () => void;
}) {
    const defaultLabel = reasoning.defaultLabel ?? 'Default';
    const label = reasoning.modelLabel || 'Select model';
    return (
        <div className="space-y-4 p-4">
            <button
                type="button"
                aria-label={`Change model, ${label}`}
                className="flex w-full items-center justify-between gap-3 rounded-md text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={onChooseModel}
            >
                <span>Model</span>
                <span className="ml-auto truncate text-muted-foreground">{label}</span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </button>
            {reasoning.efforts.length > 0 && (
                <EffortRangeControl
                    id={effortInputId}
                    label="Effort"
                    options={reasoning.efforts.map((effort) => {
                        return { value: effort, name: effort };
                    })}
                    value={reasoning.selected}
                    defaultLabel={defaultLabel}
                    capitalizeValue
                    showEndpoints
                    onChange={(nextValue) => {
                        const nextEffort =
                            reasoning.efforts.find((effort) => {
                                return effort === nextValue;
                            }) ?? null;
                        reasoning.onChange(nextEffort);
                    }}
                />
            )}
        </div>
    );
}

/**
 * Renders the Agent popover summary panel with agent picker row, optional workspace slot,
 * agent session model `<select>`, and agent effort slider.
 *
 * Supports both live chat sessions (no default clearing) and saved persona defaults
 * (`allowDefault`, unavailable saved fallback values, and disabled-agent explanations).
 */
function AgentOptionsPanel({
    agentLabel,
    hasSelectedAgent,
    agentThought,
    modelSelectId,
    effortInputId,
    onChooseAgent,
}: {
    agentLabel: string;
    hasSelectedAgent: boolean;
    agentThought: IntelligenceAgentOptionsConfig;
    modelSelectId: string;
    effortInputId: string;
    onChooseAgent: () => void;
}) {
    const allowDefault = Boolean(agentThought.allowDefault);
    const defaultLabel = agentThought.defaultLabel ?? 'Agent default';
    const modelLoading = agentThought.modelLoading ?? agentThought.loading;
    const modelError = agentThought.modelError ?? agentThought.error;
    const modelOptions = agentThought.modelOption?.options ?? [];
    const hasAgentModels = modelOptions.length > 0;
    const effortOptions = agentThought.option?.options ?? [];
    const hasEffortOptions = effortOptions.length > 0;
    const savedModelMissing = Boolean(
        agentThought.modelValue &&
            !modelOptions.some((option) => {
                return option.value === agentThought.modelValue;
            }),
    );
    const savedEffortMissing = Boolean(
        agentThought.value &&
            !effortOptions.some((option) => {
                return option.value === agentThought.value;
            }),
    );
    const showModelSelect =
        !agentThought.disabledMessage &&
        ((!agentThought.needsWorkspace && hasAgentModels) || Boolean(allowDefault && agentThought.modelValue));
    const showEffortBlock =
        !agentThought.disabledMessage &&
        (!agentThought.needsWorkspace || Boolean(allowDefault && agentThought.value)) &&
        (Boolean(allowDefault && agentThought.value) ||
            (!(modelLoading && !hasAgentModels) &&
                !(modelError && !hasAgentModels) &&
                (!hasAgentModels || Boolean(agentThought.modelValue) || allowDefault)));
    const savedEffortLabel = agentThought.value
        ? `${agentThought.value}${agentThought.savedEffortUnavailable ? ' (unavailable)' : ''}`
        : '';

    return (
        <div className="space-y-4 p-4">
            <button
                type="button"
                aria-label={`Change agent, ${agentLabel || 'Select agent'}`}
                className="flex w-full items-center justify-between gap-3 rounded-md text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={onChooseAgent}
            >
                <span>Agent</span>
                <span className="ml-auto truncate text-muted-foreground">{agentLabel || 'Select agent'}</span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </button>
            {hasSelectedAgent ? (
                <>
                    {agentThought.disabledMessage ? (
                        <p className="text-xs text-muted-foreground">{agentThought.disabledMessage}</p>
                    ) : null}
                    {!agentThought.disabledMessage && agentThought.workspaceControl ? (
                        <div className="space-y-2">{agentThought.workspaceControl}</div>
                    ) : null}
                    {!agentThought.disabledMessage ? (
                        showModelSelect ? (
                            <div className="flex items-center justify-between gap-3 text-sm">
                                <label htmlFor={modelSelectId}>Model</label>
                                <select
                                    id={modelSelectId}
                                    className="min-w-0 max-w-44 rounded-md border border-input bg-background px-2 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    value={agentThought.modelValue ?? ''}
                                    onChange={(event) => {
                                        agentThought.onModelChange(event.target.value);
                                    }}
                                >
                                    {allowDefault ? (
                                        <option value="">{defaultLabel}</option>
                                    ) : (
                                        !agentThought.modelValue && (
                                            <option value="" disabled>
                                                Select model
                                            </option>
                                        )
                                    )}
                                    {agentThought.modelValue && savedModelMissing && (
                                        <option value={agentThought.modelValue}>
                                            {agentThought.modelValue}
                                            {agentThought.savedModelUnavailable ? ' (unavailable)' : ''}
                                        </option>
                                    )}
                                    {modelOptions.map((option) => {
                                        return (
                                            <option key={option.value} value={option.value}>
                                                {option.name}
                                            </option>
                                        );
                                    })}
                                </select>
                            </div>
                        ) : agentThought.needsWorkspace ? (
                            <div className="flex justify-between gap-3 text-sm">
                                <span>Model</span>
                                <span className="text-muted-foreground">Select workspace</span>
                            </div>
                        ) : modelLoading ? (
                            <div className="flex justify-between gap-3 text-sm">
                                <span>Model</span>
                                <span className="text-muted-foreground">Loading…</span>
                            </div>
                        ) : modelError ? (
                            <div className="flex justify-between gap-3 text-sm">
                                <span>Model</span>
                                <span className="text-muted-foreground">Unavailable</span>
                            </div>
                        ) : allowDefault ? (
                            <div className="flex justify-between gap-3 text-sm">
                                <span>Model</span>
                                <span className="text-muted-foreground">{defaultLabel}</span>
                            </div>
                        ) : null
                    ) : null}
                    {showEffortBlock ? (
                        agentThought.loading && !hasEffortOptions && !(allowDefault && agentThought.value) ? (
                            <div className="flex justify-between gap-3 text-sm">
                                <span>Effort</span>
                                <span className="text-muted-foreground">Loading…</span>
                            </div>
                        ) : agentThought.error && !hasEffortOptions && !(allowDefault && agentThought.value) ? (
                            <div className="flex justify-between gap-3 text-sm">
                                <span>Effort</span>
                                <span className="text-muted-foreground">Unavailable</span>
                            </div>
                        ) : hasEffortOptions ? (
                            <div className="space-y-2">
                                <EffortRangeControl
                                    id={effortInputId}
                                    label="Effort"
                                    options={effortOptions}
                                    value={agentThought.value}
                                    defaultLabel={allowDefault ? defaultLabel : undefined}
                                    unavailableLabel={savedEffortMissing ? savedEffortLabel : undefined}
                                    onChange={agentThought.onChange}
                                />
                                {allowDefault && savedEffortMissing && agentThought.value ? (
                                    <button
                                        type="button"
                                        className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        onClick={() => {
                                            agentThought.onChange('');
                                        }}
                                    >
                                        Reset to {defaultLabel.toLowerCase()}
                                    </button>
                                ) : null}
                            </div>
                        ) : allowDefault && agentThought.value ? (
                            <div className="space-y-1.5 text-sm">
                                <div className="flex justify-between gap-3">
                                    <span>Effort</span>
                                    <span className="truncate text-muted-foreground">{savedEffortLabel}</span>
                                </div>
                                <button
                                    type="button"
                                    className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    onClick={() => {
                                        agentThought.onChange('');
                                    }}
                                >
                                    Reset to {defaultLabel.toLowerCase()}
                                </button>
                            </div>
                        ) : (
                            <div className="flex justify-between gap-3 text-sm">
                                <span>Effort</span>
                                <span className="text-muted-foreground">{defaultLabel}</span>
                            </div>
                        )
                    ) : null}
                </>
            ) : null}
        </div>
    );
}

/**
 * Renders the unified Model and Agent selector control used across Chat, Tasks, and Persona.
 *
 * Always uses searchable `<Popover>` + `<Command>` lists for both Model and Agent.
 * Callers that support effort or agent session options pass `reasoning` and/or `agentThought`
 * to enable the summary panel inside the corresponding popover.
 */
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
    embedded = false,
    className,
    groupLabel,
    side = 'top',
}: IntelligenceSelectorProps) {
    const idPrefix = useId();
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
    const resolvedAgentLabel =
        agentLabel ??
        (isAgent ? getIntelligenceLabel(value, providers, agents, { fallback: 'Select agent' }) : 'Select agent');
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

    const showModelSettings = Boolean(reasoning && !choosingModel && !(showAddProvider && providers.length === 0));
    const showAgentSettings = Boolean(agentThought && !choosingAgent && hasSelectedAgent);

    const content = (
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
                        className={getTriggerButtonClass(isModelSelected)}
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
                    side={side}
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
                    {showModelSettings && reasoning ? (
                        <ModelSettingsPanel
                            reasoning={reasoning}
                            effortInputId={`${idPrefix}-reasoning-effort`}
                            onChooseModel={() => {
                                setChoosingModel(true);
                            }}
                        />
                    ) : (
                        <ModelCommandList
                            providers={providers}
                            value={value}
                            showAddProvider={showAddProvider}
                            showBack={Boolean(reasoning && !(showAddProvider && providers.length === 0))}
                            onBack={() => {
                                setChoosingModel(false);
                            }}
                            onSelectModel={(id) => {
                                onChange(id);
                                if (reasoning) setChoosingModel(false);
                                else setModelOpen(false);
                            }}
                            onClose={() => {
                                setModelOpen(false);
                            }}
                        />
                    )}
                </PopoverContent>
            </Popover>
            {!hideAgents && (
                <Popover
                    open={resolvedAgentOpen}
                    onOpenChange={(open) => {
                        setAgentOpen(open);
                        updateChoosingAgent(Boolean(open && agentThought && !hasSelectedAgent));
                    }}
                >
                    <PopoverTrigger asChild>
                        <button
                            type="button"
                            aria-pressed={isAgentSelected}
                            className={getTriggerButtonClass(isAgentSelected)}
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
                        side={side}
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
                        {showAgentSettings && agentThought ? (
                            <AgentOptionsPanel
                                agentLabel={resolvedAgentLabel}
                                hasSelectedAgent={hasSelectedAgent}
                                agentThought={agentThought}
                                modelSelectId={`${idPrefix}-agent-model`}
                                effortInputId={`${idPrefix}-agent-effort`}
                                onChooseAgent={() => {
                                    updateChoosingAgent(true);
                                }}
                            />
                        ) : (
                            <AgentCommandList
                                agents={agents}
                                value={value}
                                showAddAgent={showAddAgent}
                                showBack={Boolean(agentThought && hasSelectedAgent)}
                                onBack={() => {
                                    updateChoosingAgent(false);
                                }}
                                onSelectAgent={(id) => {
                                    onChange(id);
                                    if (agentThought) updateChoosingAgent(false);
                                    else setAgentOpen(false);
                                }}
                                onClose={() => {
                                    setAgentOpen(false);
                                }}
                            />
                        )}
                    </PopoverContent>
                </Popover>
            )}
        </>
    );

    if (embedded) return content;

    return (
        <div className={cn(intelligenceSelectorGroupClass, className)} aria-label={groupLabel}>
            {content}
        </div>
    );
}
