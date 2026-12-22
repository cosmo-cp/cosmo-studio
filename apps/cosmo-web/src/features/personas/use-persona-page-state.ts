'use client';

import {
    useDeletePersonaMutation,
    useGetPersonasQuery,
    useSavePersonaMutation,
} from '@/features/personas/personas-api';
import type { AcpOptionSelection, Persona, PersonaCreateInput } from 'core/dto';
import { useMemo, useState } from 'react';

function getErrorMessage(error: unknown) {
    if (error instanceof Error) {
        return error.message;
    }

    if (typeof error === 'string') {
        return error;
    }

    return 'Unable to create persona.';
}

function isUniqueNameError(message: string) {
    const normalized = message.toLowerCase();
    return normalized.includes('unique') || normalized.includes('duplicate') || normalized.includes('already exists');
}

export function usePersonaPageState() {
    const { data: personas = [], isLoading, error } = useGetPersonasQuery();
    const [savePersona] = useSavePersonaMutation();
    const [deletePersona] = useDeletePersonaMutation();
    const [isOpen, setIsOpen] = useState(false);

    // Form fields - Identity
    const [name, setName] = useState('');
    const [role, setRole] = useState('');
    const [description, setDescription] = useState('');
    const [details, setDetails] = useState('');
    const [systemPrompt, setSystemPrompt] = useState('');
    const [avatarUrl, setAvatarUrl] = useState<string | null>(null);

    // Intelligence
    const [modelIdentifier, setModelIdentifier] = useState<string | null>(null);
    const [temperature, setTemperature] = useState<number | null>(0.7);
    const [reasoningEffort, setReasoningEffort] = useState<string | null>(null);
    const [agentModel, setAgentModel] = useState<AcpOptionSelection | null>(null);
    const [agentThoughtLevel, setAgentThoughtLevel] = useState<AcpOptionSelection | null>(null);

    // Skills
    const [skills, setSkills] = useState<string[]>([]);

    // Tool Access
    const [toolAccessMode, setToolAccessMode] = useState<'all' | 'custom' | 'none'>('all');
    const [allowedMcpServers, setAllowedMcpServers] = useState<string[]>([]);
    const [allowedTools, setAllowedTools] = useState<string[]>([]);
    const [webSearchEnabled, setWebSearchEnabled] = useState(true);

    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [isSaving, setIsSaving] = useState(false);
    const [listError, setListError] = useState<string | null>(null);
    const [isDeletingId, setIsDeletingId] = useState<string | null>(null);
    const [editingPersona, setEditingPersona] = useState<Persona | null>(null);

    const resetDialogState = () => {
        setName('');
        setRole('');
        setDescription('');
        setDetails('');
        setSystemPrompt('');
        setAvatarUrl(null);
        setModelIdentifier(null);
        setTemperature(0.7);
        setReasoningEffort(null);
        setAgentModel(null);
        setAgentThoughtLevel(null);
        setSkills([]);
        setToolAccessMode('all');
        setAllowedMcpServers([]);
        setAllowedTools([]);
        setWebSearchEnabled(true);
        setErrorMessage(null);
        setIsSaving(false);
        setEditingPersona(null);
    };

    const handleDialogOpenChange = (open: boolean) => {
        setIsOpen(open);
        if (!open) {
            resetDialogState();
        }
    };

    const openCreateDialog = () => {
        resetDialogState();
        setIsOpen(true);
    };

    const editPersona = (persona: Persona) => {
        setEditingPersona(persona);
        setName(persona.name ?? '');
        setRole(persona.role ?? '');
        setDescription(persona.description ?? '');
        setDetails(persona.details ?? '');
        setSystemPrompt(persona.systemPrompt ?? persona.details ?? '');
        setAvatarUrl(persona.avatarUrl ?? null);
        setModelIdentifier(persona.modelIdentifier ?? null);
        setTemperature(persona.temperature ?? 0.7);
        setReasoningEffort(persona.reasoningEffort ?? null);
        setAgentModel(persona.agentModel ?? null);
        setAgentThoughtLevel(persona.agentThoughtLevel ?? null);
        setSkills(persona.skills ? [...persona.skills] : []);
        setToolAccessMode((persona.toolAccessMode as 'all' | 'custom' | 'none') ?? 'all');
        setAllowedMcpServers(persona.allowedMcpServers ? [...persona.allowedMcpServers] : []);
        setAllowedTools(persona.allowedTools ? [...persona.allowedTools] : []);
        setWebSearchEnabled(persona.webSearchEnabled ?? true);
        setErrorMessage(null);
        setIsOpen(true);
    };

    const toggleSkill = (skillName: string) => {
        setSkills((prev) => {
            return prev.includes(skillName)
                ? prev.filter((s) => {
                      return s !== skillName;
                  })
                : [...prev, skillName];
        });
    };

    const toggleMcpServer = (serverName: string) => {
        setAllowedMcpServers((prev) => {
            return prev.includes(serverName)
                ? prev.filter((s) => {
                      return s !== serverName;
                  })
                : [...prev, serverName];
        });
    };

    const toggleTool = (toolName: string) => {
        setAllowedTools((prev) => {
            return prev.includes(toolName)
                ? prev.filter((t) => {
                      return t !== toolName;
                  })
                : [...prev, toolName];
        });
    };

    const trimmedName = name.trim();
    const canSave = useMemo(() => {
        return (
            trimmedName.length > 0 && systemPrompt.trim().length > 0 && Boolean(modelIdentifier?.trim()) && !isSaving
        );
    }, [trimmedName, systemPrompt, modelIdentifier, isSaving]);

    const savePersonaDraft = async () => {
        if (!trimmedName) {
            setErrorMessage('Name is required.');
            return;
        }

        if (!systemPrompt.trim()) {
            setErrorMessage('System prompt is required.');
            return;
        }

        if (!modelIdentifier?.trim()) {
            setErrorMessage('Select a model or agent.');
            return;
        }

        if (editingPersona && !editingPersona.id) {
            setErrorMessage('Unable to update persona without an id.');
            return;
        }

        setIsSaving(true);
        setErrorMessage(null);

        const effectiveDetails = details.trim() || systemPrompt.trim() || description.trim() || trimmedName;

        const isAgent = modelIdentifier?.startsWith('agent:') ?? false;
        const input: PersonaCreateInput = {
            name: trimmedName,
            description: description.trim() || null,
            details: effectiveDetails,
            systemPrompt: systemPrompt.trim() || details.trim() || null,
            avatarUrl: avatarUrl || null,
            modelIdentifier: modelIdentifier || null,
            reasoningEffort: isAgent ? null : reasoningEffort,
            agentModel: isAgent ? agentModel : null,
            agentThoughtLevel: isAgent ? agentThoughtLevel : null,
            skills: skills,
            toolAccessMode: toolAccessMode,
            allowedMcpServers: allowedMcpServers,
            allowedTools: allowedTools,
        };

        const result = await savePersona(
            editingPersona
                ? {
                      personaId: editingPersona.id,
                      input: input,
                  }
                : {
                      input: input,
                  },
        );

        if ('error' in result) {
            const message = getErrorMessage(result.error);
            if (isUniqueNameError(message)) {
                setErrorMessage('A persona with this name already exists.');
            } else {
                setErrorMessage(message);
            }
            setIsSaving(false);
            return;
        }

        setIsOpen(false);
        setIsSaving(false);
    };

    const deletePersonaById = async (persona: Persona) => {
        if (!persona.id) {
            setListError('Unable to delete persona without an id.');
            return;
        }

        const confirmed = window.confirm(`Delete persona "${persona.name}"?`);
        if (!confirmed) {
            return;
        }

        setIsDeletingId(persona.id);
        setListError(null);

        const result = await deletePersona(persona.id);
        if ('error' in result) {
            setListError(getErrorMessage(result.error));
        }
        setIsDeletingId(null);
    };

    return {
        personas: personas,
        isLoading: isLoading,
        error: error,
        hasPersonas: personas.length > 0,
        isOpen: isOpen,
        name: name,
        role: role,
        description: description,
        details: details,
        systemPrompt: systemPrompt,
        avatarUrl: avatarUrl,
        modelIdentifier: modelIdentifier,
        temperature: temperature,
        reasoningEffort: reasoningEffort,
        agentModel: agentModel,
        agentThoughtLevel: agentThoughtLevel,
        skills: skills,
        toolAccessMode: toolAccessMode,
        allowedMcpServers: allowedMcpServers,
        allowedTools: allowedTools,
        webSearchEnabled: webSearchEnabled,
        errorMessage: errorMessage,
        isSaving: isSaving,
        listError: listError,
        isDeletingId: isDeletingId,
        editingPersona: editingPersona,
        canSave: canSave,
        setIsOpen: setIsOpen,
        setName: setName,
        setRole: setRole,
        setDescription: setDescription,
        setDetails: setDetails,
        setSystemPrompt: setSystemPrompt,
        setAvatarUrl: setAvatarUrl,
        setModelIdentifier: setModelIdentifier,
        setTemperature: setTemperature,
        setReasoningEffort: setReasoningEffort,
        setAgentModel: setAgentModel,
        setAgentThoughtLevel: setAgentThoughtLevel,
        toggleSkill: toggleSkill,
        setToolAccessMode: setToolAccessMode,
        toggleMcpServer: toggleMcpServer,
        toggleTool: toggleTool,
        setWebSearchEnabled: setWebSearchEnabled,
        handleDialogOpenChange: handleDialogOpenChange,
        openCreateDialog: openCreateDialog,
        editPersona: editPersona,
        savePersonaDraft: savePersonaDraft,
        deletePersonaById: deletePersonaById,
        getErrorMessage: getErrorMessage,
    };
}
