'use client';

import { IntelligenceSelector } from '@/components/intelligence-selector';
import { useGetProvidersQuery } from '@/features/providers/providers-api';
import { useGetAcpAgentsQuery } from '@/features/acp-agents/acp-agents-api';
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
import { getReasoningEfforts } from 'core/reasoningEffort';
import { Edit, Plus, Trash2 } from 'lucide-react';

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
        toggleSkill,
        setToolAccessMode,
        handleDialogOpenChange,
        openCreateDialog,
        editPersona,
        savePersonaDraft,
        deletePersonaById,
        getErrorMessage,
    } = usePersonaPageState();

    const { data: providers = [] } = useGetProvidersQuery();
    const { data: agents = [] } = useGetAcpAgentsQuery();
    const { data: servers = [] } = useGetMcpServersQuery();
    const { data: availableSkills = [] } = useGetSkillsQuery();

    const [providerName, ...modelParts] = (modelIdentifier ?? '').split(':');
    const selectedProvider = providers.find((provider) => {
        return provider.name === providerName;
    });
    const selectedModel = selectedProvider?.models.find((model) => {
        return model.modelId === modelParts.join(':');
    });
    const efforts = selectedProvider
        ? getReasoningEfforts(selectedProvider.type, modelParts.join(':'), selectedModel?.reasoning ?? false)
        : [];

    // Resolve stored agent identifiers to names in both the list and the editor.
    const intelligenceLabel = (identifier: string | null) => {
        if (!identifier) return 'Chat default';
        if (!identifier.startsWith('agent:')) return identifier;
        return (
            agents.find((agent) => {
                return agent.id === identifier.slice(6);
            })?.name ?? 'Unavailable agent'
        );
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
                                                {intelligenceLabel(persona.modelIdentifier)}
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

            <Dialog open={isOpen} onOpenChange={handleDialogOpenChange}>
                <DialogContent className="sm:max-w-[560px] h-[min(85dvh,680px)] flex flex-col">
                    <DialogHeader>
                        <DialogTitle>{editingPersona ? 'Edit Persona' : 'Add Persona'}</DialogTitle>
                        <DialogDescription>
                            {editingPersona
                                ? 'Update identity, intelligence, skills, and tools for this persona.'
                                : 'Configure a virtual persona with identity, model, skills, and tool access.'}
                        </DialogDescription>
                    </DialogHeader>

                    <Tabs defaultValue="identity" className="min-h-0 flex-1 overflow-y-auto">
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
                                    <div
                                        className="inline-flex h-8 items-center gap-0.5 rounded-lg border bg-muted/40 p-0.5"
                                        aria-label="Choose intelligence type"
                                    >
                                        <IntelligenceSelector
                                            providers={providers}
                                            agents={agents}
                                            value={modelIdentifier}
                                            onChange={(value) => {
                                                setModelIdentifier(value);
                                                setReasoningEffort(null);
                                            }}
                                        />
                                    </div>
                                    <div className="min-w-0 space-y-1" aria-live="polite">
                                        <p className="text-xs text-muted-foreground">Selected intelligence</p>
                                        <p className="break-words text-sm font-medium">
                                            {modelIdentifier
                                                ? intelligenceLabel(modelIdentifier)
                                                : 'Select a model or agent'}
                                        </p>
                                    </div>
                                </div>
                            </div>
                            {efforts.length > 0 && (
                                <div className="space-y-2">
                                    <label htmlFor="persona-reasoning-effort" className="text-sm font-medium">
                                        Reasoning effort
                                    </label>
                                    <select
                                        id="persona-reasoning-effort"
                                        className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                        value={
                                            efforts.some((effort) => {
                                                return effort === reasoningEffort;
                                            })
                                                ? reasoningEffort!
                                                : ''
                                        }
                                        onChange={(event) => {
                                            return setReasoningEffort(event.target.value || null);
                                        }}
                                    >
                                        <option value="">Provider default</option>
                                        {efforts.map((effort) => {
                                            return (
                                                <option key={effort} value={effort}>
                                                    {effort}
                                                </option>
                                            );
                                        })}
                                    </select>
                                    <p className="text-xs text-muted-foreground">
                                        Effort levels are translated for the selected provider. Local and custom models
                                        may not support every level.
                                    </p>
                                </div>
                            )}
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
