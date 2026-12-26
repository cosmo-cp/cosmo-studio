'use client';

import { IntelligenceSelector } from '@/components/intelligence-selector';
import { WorkspaceSelector } from '@/components/workspace-selector';
import {
    getIntelligenceLabel,
    parseIntelligenceIdentifier,
    resolveAgentSelection,
    resolveModelSelection,
} from '@/lib/intelligence';
import { useGetProvidersQuery } from '@/features/providers/providers-api';
import { useAcpAgentOptionsQuery, useGetAcpAgentsQuery } from '@/features/acp-agents/acp-agents-api';
import { useGetMcpServersQuery } from '@/features/mcp-servers/mcp-servers-api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { usePersonaPageState } from '@/features/personas/use-persona-page-state';
import { useGetSkillsQuery } from '@/features/skills/skills-api';
import { cn } from '@/lib/utils';
import { Edit, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

export function PersonaList() {
    const {
        personas,
        isLoading,
        error,
        hasPersonas,
        isOpen,
        name,
        description,
        systemPrompt,
        modelIdentifier,
        reasoningEffort,
        agentModel,
        agentThoughtLevel,
        skills,
        toolAccessMode,
        allowedMcpServers,
        toggleMcpServer,
        errorMessage,
        isSaving,
        listError,
        isDeletingId,
        editingPersona,
        canSave,
        setIsOpen,
        setName,
        setDescription,
        setDetails,
        setSystemPrompt,
        setModelIdentifier,
        setReasoningEffort,
        setAgentModel,
        setAgentThoughtLevel,
        toggleSkill,
        setToolAccessMode,
        handleDialogOpenChange,
        openCreateDialog,
        editPersona,
        savePersonaDraft,
        deletePersonaById,
        getErrorMessage,
    } = usePersonaPageState();

    const [activeTab, setActiveTab] = useState('identity');
    const [discoveryWorkspaceId, setDiscoveryWorkspaceId] = useState<string | null>(null);

    const { data: providers = [] } = useGetProvidersQuery();
    const { data: agents = [] } = useGetAcpAgentsQuery();
    const { data: servers = [] } = useGetMcpServersQuery();
    const { data: availableSkills = [] } = useGetSkillsQuery();

    const parsedIntelligence = parseIntelligenceIdentifier(modelIdentifier);
    const isAgentSelected = parsedIntelligence?.kind === 'agent';
    const selectedAgentId = parsedIntelligence?.kind === 'agent' ? parsedIntelligence.agentId : null;
    const selectedAgent = resolveAgentSelection(agents, modelIdentifier);
    const hasAgentDefaultWorkspace = Boolean(selectedAgent?.defaultWorkspaceId || selectedAgent?.defaultCwd);
    const optionsWorkspaceId = discoveryWorkspaceId || selectedAgent?.defaultWorkspaceId || null;
    const optionsCwd = discoveryWorkspaceId ? null : selectedAgent?.defaultCwd || null;
    const agentNeedsWorkspace = Boolean(selectedAgent?.enabled && !optionsWorkspaceId && !optionsCwd);
    const canDiscoverAgent =
        isOpen &&
        activeTab === 'intelligence' &&
        Boolean(selectedAgent?.enabled) &&
        Boolean(optionsWorkspaceId || optionsCwd);
    const baseAgentOptionsInput =
        canDiscoverAgent && selectedAgentId
            ? { agentId: selectedAgentId, workspaceId: optionsWorkspaceId, cwd: optionsCwd }
            : null;
    const baseAgentOptionsQuery = useAcpAgentOptionsQuery(baseAgentOptionsInput, !canDiscoverAgent);
    const discoveredAgentModelOption = baseAgentOptionsQuery.data?.models[0];
    const isSavedAgentModelAvailable = Boolean(
        agentModel &&
            discoveredAgentModelOption &&
            agentModel.id === discoveredAgentModelOption.id &&
            discoveredAgentModelOption.options.some((option) => {
                return option.value === agentModel.value;
            }),
    );
    const needsModelThoughtsQuery = Boolean(
        canDiscoverAgent &&
            isSavedAgentModelAvailable &&
            agentModel &&
            discoveredAgentModelOption &&
            agentModel.value !== discoveredAgentModelOption.currentValue,
    );
    const modelThoughtsInput =
        needsModelThoughtsQuery && baseAgentOptionsInput && agentModel
            ? { ...baseAgentOptionsInput, agentModel: agentModel }
            : null;
    const modelThoughtsQuery = useAcpAgentOptionsQuery(modelThoughtsInput, !needsModelThoughtsQuery);
    const discoveredAgentThoughtOption = needsModelThoughtsQuery
        ? modelThoughtsQuery.data?.thoughts[0]
        : baseAgentOptionsQuery.data?.thoughts[0];
    const isLoadingAgentModels = baseAgentOptionsQuery.isLoading;
    const agentModelsError = Boolean(baseAgentOptionsQuery.error);
    const isLoadingAgentThoughts = needsModelThoughtsQuery
        ? modelThoughtsQuery.isLoading
        : baseAgentOptionsQuery.isLoading;
    const agentThoughtsError = needsModelThoughtsQuery
        ? Boolean(modelThoughtsQuery.error)
        : Boolean(baseAgentOptionsQuery.error);

    const selectedModel = isAgentSelected ? undefined : resolveModelSelection(providers, modelIdentifier);
    const efforts = selectedModel?.efforts ?? [];
    const savedThoughtUnavailable = Boolean(
        agentThoughtLevel &&
            discoveredAgentThoughtOption &&
            !discoveredAgentThoughtOption.options.some((option) => {
                return option.value === agentThoughtLevel.value;
            }),
    );
    const savedModelUnavailable = Boolean(agentModel && discoveredAgentModelOption && !isSavedAgentModelAvailable);
    const selectedEffort = !isAgentSelected
        ? (efforts.find((effort) => {
              return effort === reasoningEffort;
          }) ?? null)
        : null;
    const selectedSummaryDetails = isAgentSelected
        ? [agentModel?.value, agentThoughtLevel?.value].filter(Boolean).join(' · ')
        : (selectedEffort ?? '');

    const onDialogOpenChange = (open: boolean) => {
        if (!open) {
            setActiveTab('identity');
            setDiscoveryWorkspaceId(null);
        }
        handleDialogOpenChange(open);
    };

    /** Resolves stored intelligence identifiers to readable names in the list and editor. */
    const intelligenceLabel = (identifier: string | null) => {
        if (!identifier) return 'Chat default';
        if (parseIntelligenceIdentifier(identifier)?.kind === 'agent') {
            return getIntelligenceLabel(identifier, providers, agents, {
                unavailableAgentLabel: 'Unavailable agent',
            });
        }
        return identifier;
    };

    return (
        <>
            <section className="flex min-h-0 flex-1 flex-col gap-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                        <h2 className="text-lg font-medium">Personas</h2>
                        <p className="mt-1 text-xs text-muted-foreground">
                            Create and manage virtual teammates with distinct intelligence, skills, and tools.
                        </p>
                    </div>
                    <Button onClick={openCreateDialog} size="sm" className="self-start sm:self-auto">
                        <Plus className="h-4 w-4" />
                        <span>Add persona</span>
                    </Button>
                </div>
                {(listError ?? (error ? getErrorMessage(error) : null)) ? (
                    <p className="text-sm text-destructive" role="alert">
                        {listError ?? getErrorMessage(error)}
                    </p>
                ) : null}
                {isLoading && !hasPersonas ? (
                    <div className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
                        Loading personas...
                    </div>
                ) : hasPersonas ? (
                    <div className="rounded-md border">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-[180px]">Name</TableHead>
                                    <TableHead className="w-[180px]">Model</TableHead>
                                    <TableHead>Skills</TableHead>
                                    <TableHead className="w-[130px]">Tools</TableHead>
                                    <TableHead className="w-[100px] text-right">Actions</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {personas.map((persona) => {
                                    return (
                                        <TableRow key={persona.id ?? persona.name}>
                                            <TableCell className="font-medium">
                                                <span className="block truncate">{persona.name}</span>
                                            </TableCell>
                                            <TableCell className="font-mono text-xs text-muted-foreground">
                                                <span className="block">
                                                    {intelligenceLabel(persona.modelIdentifier)}
                                                </span>
                                                {persona.modelIdentifier?.startsWith('agent:') &&
                                                (persona.agentModel || persona.agentThoughtLevel) ? (
                                                    <span className="mt-0.5 block truncate text-[11px] opacity-80">
                                                        {[persona.agentModel?.value, persona.agentThoughtLevel?.value]
                                                            .filter(Boolean)
                                                            .join(' · ')}
                                                    </span>
                                                ) : null}
                                            </TableCell>
                                            <TableCell>
                                                {persona.skills && persona.skills.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1">
                                                        {persona.skills.map((skillName) => {
                                                            return (
                                                                <Badge
                                                                    key={skillName}
                                                                    variant="secondary"
                                                                    className="text-xs font-mono py-0"
                                                                >
                                                                    {skillName}
                                                                </Badge>
                                                            );
                                                        })}
                                                    </div>
                                                ) : (
                                                    <span className="text-xs text-muted-foreground">None</span>
                                                )}
                                            </TableCell>
                                            <TableCell>
                                                <Badge
                                                    variant={
                                                        persona.toolAccessMode === 'none' ? 'outline' : 'secondary'
                                                    }
                                                    className="text-xs"
                                                >
                                                    {persona.toolAccessMode === 'all'
                                                        ? 'All tools'
                                                        : persona.toolAccessMode === 'none'
                                                          ? 'No tools'
                                                          : 'Custom tools'}
                                                </Badge>
                                            </TableCell>
                                            <TableCell className="text-right">
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    onClick={() => {
                                                        return editPersona(persona);
                                                    }}
                                                    disabled={!persona.id}
                                                    aria-label={`Edit ${persona.name}`}
                                                >
                                                    <Edit className="h-4 w-4" />
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    onClick={() => {
                                                        return deletePersonaById(persona);
                                                    }}
                                                    disabled={!persona.id || isDeletingId === persona.id}
                                                    aria-label={`Delete ${persona.name}`}
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </Button>
                                            </TableCell>
                                        </TableRow>
                                    );
                                })}
                            </TableBody>
                        </Table>
                    </div>
                ) : (
                    <div className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
                        No personas yet. Create one to get started.
                    </div>
                )}
            </section>

            <Dialog open={isOpen} onOpenChange={onDialogOpenChange}>
                <DialogContent className="sm:max-w-[560px] h-[min(85dvh,680px)] flex flex-col">
                    <DialogHeader>
                        <DialogTitle>{editingPersona ? 'Edit Persona' : 'Add Persona'}</DialogTitle>
                        <DialogDescription>
                            {editingPersona
                                ? 'Update identity, intelligence, skills, and tools for this persona.'
                                : 'Configure a virtual persona with identity, model, skills, and tool access.'}
                        </DialogDescription>
                    </DialogHeader>

                    <Tabs value={activeTab} onValueChange={setActiveTab} className="min-h-0 flex-1 overflow-y-auto">
                        <TabsList className="grid grid-cols-4 w-full">
                            <TabsTrigger value="identity">Identity</TabsTrigger>
                            <TabsTrigger value="intelligence">Intelligence</TabsTrigger>
                            <TabsTrigger value="skills">Skills</TabsTrigger>
                            <TabsTrigger value="tools">Tools</TabsTrigger>
                        </TabsList>

                        {/* IDENTITY TAB */}
                        <TabsContent value="identity" className="space-y-4 pt-3">
                            <div className="grid gap-2">
                                <label className="text-sm font-medium" htmlFor="persona-name">
                                    Name
                                </label>
                                <Input
                                    id="persona-name"
                                    value={name}
                                    onChange={(event) => {
                                        return setName(event.target.value);
                                    }}
                                    placeholder="e.g. Lead Architect, Security Auditor"
                                    aria-invalid={Boolean(errorMessage)}
                                />
                            </div>
                            <div className="grid gap-2">
                                <label className="text-sm font-medium" htmlFor="persona-description">
                                    Description
                                </label>
                                <Input
                                    id="persona-description"
                                    value={description}
                                    onChange={(event) => {
                                        return setDescription(event.target.value);
                                    }}
                                    placeholder="Brief summary of duties and responsibilities"
                                />
                            </div>
                            <div className="grid gap-2">
                                <label className="text-sm font-medium" htmlFor="persona-system-prompt">
                                    System Prompt / Instructions (required)
                                </label>
                                <Textarea
                                    required
                                    id="persona-system-prompt"
                                    value={systemPrompt}
                                    onChange={(event) => {
                                        setSystemPrompt(event.target.value);
                                        setDetails(event.target.value);
                                    }}
                                    placeholder="Detailed behavioral directives and persona system instructions..."
                                    className="max-h-36 overflow-y-auto"
                                    rows={4}
                                />
                            </div>
                        </TabsContent>

                        {/* INTELLIGENCE TAB */}
                        <TabsContent value="intelligence" className="space-y-4 pt-3">
                            <div className="space-y-2">
                                <p className="text-sm font-medium">Model or agent (required)</p>
                                <div className="space-y-3 rounded-lg border bg-muted/20 p-3">
                                    <IntelligenceSelector
                                        providers={providers}
                                        agents={agents}
                                        value={modelIdentifier}
                                        groupLabel="Choose intelligence type"
                                        side="bottom"
                                        showAddProvider
                                        showAddAgent
                                        agentLabel={
                                            selectedAgent?.name ??
                                            (isAgentSelected ? 'Unavailable agent' : 'Select agent')
                                        }
                                        reasoning={{
                                            modelLabel:
                                                selectedModel?.label ??
                                                (modelIdentifier && !isAgentSelected
                                                    ? modelIdentifier
                                                    : 'Select model'),
                                            efforts: efforts,
                                            selected: selectedEffort,
                                            defaultLabel: 'Provider default',
                                            onChange: setReasoningEffort,
                                        }}
                                        agentThought={{
                                            agentSelected: isAgentSelected,
                                            needsWorkspace: agentNeedsWorkspace,
                                            disabledMessage:
                                                selectedAgent && !selectedAgent.enabled
                                                    ? 'Enable this agent to load available models and effort levels.'
                                                    : undefined,
                                            workspaceControl:
                                                selectedAgent && selectedAgent.enabled && !hasAgentDefaultWorkspace ? (
                                                    <div className="space-y-2">
                                                        <label className="text-sm font-medium">
                                                            Workspace for options
                                                        </label>
                                                        <div>
                                                            <WorkspaceSelector
                                                                aria-label="Workspace for agent options"
                                                                value={discoveryWorkspaceId}
                                                                onChange={setDiscoveryWorkspaceId}
                                                                allowNone
                                                                placeholder="Select workspace"
                                                                className="h-9 w-full justify-between"
                                                            />
                                                        </div>
                                                        {agentNeedsWorkspace && (
                                                            <p className="text-xs text-muted-foreground">
                                                                Select a workspace to discover this agent&apos;s models
                                                                and effort levels.
                                                            </p>
                                                        )}
                                                    </div>
                                                ) : undefined,
                                            modelOption: discoveredAgentModelOption,
                                            modelValue: agentModel?.value ?? '',
                                            modelLoading: isLoadingAgentModels,
                                            modelError: agentModelsError,
                                            option: discoveredAgentThoughtOption,
                                            value: agentThoughtLevel?.value ?? '',
                                            loading: isLoadingAgentThoughts,
                                            error: agentThoughtsError,
                                            allowDefault: true,
                                            defaultLabel: 'Agent default',
                                            savedModelUnavailable: savedModelUnavailable,
                                            savedEffortUnavailable: savedThoughtUnavailable,
                                            onModelChange: (nextValue) => {
                                                if (!nextValue) {
                                                    setAgentModel(null);
                                                    setAgentThoughtLevel(null);
                                                    return;
                                                }
                                                if (discoveredAgentModelOption) {
                                                    setAgentModel({
                                                        id: discoveredAgentModelOption.id,
                                                        value: nextValue,
                                                    });
                                                    setAgentThoughtLevel(null);
                                                }
                                            },
                                            onChange: (nextValue) => {
                                                if (!nextValue) {
                                                    setAgentThoughtLevel(null);
                                                    return;
                                                }
                                                if (discoveredAgentThoughtOption) {
                                                    setAgentThoughtLevel({
                                                        id: discoveredAgentThoughtOption.id,
                                                        value: nextValue,
                                                    });
                                                }
                                            },
                                        }}
                                        onChange={(value) => {
                                            setModelIdentifier(value);
                                            setReasoningEffort(null);
                                            if (value !== modelIdentifier) {
                                                setAgentModel(null);
                                                setAgentThoughtLevel(null);
                                                setDiscoveryWorkspaceId(null);
                                            }
                                        }}
                                    />
                                    <div className="min-w-0 space-y-1" aria-live="polite">
                                        <p className="text-xs text-muted-foreground">Selected intelligence</p>
                                        <p className="break-words text-sm font-medium">
                                            {modelIdentifier
                                                ? intelligenceLabel(modelIdentifier)
                                                : 'Select a model or agent'}
                                        </p>
                                        {selectedSummaryDetails ? (
                                            <p
                                                className={
                                                    isAgentSelected
                                                        ? 'text-xs text-muted-foreground'
                                                        : 'text-xs capitalize text-muted-foreground'
                                                }
                                            >
                                                {selectedSummaryDetails}
                                            </p>
                                        ) : null}
                                    </div>
                                </div>
                            </div>
                        </TabsContent>

                        {/* SKILLS TAB */}
                        <TabsContent value="skills" className="space-y-4 pt-3">
                            <div>
                                <h5 className="font-semibold text-sm">Specialized Agent Skills</h5>
                                <p className="text-xs text-muted-foreground mt-0.5">
                                    Modular skills and workflows that personas can use.
                                </p>
                            </div>
                            <div className="space-y-2 max-h-56 overflow-y-auto">
                                {availableSkills.length === 0 ? (
                                    <div className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
                                        No skills available.
                                    </div>
                                ) : (
                                    availableSkills.map((s) => {
                                        const isSelected = skills.includes(s.name);
                                        return (
                                            <div
                                                key={s.name}
                                                role="checkbox"
                                                aria-checked={isSelected}
                                                tabIndex={0}
                                                onKeyDown={(event) => {
                                                    if (event.key === 'Enter' || event.key === ' ') {
                                                        event.preventDefault();
                                                        toggleSkill(s.name);
                                                    }
                                                }}
                                                onClick={() => {
                                                    return toggleSkill(s.name);
                                                }}
                                                className={cn(
                                                    'flex items-center justify-between p-3 rounded-lg border cursor-pointer transition-colors',
                                                    isSelected
                                                        ? 'border-primary bg-primary/5 dark:bg-primary/10'
                                                        : 'hover:bg-muted/50 border-border',
                                                )}
                                            >
                                                <div>
                                                    <p className="text-xs font-semibold">{s.name}</p>
                                                    <p className="text-xs text-muted-foreground line-clamp-1">
                                                        {s.description || 'No description'}
                                                    </p>
                                                </div>
                                                <Badge variant={isSelected ? 'default' : 'outline'} className="text-xs">
                                                    {isSelected ? 'Equipped' : 'Add'}
                                                </Badge>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </TabsContent>

                        {/* TOOLS TAB */}
                        <TabsContent value="tools" className="space-y-4 pt-3">
                            <div className="space-y-2">
                                <label className="text-sm font-medium">Tool Access Mode</label>
                                <div className="flex gap-2">
                                    {(
                                        [
                                            { mode: 'all', label: 'All tools' },
                                            { mode: 'custom', label: 'Custom tools' },
                                            { mode: 'none', label: 'No tools' },
                                        ] as const
                                    ).map((item) => {
                                        return (
                                            <Button
                                                key={item.mode}
                                                type="button"
                                                variant={toolAccessMode === item.mode ? 'default' : 'outline'}
                                                size="sm"
                                                onClick={() => {
                                                    return setToolAccessMode(item.mode);
                                                }}
                                            >
                                                {item.label}
                                            </Button>
                                        );
                                    })}
                                </div>
                            </div>
                            {toolAccessMode === 'custom' && (
                                <div className="space-y-2">
                                    <p className="text-sm font-medium">MCP servers</p>
                                    {servers.length === 0 ? (
                                        <p className="text-sm text-muted-foreground">No MCP servers available.</p>
                                    ) : (
                                        servers.map((server) => {
                                            return (
                                                <label key={server.id} className="flex items-center gap-2 text-sm">
                                                    <input
                                                        type="checkbox"
                                                        checked={allowedMcpServers.includes(server.id)}
                                                        onChange={() => {
                                                            return toggleMcpServer(server.id);
                                                        }}
                                                        disabled={
                                                            !server.enabled && !allowedMcpServers.includes(server.id)
                                                        }
                                                    />
                                                    {server.name}
                                                    {!server.enabled ? ' (disabled)' : ''}
                                                </label>
                                            );
                                        })
                                    )}
                                </div>
                            )}
                        </TabsContent>
                    </Tabs>

                    {errorMessage ? (
                        <p className="text-sm text-destructive mt-2" role="alert">
                            {errorMessage}
                        </p>
                    ) : null}

                    <DialogFooter className="gap-2 mt-4">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                                return setIsOpen(false);
                            }}
                            disabled={isSaving}
                        >
                            Cancel
                        </Button>
                        <Button type="button" onClick={savePersonaDraft} disabled={!canSave}>
                            {isSaving ? 'Saving...' : editingPersona ? 'Update persona' : 'Save persona'}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
