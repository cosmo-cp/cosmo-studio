import { createHash } from 'node:crypto';
import { ModelProviderTypeEnum } from 'core/database/schema/modelProviderSchema';
import type { GuardrailsConfigView, Persona, ProviderWithModels } from 'core/dto';
import { GuardrailsService } from 'core/services/GuardrailsService';
import { ModelProviderService } from 'core/services/ModelProviderService';
import { PersonaService } from 'core/services/PersonaService';
import { WORKSPACE_MEMORY_POLICY_VERSION } from 'core/services/workspace-memory/selection';
import { CORETYPES } from 'core/types/types';
import { WorkspaceMemoryError } from 'core/types/workspace-memory';
import { inject, injectable } from 'inversify';

export type DestinationClass = 'local' | 'remote' | 'unknown';

export interface EffectiveModelResolution {
    provider: ProviderWithModels;
    providerDisplayName: string;
    providerRevision: string;
    modelId: string;
    modelIdentifier: string;
    persona?: Persona;
    instructions: string;
    reasoningEffort: 'low' | 'medium' | 'high' | null;
    endpointIdentity: string;
    destinationClass: DestinationClass;
    qualified: boolean;
    unqualifiedReason?: string;
    verifiedContextWindow: number | null;
    outputReservation: number;
    guardrailPolicyDigest: string;
}

const DEFAULT_SCHEMA_CONTEXT_WINDOW = 128000;
const DEFAULT_OUTPUT_RESERVATION = 4096;

const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

const QUALIFIED_REMOTE_PROVIDERS = new Set<ModelProviderTypeEnum>([
    ModelProviderTypeEnum.OPENAI,
    ModelProviderTypeEnum.ANTHROPIC,
    ModelProviderTypeEnum.GOOGLE,
    ModelProviderTypeEnum.MISTRAL,
    ModelProviderTypeEnum.GROQ,
    ModelProviderTypeEnum.DEEPSEEK,
    ModelProviderTypeEnum.XAI,
    ModelProviderTypeEnum.COHERE,
    ModelProviderTypeEnum.FIREWORKS,
    ModelProviderTypeEnum.TOGETHERAI,
    ModelProviderTypeEnum.PERPLEXITY,
    ModelProviderTypeEnum.MOONSHOT,
    ModelProviderTypeEnum.HUGGINGFACE,
    ModelProviderTypeEnum.BASETEN,
    ModelProviderTypeEnum.BEDROCK,
]);

const QUALIFIED_LOCAL_PROVIDERS = new Set<ModelProviderTypeEnum>([
    ModelProviderTypeEnum.OLLAMA,
    ModelProviderTypeEnum.LMSTUDIO,
]);

/**
 * Classifies a provider destination as local loopback, known remote, or unknown (potentially external).
 */
export function classifyProviderDestination(provider: Pick<ProviderWithModels, 'type' | 'apiUrl'>): DestinationClass {
    const rawUrl = provider.apiUrl?.trim();
    if (rawUrl) {
        try {
            const parsed = new URL(rawUrl);
            if (LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
                return 'local';
            }
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                return QUALIFIED_REMOTE_PROVIDERS.has(provider.type) ? 'remote' : 'unknown';
            }
        } catch {
            return 'unknown';
        }
    }
    if (QUALIFIED_LOCAL_PROVIDERS.has(provider.type)) {
        return 'local';
    }
    if (QUALIFIED_REMOTE_PROVIDERS.has(provider.type)) {
        return 'remote';
    }
    return 'unknown';
}

/**
 * Strips credentials, query parameters, and fragments from a provider endpoint URL for safe display and binding.
 */
export function sanitizeEndpointIdentity(provider: Pick<ProviderWithModels, 'type' | 'apiUrl'>): string {
    const rawUrl = provider.apiUrl?.trim();
    if (!rawUrl) {
        if (provider.type === ModelProviderTypeEnum.OLLAMA) {
            return 'ollama://127.0.0.1:11434';
        }
        if (provider.type === ModelProviderTypeEnum.LMSTUDIO) {
            return 'lmstudio://localhost:1234';
        }
        return `provider://${provider.type}`;
    }
    try {
        const parsed = new URL(rawUrl);
        parsed.username = '';
        parsed.password = '';
        parsed.search = '';
        parsed.hash = '';
        return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    } catch {
        return `unverified://${provider.type}`;
    }
}

