/**
 * Shared intelligence identifier helpers for model and ACP agent selection.
 *
 * Owns browser-safe parsing, formatting, lookup, label resolution, and
 * reasoning-effort lookup for `provider:model` and `agent:<id>` identifiers.
 * Delegates persistence, option discovery, and UI rendering to callers and
 * `IntelligenceSelector`.
 */
import type { AcpAgentView, ProviderWithModels } from 'core/dto';
import { getReasoningEfforts, type ReasoningEffort } from 'core/reasoningEffort';

const AGENT_PREFIX = 'agent:';

export type ParsedIntelligenceIdentifier =
    | { kind: 'agent'; agentId: string }
    | { kind: 'model'; provider: string; modelId: string };

export interface ResolvedModelSelection {
    value: string;
    provider: string;
    modelId: string;
    label: string;
    efforts: readonly ReasoningEffort[];
}

/**
 * Formats an ACP agent ID into the shared `agent:<id>` identifier string.
 *
 * Used by selectors, forms, and tests that persist or pass intelligence
 * choices through the unified string format.
 */
export function formatAgentIdentifier(agentId: string): string {
    return `${AGENT_PREFIX}${agentId}`;
}

/**
 * Formats a provider name and model ID into the shared `provider:model` string.
 *
 * Used wherever models are identified across chat, tasks, and personas.
 * Model IDs may contain colons; callers must parse using `parseIntelligenceIdentifier`.
 */
export function formatModelIdentifier(provider: string, modelId: string): string {
    return `${provider}:${modelId}`;
}

/**
 * Parses a shared `provider:model` or `agent:<id>` identifier string.
 *
 * Returns `null` when the identifier is empty or missing a required segment.
 * Splits model identifiers on the first colon so model IDs containing colons
 * (such as local Ollama tags) are preserved verbatim.
 */
export function parseIntelligenceIdentifier(value: string | null | undefined): ParsedIntelligenceIdentifier | null {
    if (!value) return null;
    if (value.startsWith(AGENT_PREFIX)) {
        const agentId = value.slice(AGENT_PREFIX.length);
        return agentId ? { kind: 'agent', agentId: agentId } : null;
    }
    const separatorIndex = value.indexOf(':');
    if (separatorIndex <= 0) return null;
    const provider = value.slice(0, separatorIndex);
    const modelId = value.slice(separatorIndex + 1);
    if (!modelId) return null;
    return { kind: 'model', provider: provider, modelId: modelId };
}

/**
 * Resolves a matching ACP agent view for an identifier string.
 *
 * Returns `undefined` when the value does not reference an agent or no matching
 * agent exists. Pass `{ enabledOnly: true }` when only enabled agents are valid
 * targets (such as task execution).
 */
export function resolveAgentSelection(
    agents: readonly AcpAgentView[],
    value: string | null | undefined,
    options?: { enabledOnly?: boolean },
): AcpAgentView | undefined {
    const parsed = parseIntelligenceIdentifier(value);
    if (!parsed || parsed.kind !== 'agent') return undefined;
    return agents.find((agent) => {
        return agent.id === parsed.agentId && (!options?.enabledOnly || agent.enabled);
    });
}

/**
 * Resolves a matching provider model entry and its supported reasoning efforts.
 *
 * Returns `undefined` when the identifier does not reference a model present in
 * `providers`. Used by chat, task, and persona surfaces to avoid duplicating
 * provider/model lookup logic.
 */
export function resolveModelSelection(
    providers: readonly ProviderWithModels[],
    value: string | null | undefined,
): ResolvedModelSelection | undefined {
    const parsed = parseIntelligenceIdentifier(value);
    if (!parsed || parsed.kind !== 'model') return undefined;
    const provider = providers.find((candidate) => {
        return candidate.name === parsed.provider;
    });
    if (!provider) return undefined;
    const model = provider.models.find((candidate) => {
        return candidate.modelId === parsed.modelId;
    });
    if (!model) return undefined;
    return {
        value: formatModelIdentifier(provider.name, model.modelId),
        provider: provider.name,
        modelId: model.modelId,
        label: model.name || model.modelId,
        efforts: getReasoningEfforts(provider.type, model.modelId, model.reasoning ?? false),
    };
}

/**
 * Resolves a human-readable display label for a model or agent identifier.
 *
 * Falls back to `options.fallback` when empty, `options.unavailableAgentLabel`
 * (or the raw agent ID) for unknown agents, and the model ID or raw identifier
 * when a provider model is no longer listed.
 */
export function getIntelligenceLabel(
    value: string | null | undefined,
    providers: readonly ProviderWithModels[],
    agents: readonly AcpAgentView[],
    options?: { fallback?: string; unavailableAgentLabel?: string; includeProviderForModelFallback?: boolean },
): string {
    const fallback = options?.fallback ?? '';
    if (!value) return fallback;
    const parsed = parseIntelligenceIdentifier(value);
    if (!parsed) return value;
    if (parsed.kind === 'agent') {
        const agent = agents.find((candidate) => {
            return candidate.id === parsed.agentId;
        });
        return agent?.name ?? options?.unavailableAgentLabel ?? parsed.agentId;
    }
    const model = resolveModelSelection(providers, value);
    if (model) return model.label;
    return options?.includeProviderForModelFallback ? `${parsed.provider} / ${parsed.modelId}` : parsed.modelId;
}
