import { createAnthropic } from '@ai-sdk/anthropic';
import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { createBaseten } from '@ai-sdk/baseten';
import { createCohere } from '@ai-sdk/cohere';
import { createDeepSeek } from '@ai-sdk/deepseek';
import { createFireworks } from '@ai-sdk/fireworks';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import { createHuggingFace } from '@ai-sdk/huggingface';
import { createMistral } from '@ai-sdk/mistral';
import { createMoonshotAI } from '@ai-sdk/moonshotai';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createPerplexity } from '@ai-sdk/perplexity';
import { ProviderV4 } from '@ai-sdk/provider';
import { createTogetherAI } from '@ai-sdk/togetherai';
import { createVoyage } from '@ai-sdk/voyage';
import { createXai } from '@ai-sdk/xai';
import { Models } from '@opencode-ai/models';
import { providers as snapshotProviders } from '@opencode-ai/models/snapshot';
import { createProviderRegistry, ProviderRegistryProvider } from 'ai';
import { createOllama, OllamaProviderSettings } from 'ai-sdk-ollama';
import { inject, injectable } from 'inversify';
import { ModelModalityEnum, ModelProviderTypeEnum, ModelStatusEnum } from '../database/schema/modelProviderSchema';
import { ModelProviderCreateInput, ModelProviderLite, NewModel, ProviderWithModels } from '../dto';
import type { CoreLogger } from '../platform/CoreLogger';
import { getCoreLogger } from '../platform/CoreLogger';
import { Base64SecretStore, type SecretStore } from '../platform/SecretStore';
import { ProviderCatalogByType } from '../providerCatalog';
import { ModelProviderRepository } from '../repositories/ModelProviderRepository';
import { CORETYPES } from '../types/types';

export type RemoteProviderOptions = {
    apiKey?: string;
    baseURL?: string;
    fetch?: typeof globalThis.fetch;
};

export type LocalProviderOptions = OllamaProviderSettings;

const noRedirectFetch: typeof globalThis.fetch = (input, init) => {
    return globalThis.fetch(input, {
        ...init,
        redirect: 'error',
    });
};

interface LMStudioModelPayload {
    id: string;
    key?: string;
    display_name?: string;
    description?: string;
    max_context_length?: number;
    capabilities?: {
        reasoning?: boolean;
        vision?: boolean;
        trained_for_tool_use?: boolean;
    };
}