/**
 * Checks whether a provider adapter is qualified for memory-assisted tool-free dispatch.
 */
export function checkAdapterQualification(provider: Pick<ProviderWithModels, 'type' | 'apiUrl'>): {
    qualified: boolean;
    reason?: string;
} {
    if (QUALIFIED_LOCAL_PROVIDERS.has(provider.type) || QUALIFIED_REMOTE_PROVIDERS.has(provider.type)) {
        return { qualified: true };
    }
    if (provider.type === ModelProviderTypeEnum.CUSTOM) {
        const rawUrl = provider.apiUrl?.trim();
        if (!rawUrl) {
            return { qualified: false, reason: 'Custom provider endpoint is missing.' };
        }
        try {
            const parsed = new URL(rawUrl);
            if (parsed.protocol === 'https:' || LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase())) {
                return { qualified: true };
            }
            return {
                qualified: false,
                reason: 'Non-loopback HTTP custom endpoints are not qualified for memory-assisted turns.',
            };
        } catch {
            return { qualified: false, reason: 'Custom provider endpoint URL is invalid.' };
        }
    }
    return {
        qualified: false,
        reason: `Provider type "${provider.type}" is not qualified for memory-assisted turns.`,
    };
}

/**
 * Computes a deterministic SHA-256 digest over active guardrail policy settings.
 */
export function computeGuardrailPolicyDigest(config: GuardrailsConfigView): string {
    const payload = JSON.stringify({
        enabled: config.enabled,
        injectionEnabled: config.injectionEnabled,
        injectionMode: config.injectionMode,
        injectionThreshold: config.injectionThreshold,
        leakageEnabled: config.leakageEnabled,
        leakageMode: config.leakageMode,
        leakageThreshold: config.leakageThreshold,
        piiEnabled: config.piiEnabled,
        piiMode: config.piiMode,
        secretEnabled: config.secretEnabled,
        secretMode: config.secretMode,
    });
    return createHash('sha256').update(payload, 'utf8').digest('hex');
}

/**
 * Computes a deterministic SHA-256 digest binding every semantic field of a memory-assisted turn request.
 * Mutating any single field (prompt, persona, model, endpoint, guardrails, block, or versions) invalidates approval.
 */
export function computeTurnRequestDigest(input: {
    workspaceId: string;
    epoch: string;
    revision: number;
    chatId: string;
    userMessageId: string;
    normalizedPrompt: string;
    personaId: string | null;
    instructions: string;
    modelIdentifier: string;
    providerRevision: string;
    endpointIdentity: string;
    destinationClass: DestinationClass;
    reasoningEffort: 'low' | 'medium' | 'high' | null;
    guardrailPolicyDigest: string;
    blockDigest: string;
    selectedEntries: Array<{ id: string; version: number }>;
}): string {
    const payload = JSON.stringify({
        policyVersion: WORKSPACE_MEMORY_POLICY_VERSION,
        workspaceId: input.workspaceId,
        epoch: input.epoch,
        revision: input.revision,
        chatId: input.chatId,
        userMessageId: input.userMessageId,
        normalizedPrompt: input.normalizedPrompt,
        personaId: input.personaId,
        instructionsDigest: createHash('sha256').update(input.instructions, 'utf8').digest('hex'),
        modelIdentifier: input.modelIdentifier,
        providerRevision: input.providerRevision,
        endpointIdentity: input.endpointIdentity,
        destinationClass: input.destinationClass,
        reasoningEffort: input.reasoningEffort,
        guardrailPolicyDigest: input.guardrailPolicyDigest,
        blockDigest: input.blockDigest,
        selectedEntries: input.selectedEntries,
    });
    return createHash('sha256').update(payload, 'utf8').digest('hex');
}

/**
 * Shared effective model, persona, destination, capacity, and guardrail resolver used by both
 * memory preview preparation and final dispatch verification.
 */
