import { describe, expect, it } from 'vitest';
import { getReasoningEfforts, resolveReasoningEffort } from './reasoningEffort';

describe('reasoning effort options', () => {
    it.each([
        'openai',
        'anthropic',
        'google',
        'xai',
        'groq',
        'mistral',
        'deepseek',
        'moonshotai',
        'cohere',
        'fireworks',
        'ollama',
        'lmstudio',
        'custom',
        'togetherai',
        'baseten',
        'huggingface',
        'perplexity',
    ])('offers shared SDK levels for reasoning models on %s', (provider) => {
        expect(getReasoningEfforts(provider, 'model', true)).toEqual(['low', 'medium', 'high']);
        expect(resolveReasoningEffort(provider, 'model', true, 'high')).toBe('high');
    });
    it('handles known models, unknown models, unsupported adapters, and stale values', () => {
        expect(getReasoningEfforts('openai', 'o3')).toContain('medium');
        expect(getReasoningEfforts('anthropic', 'claude-sonnet-4-5')).toContain('high');
        expect(getReasoningEfforts('google', 'unknown')).toEqual([]);
        expect(getReasoningEfforts('custom', 'unknown')).toEqual(['low', 'medium', 'high']);
        expect(getReasoningEfforts('voyage', 'model', true)).toEqual([]);
        expect(resolveReasoningEffort('openai', 'o3', false, 'invalid')).toBeUndefined();
        expect(resolveReasoningEffort('openai', 'o3', false, null)).toBeUndefined();
    });
});