@injectable()
export class ModelProviderService {
    private readonly repository: ModelProviderRepository;
    private registryPromise?: Promise<ProviderRegistryProvider>;
    private static MODELS_OLLAMA_URL = 'http://127.0.0.1:11434/api';
    private static MODELS_LMSTUDIO_URL = 'http://localhost:1234/api';
    private static DEFAULT_CONTEXT_WINDOW = 128000;
    private static DEFAULT_MAX_OUTPUT_WINDOW = 4096;
    private readonly providerFactoryByType: Record<
        ModelProviderTypeEnum,
        (provider: ModelProviderLite, customFetch?: typeof globalThis.fetch) => ProviderV4
    > = {
        [ModelProviderTypeEnum.ANTHROPIC]: (provider, customFetch) => {
            return createAnthropic(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.GOOGLE]: (provider, customFetch) => {
            return createGoogleGenerativeAI(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.OPENAI]: (provider, customFetch) => {
            return createOpenAI(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.XAI]: (provider, customFetch) => {
            return createXai(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.MOONSHOT]: (provider, customFetch) => {
            return createMoonshotAI(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.GROQ]: (provider, customFetch) => {
            return createGroq(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.MISTRAL]: (provider, customFetch) => {
            return createMistral(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.DEEPSEEK]: (provider, customFetch) => {
            return createDeepSeek(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.OLLAMA]: (provider, customFetch) => {
            return createOllama(this.createLocalOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.PERPLEXITY]: (provider, customFetch) => {
            return createPerplexity(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.BEDROCK]: (provider, customFetch) => {
            if (!provider.config?.region?.trim()) {
                throw new Error('AWS region is required for Amazon Bedrock.');
            }
            return createAmazonBedrock({
                ...this.createRemoteOptions(provider, customFetch),
                region: provider.config.region,
            });
        },
        [ModelProviderTypeEnum.COHERE]: (provider, customFetch) => {
            return createCohere(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.LMSTUDIO]: (provider, customFetch) => {
            return createOpenAICompatible({
                name: provider.name,
                baseURL: (provider.apiUrl && provider.apiUrl.trim()) || 'http://localhost:1234/v1',
                ...(customFetch ? { fetch: customFetch } : {}),
            });
        },
        [ModelProviderTypeEnum.HUGGINGFACE]: (provider, customFetch) => {
            return createHuggingFace(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.TOGETHERAI]: (provider, customFetch) => {
            return createTogetherAI(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.FIREWORKS]: (provider, customFetch) => {
            return createFireworks(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.VOYAGE]: (provider, customFetch) => {
            return createVoyage(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.BASETEN]: (provider, customFetch) => {
            return createBaseten(this.createRemoteOptions(provider, customFetch));
        },
        [ModelProviderTypeEnum.CUSTOM]: (provider, customFetch) => {
            return createOpenAI({
                name: provider.name,
                apiKey: provider.apiKey ?? undefined,
                baseURL: provider.apiUrl ?? undefined,
                ...(customFetch ? { fetch: customFetch } : {}),
            });
        },
    };

    constructor(
        @inject(CORETYPES.ModelProviderRepository) repository: ModelProviderRepository,
        @inject(CORETYPES.SecretStore) private readonly secretStore: SecretStore = new Base64SecretStore(),
    ) {
        this.repository = repository;
    }

    private async isDuplicate(provider: ModelProviderCreateInput): Promise<boolean> {
        const providers = await this.repository.findDuplicates(provider);
        return providers.length > 0;
    }

    // Accepts ModelProviderCreateInput directly, relying on the caller/UI for data integrity.
    public async addProvider(
        providerData: ModelProviderCreateInput,
        modelsData: NewModel[],
    ): Promise<ProviderWithModels> {
        if (!providerData.name || providerData.name.trim().length === 0) {
            throw new Error('Provider name is required.');
        }

        this.validateProviderConfig(providerData.type, providerData.config ?? {});

        // Note: Runtime validation (like checking if apiUrl is a valid URL or
        // if type is valid) must now be handled manually or by a different library.

        // 1. Check basic duplication
        if (await this.isDuplicate(providerData)) {
            throw new Error('Duplicate provider entry.');
        }

        // 2. Map input data to the final Drizzle Insert type
        const insertData: ModelProviderCreateInput = {
            name: providerData.name,
            apiKey: providerData.apiKey, // Key is plain text here
            type: providerData.type,
            config: providerData.config ?? {},
            apiUrl:
                providerData.type === ModelProviderTypeEnum.CUSTOM ? providerData.apiUrl : (providerData.apiUrl ?? ''),
        };

        // 3. Repository handles insertion and encryption
        const result = await this.repository.addProvider(insertData, modelsData);
        this.registryPromise = undefined;
        return result;
    }

    public async getProviderForId(providerId: string): Promise<ProviderWithModels | undefined> {
        return this.repository.findProviderById(providerId);
    }

    public async getProviders(input: { withApiKey: boolean }): Promise<ModelProviderLite[]> {
        const providers = await this.repository.findAll({ withApiKey: input.withApiKey });
        return providers.map(this.mapToModelProvider);
    }

    public async getProvidersWithModels(): Promise<ProviderWithModels[]> {
        return this.repository.getAllWithModels();
    }

    public async deleteProvider(providerId: string): Promise<void> {
        try {
            await this.repository.deleteProviderById(providerId);
            this.registryPromise = undefined;
        } catch (error) {
            this.logger.error('Failed to delete provider', error);
            throw error;
        }
    }

    // Remove selected model records while preserving their provider configurations.
    public async deleteModels(modelIds: string[]): Promise<void> {
        await this.repository.deleteModels(modelIds);
    }

    public async updateProvider(
        providerId: string,
        updateObject: Partial<ModelProviderCreateInput>,
        modelsData?: NewModel[],
    ): Promise<ProviderWithModels> {
        const current = await this.repository.findProviderById(providerId);
        if (!current) throw new Error('Provider not found.');
        const type = updateObject.type ?? current.type;
        this.validateProviderConfig(type, updateObject.config ?? current.config ?? {});
        const result = await this.repository.updateProvider(providerId, updateObject, modelsData);
        this.registryPromise = undefined;
        return result;
    }

    // Enforce the catalog's non-secret field definitions for every transport.
    private validateProviderConfig(type: ModelProviderTypeEnum, config: Record<string, string>): void {
        const entry = ProviderCatalogByType[type];
        if (!entry) throw new Error('Unknown provider type.');
        const fields = entry.fields ?? [];
        for (const key of Object.keys(config)) {
            if (
                !fields.some((field) => {
                    return field.key === key;
                })
            )
                throw new Error(`Unknown provider field: ${key}`);
            if (typeof config[key] !== 'string' || config[key].length > 256)
                throw new Error(`Invalid provider field: ${key}`);
        }
        for (const field of fields) {
            if (field.required && !config[field.key]?.trim()) throw new Error(`${field.label} is required.`);
        }
    }

    // Wait for the current provider snapshot, including changes made while it was loading.
    public async getModelProviderRegistry(): Promise<ProviderRegistryProvider> {
        while (true) {
            this.registryPromise ??= this.loadModelProviderRegistry();
            const pending = this.registryPromise;
            try {
                const registry = await pending;
                if (this.registryPromise === pending) return registry;
            } catch (error) {
                if (this.registryPromise !== pending) continue;
                this.registryPromise = undefined;
                this.logger.error('Failed to update model provider registry', error);
                throw error;
            }
        }
    }

    // Construct the registry only after provider credentials have been loaded.
    private async loadModelProviderRegistry(): Promise<ProviderRegistryProvider> {
        const registryObject: Record<string, ProviderV4> = {};
        const providers = await this.getProviders({ withApiKey: true });
        for (const provider of providers) {
            const factory = this.providerFactoryByType[provider.type];
            if (!factory) throw new Error(`Unknown provider: ${provider.type} , ${provider.name}`);
            registryObject[provider.name] = factory(provider);
        }
        return createProviderRegistry(registryObject);
    }

    /**
     * Resolves a single language model whose underlying HTTP transport rejects redirects.
     * Used by memory-assisted turns and draft generation so approved destinations cannot redirect elsewhere.
     */
    public async getNoRedirectLanguageModel(modelIdentifier: string) {
        const colonIndex = modelIdentifier.indexOf(':');
        if (colonIndex <= 0 || colonIndex >= modelIdentifier.length - 1) {
            throw new Error(`Invalid model identifier: ${modelIdentifier}`);
        }
        const providerName = modelIdentifier.slice(0, colonIndex);
        const modelId = modelIdentifier.slice(colonIndex + 1);
        const providers = await this.getProviders({ withApiKey: true });
        const provider = providers.find((item) => {
            return item.name === providerName;
        });
        if (!provider) {
            throw new Error(`Provider not found: ${providerName}`);
        }
        const factory = this.providerFactoryByType[provider.type];
        if (!factory) {
            throw new Error(`Unknown provider: ${provider.type} , ${provider.name}`);
        }
        return factory(provider, noRedirectFetch).languageModel(modelId);
    }

    private createLocalOptions(
        provider: ModelProviderLite,
        customFetch?: typeof globalThis.fetch,
    ): LocalProviderOptions {
        const options: LocalProviderOptions = {};
        if (provider.apiUrl && provider.apiUrl.trim() !== '') {
            options.baseURL = provider.apiUrl;
        }
        if (customFetch) {
            options.fetch = customFetch;
        }
        return options;
    }

    private createRemoteOptions(
        provider: ModelProviderLite,
        customFetch?: typeof globalThis.fetch,
    ): RemoteProviderOptions {
        const options: RemoteProviderOptions = {};
        if (provider.apiUrl && provider.apiUrl.trim() !== '') {
            options.baseURL = provider.apiUrl;
        }
        if (provider.apiKey?.trim()) {
            options.apiKey = provider.apiKey;
        }
        if (customFetch) {
            options.fetch = customFetch;
        }
        return options;
    }

    /** Maps a DB record (encrypted key) to the application model (decrypted key). */
    private mapToModelProvider = (dbRecord: ModelProviderLite): ModelProviderLite =>
        // Note: You must handle the timestamp conversion here if needed,
        // as we dropped Zod's automatic date coercion.
        {
            return {
                ...dbRecord,
                apiKey: this.decryptApiKey(dbRecord.apiKey),
                createdAt: new Date(dbRecord.createdAt),
                updatedAt: dbRecord.updatedAt ? new Date(dbRecord.updatedAt) : null,
            };
        };

    private decryptApiKey = (encryptedKey?: string): string => {
        if (!encryptedKey) {
            return '';
        }
        return this.secretStore.decrypt(encryptedKey);
    };

    private async fetchLocalModels<T>(
        url: string,
        providerName: string,
        dataKey: string,
        mapper: (item: T) => Partial<NewModel>,
    ): Promise<NewModel[]> {
        try {
            const response = await fetch(url, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' },
            });
            if (!response.ok) {
                this.logger.error(`${providerName} API Error:`, await response.text());
                return [];
            }
            const data = await response.json();
            return (data[dataKey] as T[]).map((item) => {
                return {
                    reasoning: false,
                    inputModalities: [],
                    outputModalities: [],
                    ...mapper(item),
                } as NewModel;
            });
        } catch (err) {
            this.logger.error(`${providerName} Models fetch error:`, err);
            return [];
        }
    }

    private async getModelsFromOllama(provider: ModelProviderCreateInput): Promise<NewModel[]> {
        const baseUrl = (provider.apiUrl && provider.apiUrl.trim()) || ModelProviderService.MODELS_OLLAMA_URL;
        const result = await this.fetchLocalModels<{ name: string; model: string; modified_at: number }>(
            baseUrl + '/tags',
            'Ollama',
            'models',
            (m) => {
                return {
                    name: m.name,
                    modelId: m.model,
                    releaseDate: new Date(m.modified_at),
                    lastUpdatedByProvider: new Date(m.modified_at),
                };
            },
        );

        await Promise.all(
            result.map(async (m) => {
                try {
                    const res = await fetch(baseUrl + '/show', {
                        method: 'POST',
                        body: JSON.stringify({ model: m.modelId }),
                        headers: { 'Content-Type': 'application/json' },
                    });
                    if (res.ok) {
                        const data = await res.json();
                        if (Array.isArray(data?.capabilities)) {
                            m.reasoning = data.capabilities.includes('thinking');
                        }
                        if (data && data.model_info) {
                            const ctxKey = Object.keys(data.model_info).find((k) => {
                                return k.endsWith('.context_length');
                            });
                            if (ctxKey && typeof data.model_info[ctxKey] === 'number') {
                                m.contextWindow = data.model_info[ctxKey];
                            }
                        }
                    }
                } catch (e) {
                    getCoreLogger().error(`Ollama /show failed for ${m.modelId}`, e);
                }
            }),
        );

        return result.sort((a, b) => {
            return this.compareProviderUpdateDates(a, b);
        });
    }

    private async getModelsFromLMStudio(provider: ModelProviderCreateInput): Promise<NewModel[]> {
        const baseUrl = (provider.apiUrl && provider.apiUrl.trim()) || ModelProviderService.MODELS_LMSTUDIO_URL;

        return this.fetchLocalModels<LMStudioModelPayload>(
            baseUrl.replace(/\/?$/, '') + '/v1/models',
            'LM Studio',
            'models',
            (m) => {
                return {
                    name: m.display_name || m.id || m.key || '',
                    modelId: m.key || m.id,
                    releaseDate: new Date(),
                    lastUpdatedByProvider: new Date(),
                    description: m.description || m.display_name || m.id || m.key,
                    contextWindow: m.max_context_length,
                    reasoning: !!m.capabilities?.reasoning,
                    inputModalities: m.capabilities?.vision
                        ? [ModelModalityEnum.TEXT, ModelModalityEnum.IMAGE]
                        : [ModelModalityEnum.TEXT],
                    outputModalities: [ModelModalityEnum.TEXT],
                    toolCall: !!m.capabilities?.trained_for_tool_use,
                };
            },
        );
    }

    private getModelsFromVoyage(): NewModel[] {
        const voyageModels: Array<{ id: string; name: string; description: string; contextWindow: number }> = [
            {
                id: 'voyage-4-large',
                name: 'voyage-4-large',
                description: 'Voyage AI high-performance general-purpose embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-4',
                name: 'voyage-4',
                description: 'Voyage AI flagship general-purpose embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-4-lite',
                name: 'voyage-4-lite',
                description: 'Voyage AI lightweight, fast embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-4-nano',
                name: 'voyage-4-nano',
                description: 'Voyage AI ultra-compact, low-latency embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-code-3.5',
                name: 'voyage-code-3.5',
                description: 'Voyage AI state-of-the-art code and software reasoning embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-code-3',
                name: 'voyage-code-3',
                description: 'Voyage AI code retrieval and search embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-3-large',
                name: 'voyage-3-large',
                description: 'Voyage AI large context general-purpose embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-3.5',
                name: 'voyage-3.5',
                description: 'Voyage AI general-purpose embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-3.5-lite',
                name: 'voyage-3.5-lite',
                description: 'Voyage AI optimized general-purpose embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-3',
                name: 'voyage-3',
                description: 'Voyage AI general embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-3-lite',
                name: 'voyage-3-lite',
                description: 'Voyage AI lightweight embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-finance-2',
                name: 'voyage-finance-2',
                description: 'Voyage AI domain-specific financial embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-multilingual-2',
                name: 'voyage-multilingual-2',
                description: 'Voyage AI multilingual embedding model',
                contextWindow: 32000,
            },
            {
                id: 'voyage-law-2',
                name: 'voyage-law-2',
                description: 'Voyage AI legal domain-specific embedding model',
                contextWindow: 16000,
            },
            {
                id: 'voyage-code-2',
                name: 'voyage-code-2',
                description: 'Voyage AI code search and retrieval embedding model',
                contextWindow: 16000,
            },
            {
                id: 'voyage-2',
                name: 'voyage-2',
                description: 'Voyage AI general embedding model (v2)',
                contextWindow: 4000,
            },
            {
                id: 'rerank-2.5',
                name: 'rerank-2.5',
                description: 'Voyage AI state-of-the-art document and search reranking model',
                contextWindow: 16000,
            },
            {
                id: 'rerank-2.5-lite',
                name: 'rerank-2.5-lite',
                description: 'Voyage AI fast, cost-efficient reranking model',
                contextWindow: 16000,
            },
            {
                id: 'rerank-2',
                name: 'rerank-2',
                description: 'Voyage AI general-purpose document reranking model',
                contextWindow: 16000,
            },
            {
                id: 'rerank-2-lite',
                name: 'rerank-2-lite',
                description: 'Voyage AI lightweight document reranking model',
                contextWindow: 16000,
            },
            {
                id: 'rerank-1',
                name: 'rerank-1',
                description: 'Voyage AI document reranking model',
                contextWindow: 8000,
            },
            {
                id: 'rerank-lite-1',
                name: 'rerank-lite-1',
                description: 'Voyage AI lightweight document reranking model',
                contextWindow: 8000,
            },
        ];

        return voyageModels.map((m) => {
            return {
                name: m.name,
                modelId: m.id,
                description: m.description,
                reasoning: false,
                releaseDate: new Date('2025-01-01'),
                lastUpdatedByProvider: new Date('2025-01-01'),
                attachment: false,
                toolCall: false,
                inputModalities: [ModelModalityEnum.TEXT],
                outputModalities: [ModelModalityEnum.TEXT],
                status: ModelStatusEnum.NOT_DEFINED,
                contextWindow: m.contextWindow,
                maxOutputWindow: ModelProviderService.DEFAULT_MAX_OUTPUT_WINDOW,
            };
        });
    }

    public async getModelsForProviderUsingModelsDotDev(provider: ModelProviderCreateInput): Promise<NewModel[]> {
        this.validateProviderConfig(provider.type, provider.config ?? {});
        const result: NewModel[] = [];
        const catalogEntry = ProviderCatalogByType[provider.type];
        if (!catalogEntry) {
            this.logger.warn(`Model listing is not supported for provider type: ${provider.type}.`);
            return result;
        }

        if (catalogEntry.modelsSource === 'ollama') {
            return this.getModelsFromOllama(provider);
        }

        if (catalogEntry.modelsSource === 'lmstudio') {
            return this.getModelsFromLMStudio(provider);
        }

        if (catalogEntry.modelsSource === 'voyage') {
            return this.getModelsFromVoyage();
        }

        if (catalogEntry.modelsSource === 'none') {
            this.logger.warn(`Model listing is not supported for provider type: ${provider.type}.`);
            return result;
        }

        try {
            const data = await Models.make()
                .providers()
                .catch((err) => {
                    this.logger.warn('Models.dev fetch failed; using bundled snapshot.', err);
                    return snapshotProviders;
                });
            const modelsDevKey = catalogEntry.modelsDevKey ?? provider.type;
            const modelsDict = data[modelsDevKey]?.models ?? {};
            for (const key in modelsDict) {
                const m = modelsDict[key];
                result.push({
                    name: key,
                    modelId: key,
                    description: m.name,
                    reasoning: m.reasoning,
                    releaseDate: new Date(m.release_date),
                    lastUpdatedByProvider: new Date(m.last_updated),
                    attachment: m.attachment,
                    toolCall: m.tool_call,
                    inputModalities: m.modalities.input as NewModel['inputModalities'],
                    outputModalities: m.modalities.output as NewModel['outputModalities'],
                    status: m.status === 'deprecated' ? ModelStatusEnum.DEPRECATED : ModelStatusEnum.NOT_DEFINED,
                    contextWindow: m.limit?.context ?? ModelProviderService.DEFAULT_CONTEXT_WINDOW,
                    maxOutputWindow: m.limit?.output ?? ModelProviderService.DEFAULT_MAX_OUTPUT_WINDOW,
                });
            }

            result.sort((a, b) => {
                return this.compareProviderUpdateDates(a, b);
            });
        } catch (err) {
            this.logger.error('Models.dev fetch error:', err);
        }

        return result;
    }

    private get logger(): CoreLogger {
        return getCoreLogger();
    }

    private compareProviderUpdateDates(a: NewModel, b: NewModel): number {
        return this.getProviderUpdateTime(b) >= this.getProviderUpdateTime(a) ? 1 : -1;
    }

    private getProviderUpdateTime(model: NewModel): number {
        return model.lastUpdatedByProvider?.getTime() ?? 0;
    }
}