@injectable()
export class ModelTurnPreparation {
    constructor(
        @inject(CORETYPES.ModelProviderService)
        private readonly modelProviderService: ModelProviderService,
        @inject(CORETYPES.PersonaService)
        private readonly personaService: PersonaService,
        @inject(CORETYPES.GuardrailsService)
        private readonly guardrailsService: GuardrailsService,
    ) {}

    /**
     * Resolves effective provider, model, persona override, endpoint classification, verified capacity,
     * and guardrail policy digest for a text turn.
     */
    public async resolveEffectiveTurn(input: {
        modelIdentifier: string;
        personaId?: string;
        personaName?: string;
        reasoningEffort?: 'low' | 'medium' | 'high' | null;
    }): Promise<EffectiveModelResolution> {
        const persona = input.personaId
            ? await this.personaService.getById(input.personaId)
            : input.personaName
              ? await this.personaService.getByName(input.personaName)
              : undefined;

        const effectiveIdentifier = persona?.modelIdentifier?.trim() || input.modelIdentifier;
        if (effectiveIdentifier.startsWith('agent:')) {
            throw new WorkspaceMemoryError(
                'UNSUPPORTED',
                'Memory-assisted turns are not available for ACP agents in V1. Choose a text model or Start fresh.',
            );
        }

        const colonIndex = effectiveIdentifier.indexOf(':');
        if (colonIndex <= 0 || colonIndex === effectiveIdentifier.length - 1) {
            throw new WorkspaceMemoryError('INVALID_INPUT', 'Invalid model identifier format.', {
                field: 'modelIdentifier',
            });
        }
        const providerName = effectiveIdentifier.slice(0, colonIndex);
        const modelId = effectiveIdentifier.slice(colonIndex + 1);

        const providers = await this.modelProviderService.getProvidersWithModels();
        const provider = providers.find((item) => {
            return item.name === providerName;
        });
        if (!provider) {
            throw new WorkspaceMemoryError('UNAVAILABLE', 'Configured model provider is no longer available.');
        }

        const modelRecord = provider.models.find((m) => {
            return m.modelId === modelId;
        });
        const qualification = checkAdapterQualification(provider);
        const endpointIdentity = sanitizeEndpointIdentity(provider);
        const destinationClass = classifyProviderDestination(provider);

        // Treat untouched schema default (128000 with no provider metadata timestamp) as unverified.
        const rawWindow = modelRecord?.contextWindow ?? null;
        const isVerifiedWindow =
            rawWindow !== null &&
            Number.isSafeInteger(rawWindow) &&
            rawWindow > 0 &&
            (Boolean(modelRecord?.lastUpdatedByProvider) || rawWindow !== DEFAULT_SCHEMA_CONTEXT_WINDOW);

        const outputReservation =
            modelRecord?.maxOutputWindow && modelRecord.maxOutputWindow > 0
                ? modelRecord.maxOutputWindow
                : DEFAULT_OUTPUT_RESERVATION;

        const guardrailsConfig = await this.guardrailsService.getConfig();
        const guardrailPolicyDigest = computeGuardrailPolicyDigest(guardrailsConfig);
        const providerRevision = `${provider.id}:${provider.updatedAt ? new Date(provider.updatedAt).toISOString() : '0'}:${endpointIdentity}`;
        const instructions = persona?.systemPrompt || persona?.details || '';
        const rawEffort =
            input.reasoningEffort !== undefined ? input.reasoningEffort : (persona?.reasoningEffort ?? null);
        const reasoningEffort: 'low' | 'medium' | 'high' | null =
            rawEffort === 'low' || rawEffort === 'medium' || rawEffort === 'high' ? rawEffort : null;

        return {
            provider: provider,
            providerDisplayName: provider.name,
            providerRevision: providerRevision,
            modelId: modelId,
            modelIdentifier: `${provider.name}:${modelId}`,
            persona: persona,
            instructions: instructions,
            reasoningEffort: reasoningEffort,
            endpointIdentity: endpointIdentity,
            destinationClass: destinationClass,
            qualified: qualification.qualified,
            ...(qualification.reason ? { unqualifiedReason: qualification.reason } : {}),
            verifiedContextWindow: isVerifiedWindow ? rawWindow : null,
            outputReservation: outputReservation,
            guardrailPolicyDigest: guardrailPolicyDigest,
        };
    }
}
