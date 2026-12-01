/** Effort levels understood by the SDK's shared reasoning setting. */
export const reasoningEfforts = ['low', 'medium', 'high'] as const;
export type ReasoningEffort = (typeof reasoningEfforts)[number];

// These adapters translate the SDK's shared reasoning setting into provider requests.
const reasoningAdapters = new Set([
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
]);

/** Expose the common effort levels for models recorded as supporting reasoning. */
export function getReasoningEfforts(
    providerType: string,
    modelId: string,
    supportsReasoning = false,
): readonly ReasoningEffort[] {
    if (!reasoningAdapters.has(providerType)) return [];
    // Local and custom endpoints may not report model capabilities.
    if (supportsReasoning || ['ollama', 'lmstudio', 'custom'].includes(providerType)) return reasoningEfforts;
    const model = modelId.toLowerCase();
    if (
        providerType === 'openai' &&
        (/^o[134](?:-|$)/.test(model) || /^gpt-5(?:-|$)/.test(model)) &&
        !/-(?:pro|chat)(?:-|$)/.test(model)
    )
        return reasoningEfforts;
    if (providerType === 'anthropic' && /^claude-(?:opus|sonnet)-4-[56](?:-|$)/.test(model)) return reasoningEfforts;
    return [];
}

/** Reject stale or unsupported selections before passing them to the SDK. */
export function resolveReasoningEffort(
    providerType: string,
    modelId: string,
    supportsReasoning: boolean,
    effort: string | null | undefined,
): ReasoningEffort | undefined {
    return getReasoningEfforts(providerType, modelId, supportsReasoning).find((value) => {
        return value === effort;
    });
}
