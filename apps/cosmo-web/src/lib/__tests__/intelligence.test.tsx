/**
 * Unit tests for shared intelligence identifier parsing, formatting, and label helpers.
 *
 * Covers normal model and agent identifiers, colons inside model IDs, empty/malformed
 * values, enabled-only filtering, and fallback label formatting.
 */
import {
    formatAgentIdentifier,
    formatModelIdentifier,
    getIntelligenceLabel,
    parseIntelligenceIdentifier,
    resolveAgentSelection,
    resolveModelSelection,
} from '@/lib/intelligence';
import type { AcpAgentView, ProviderWithModels } from 'core/dto';
import { describe, expect, it } from 'vitest';

const providers = [
    {
        name: 'ollama',
        type: 'ollama',
        models: [{ modelId: 'llama3.2:latest', name: 'Llama 3.2', reasoning: false }],
    },
    {
        name: 'openai',
        type: 'openai',
        models: [{ modelId: 'gpt-5', name: '', reasoning: true }],
    },
] as unknown as ProviderWithModels[];

const agents = [
    { id: 'agent-enabled', name: 'Coding Agent', enabled: true },
    { id: 'agent-disabled', name: 'Paused Agent', enabled: false },
] as AcpAgentView[];

describe('intelligence helpers', () => {
    it('formats agent and model identifiers consistently', () => {
        expect(formatAgentIdentifier('agent-1')).toBe('agent:agent-1');
        expect(formatModelIdentifier('ollama', 'llama3.2:latest')).toBe('ollama:llama3.2:latest');
    });

    it('parses valid agent and model identifiers and preserves colons in model IDs', () => {
        expect(parseIntelligenceIdentifier('agent:agent-enabled')).toEqual({
            kind: 'agent',
            agentId: 'agent-enabled',
        });
        expect(parseIntelligenceIdentifier('ollama:llama3.2:latest')).toEqual({
            kind: 'model',
            provider: 'ollama',
            modelId: 'llama3.2:latest',
        });
    });

    it('returns null for empty or malformed identifiers', () => {
        expect(parseIntelligenceIdentifier(null)).toBeNull();
        expect(parseIntelligenceIdentifier(undefined)).toBeNull();
        expect(parseIntelligenceIdentifier('')).toBeNull();
        expect(parseIntelligenceIdentifier('agent:')).toBeNull();
        expect(parseIntelligenceIdentifier(':model')).toBeNull();
        expect(parseIntelligenceIdentifier('provider:')).toBeNull();
        expect(parseIntelligenceIdentifier('plain')).toBeNull();
    });

    it('resolves agents with optional enabled-only filtering', () => {
        expect(resolveAgentSelection(agents, 'agent:agent-enabled')?.name).toBe('Coding Agent');
        expect(resolveAgentSelection(agents, 'agent:agent-disabled')?.name).toBe('Paused Agent');
        expect(resolveAgentSelection(agents, 'agent:agent-disabled', { enabledOnly: true })).toBeUndefined();
        expect(resolveAgentSelection(agents, 'ollama:llama3.2:latest')).toBeUndefined();
    });

    it('resolves models with fallback labels and reasoning efforts', () => {
        expect(resolveModelSelection(providers, 'ollama:llama3.2:latest')).toMatchObject({
            value: 'ollama:llama3.2:latest',
            provider: 'ollama',
            modelId: 'llama3.2:latest',
            label: 'Llama 3.2',
            efforts: ['low', 'medium', 'high'],
        });
        expect(resolveModelSelection(providers, 'openai:gpt-5')).toMatchObject({
            label: 'gpt-5',
            efforts: ['low', 'medium', 'high'],
        });
        expect(resolveModelSelection(providers, 'missing:model')).toBeUndefined();
        expect(resolveModelSelection(providers, 'openai:missing')).toBeUndefined();
        expect(resolveModelSelection(providers, 'agent:agent-enabled')).toBeUndefined();
    });

    it('formats readable labels with fallbacks for missing entries', () => {
        expect(getIntelligenceLabel(null, providers, agents, { fallback: 'Choose one' })).toBe('Choose one');
        expect(getIntelligenceLabel('agent:agent-enabled', providers, agents)).toBe('Coding Agent');
        expect(
            getIntelligenceLabel('agent:missing', providers, agents, { unavailableAgentLabel: 'Unavailable agent' }),
        ).toBe('Unavailable agent');
        expect(getIntelligenceLabel('agent:missing', providers, agents)).toBe('missing');
        expect(getIntelligenceLabel('ollama:llama3.2:latest', providers, agents)).toBe('Llama 3.2');
        expect(getIntelligenceLabel('custom:unknown-model', providers, agents)).toBe('unknown-model');
        expect(
            getIntelligenceLabel('custom:unknown-model', providers, agents, {
                includeProviderForModelFallback: true,
            }),
        ).toBe('custom / unknown-model');
        expect(getIntelligenceLabel('raw-value', providers, agents)).toBe('raw-value');
    });
});
