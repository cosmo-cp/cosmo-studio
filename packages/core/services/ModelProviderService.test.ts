import { createProviderRegistry } from 'ai';
import { createBaseten } from '@ai-sdk/baseten';
import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { createFireworks } from '@ai-sdk/fireworks';
import { createTogetherAI } from '@ai-sdk/togetherai';
import { createVoyage } from '@ai-sdk/voyage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ModelProviderTypeEnum } from '../database/schema/modelProviderSchema';
import type { ModelProviderCreateInput } from '../dto';
import { setCoreLogger } from '../platform/CoreLogger';
import type { SecretStore } from '../platform/SecretStore';
import type { ModelProviderRepository } from '../repositories/ModelProviderRepository';
import { ModelProviderService } from './ModelProviderService';

const logger = {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
};

const secretStore: SecretStore = {
    isEncryptionAvailable: () => {
        return true;
    },
    encrypt: (value) => {
        return Buffer.from(value, 'utf-8').toString('base64');
    },
    decrypt: vi.fn(() => {
        return 'decrypted-key';
    }),
};

vi.mock('@ai-sdk/amazon-bedrock', () => {
    return {
        createAmazonBedrock: vi.fn(() => {
            return 'bedrock-provider';
        }),
    };
});

vi.mock('@ai-sdk/anthropic', () => {
    return {
        createAnthropic: vi.fn(() => {
            return 'anthropic-provider';
        }),
    };
});

vi.mock('@ai-sdk/baseten', () => {
    return {
        createBaseten: vi.fn(() => {
            return 'baseten-provider';
        }),
    };
});

vi.mock('@ai-sdk/fireworks', () => {
    return {
        createFireworks: vi.fn(() => {
            return 'fireworks-provider';
        }),
    };
});

vi.mock('@ai-sdk/baseten', () => {
    return {
        createBaseten: vi.fn(() => {
            return 'baseten-provider';
        }),
    };
});

vi.mock('@ai-sdk/google', () => {
    return {
        createGoogleGenerativeAI: vi.fn(() => {
            return 'google-provider';
        }),
    };
});

vi.mock('@ai-sdk/openai', () => {
    return {
        createOpenAI: vi.fn(() => {
            return 'openai-provider';
        }),
    };
});

vi.mock('@ai-sdk/togetherai', () => {
    return {
        createTogetherAI: vi.fn(() => {
            return 'togetherai-provider';
        }),
    };
});

vi.mock('@ai-sdk/voyage', () => {
    return {
        createVoyage: vi.fn(() => {
            return 'voyage-provider';
        }),
    };
});

vi.mock('ai-sdk-ollama', () => {
    return {
        createOllama: vi.fn(() => {
            return 'ollama-provider';
        }),
    };
});

vi.mock('ai', () => {
    return {
        createProviderRegistry: vi.fn(() => {
            return 'registry';
        }),
    };
});

describe('ModelProviderService', () => {
    let repository: ModelProviderRepository;

    beforeEach(() => {
        setCoreLogger(logger);
        repository = {
            findDuplicates: vi.fn().mockResolvedValue([]),
            addProvider: vi.fn(),
            findProviderById: vi.fn(),
            findAll: vi.fn().mockResolvedValue([]),
            getAllWithModels: vi.fn(),
            deleteProviderById: vi.fn(),
            updateProvider: vi.fn(),
        } as unknown as ModelProviderRepository;
    });

    afterEach(() => {
        vi.clearAllMocks();
        vi.unstubAllGlobals();
    });

    it('waits for the initial provider load and shares it between callers', async () => {
        let resolveLoad!: (providers: never[]) => void;
        repository.findAll = vi.fn().mockReturnValue(
            new Promise((resolve) => {
                resolveLoad = resolve;
            }),
        );
        const service = new ModelProviderService(repository, secretStore);
        const first = service.getModelProviderRegistry();
        const second = service.getModelProviderRegistry();
        expect(createProviderRegistry).not.toHaveBeenCalled();
        resolveLoad([]);
        await expect(first).resolves.toBe('registry');
        await expect(second).resolves.toBe('registry');
        expect(repository.findAll).toHaveBeenCalledTimes(1);
    });

    it('retries a failed registry load', async () => {
        repository.findAll = vi.fn().mockRejectedValueOnce(new Error('database unavailable')).mockResolvedValueOnce([]);
        const service = new ModelProviderService(repository, secretStore);
        await expect(service.getModelProviderRegistry()).rejects.toThrow('database unavailable');
        await expect(service.getModelProviderRegistry()).resolves.toBe('registry');
    });

    it('reloads when a provider changes during an in-flight load', async () => {
        let resolveLoad!: (providers: never[]) => void;
        repository.findAll = vi
            .fn()
            .mockReturnValueOnce(
                new Promise((resolve) => {
                    resolveLoad = resolve;
                }),
            )
            .mockResolvedValueOnce([]);
        repository.deleteProviderById = vi.fn().mockResolvedValue(undefined);
        const service = new ModelProviderService(repository, secretStore);
        const pending = service.getModelProviderRegistry();
        await service.deleteProvider('id');
        resolveLoad([]);
        await pending;
        expect(repository.findAll).toHaveBeenCalledTimes(2);
    });

    it('registers Bedrock with its decrypted API key and custom endpoint', async () => {
        repository.findAll = vi.fn().mockResolvedValue([
            {
                type: ModelProviderTypeEnum.BEDROCK,
                name: 'Bedrock',
                apiKey: 'encrypted-key',
                apiUrl: 'https://bedrock.example.com',
                config: { region: 'us-east-1' },
                createdAt: new Date(),
                updatedAt: null,
            },
        ]);
        await new ModelProviderService(repository, secretStore).getModelProviderRegistry();
        await vi.waitFor(() => {
            return expect(createAmazonBedrock).toHaveBeenCalledWith({
                apiKey: 'decrypted-key',
                baseURL: 'https://bedrock.example.com',
                region: 'us-east-1',
            });
        });
    });

    it('requires Bedrock region and rejects unrecognized provider fields', async () => {
        const service = new ModelProviderService(repository, secretStore);
        const provider: ModelProviderCreateInput = {
            name: 'Bedrock',
            type: ModelProviderTypeEnum.BEDROCK,
            apiKey: 'key',
        };
        await expect(service.addProvider(provider, [])).rejects.toThrow('AWS region is required');
        await expect(
            service.addProvider({ ...provider, config: { region: 'us-east-1', extra: 'x' } }, []),
        ).rejects.toThrow('Unknown provider field');
        expect(repository.addProvider).not.toHaveBeenCalled();
    });

    it('validates updates against stored configuration', async () => {
        repository.findProviderById = vi
            .fn()
            .mockResolvedValue({ type: ModelProviderTypeEnum.BEDROCK, config: { region: 'us-east-1' } });
        repository.updateProvider = vi.fn().mockResolvedValue({});
        const service = new ModelProviderService(repository, secretStore);
        await service.updateProvider('id', { name: 'New name' }, []);
        expect(repository.updateProvider).toHaveBeenCalledWith('id', { name: 'New name' }, []);
        await expect(service.updateProvider('id', { config: { region: ' ' } }, [])).rejects.toThrow(
            'AWS region is required',
        );
    });

    it('rejects duplicate provider entries', async () => {
        repository.findDuplicates = vi.fn().mockResolvedValue([{}]);
        const service = new ModelProviderService(repository, secretStore);

        const provider: ModelProviderCreateInput = {
            name: 'OpenAI',
            apiKey: 'secret',
            type: ModelProviderTypeEnum.OPENAI,
            apiUrl: '',
        };

        await expect(service.addProvider(provider, [])).rejects.toThrow('Duplicate provider entry.');
        expect(repository.addProvider).not.toHaveBeenCalled();
    });

    it('requires provider names when adding providers', async () => {
        const service = new ModelProviderService(repository, secretStore);
        const provider: ModelProviderCreateInput = {
            name: '   ',
            apiKey: 'secret',
            type: ModelProviderTypeEnum.OPENAI,
            apiUrl: '',
        };

        await expect(service.addProvider(provider, [])).rejects.toThrow('Provider name is required.');
        expect(repository.addProvider).not.toHaveBeenCalled();
    });

    it('decrypts api keys when reading providers', async () => {
        const encryptedKey = Buffer.from('secret').toString('base64');
        repository.findAll = vi.fn().mockResolvedValue([
            {
                id: 'provider-id',
                name: 'Provider',
                apiKey: encryptedKey,
                apiUrl: '',
                type: ModelProviderTypeEnum.OPENAI,
                createdAt: '2024-01-01T00:00:00Z',
                updatedAt: null,
            },
        ]);
        const service = new ModelProviderService(repository, secretStore);

        const providers = await service.getProviders({ withApiKey: true });

        expect(providers[0].apiKey).toBe('decrypted-key');
        expect(providers[0].createdAt).toBeInstanceOf(Date);
    });

    it('skips custom providers when listing models', async () => {
        const service = new ModelProviderService(repository, secretStore);
        const provider: ModelProviderCreateInput = {
            name: 'Custom',
            apiKey: '',
            type: ModelProviderTypeEnum.CUSTOM,
            apiUrl: 'https://custom.example',
        };

        const result = await service.getModelsForProviderUsingModelsDotDev(provider);

        expect(result).toEqual([]);
        expect(logger.warn).toHaveBeenCalledWith('Model listing is not supported for provider type: custom.');
    });

    it('maps models.dev responses for remote providers', async () => {
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            text: async () => {
                return JSON.stringify({
                    openai: {
                        models: {
                            'gpt-4': {
                                name: 'GPT-4',
                                reasoning: true,
                                release_date: '2024-01-01',
                                last_updated: '2024-02-01',
                                attachment: true,
                                tool_call: true,
                                modalities: {
                                    input: ['text'],
                                    output: ['text'],
                                },
                            },
                        },
                    },
                });
            },
        });
        vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch);
        const service = new ModelProviderService(repository, secretStore);

        const provider: ModelProviderCreateInput = {
            name: 'OpenAI',
            apiKey: '',
            type: ModelProviderTypeEnum.OPENAI,
            apiUrl: '',
        };

        const result = await service.getModelsForProviderUsingModelsDotDev(provider);

        expect(result).toHaveLength(1);
        expect(result[0].modelId).toBe('gpt-4');
        expect(result[0].reasoning).toBe(true);
        expect(result[0].inputModalities).toEqual(['text']);
    });

    it('uses the bundled models.dev snapshot when the request fails', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
        const service = new ModelProviderService(repository, secretStore);
        const result = await service.getModelsForProviderUsingModelsDotDev({
            name: 'OpenAI',
            apiKey: '',
            type: ModelProviderTypeEnum.OPENAI,
            apiUrl: '',
        });

        expect(result.length).toBeGreaterThan(0);
        expect(
            result.some((model) => {
                return model.modelId;
            }),
        ).toBe(true);
        expect(logger.warn).toHaveBeenCalledWith('Models.dev fetch failed; using bundled snapshot.', expect.any(Error));
    });

    it('rethrows provider deletion failures so renderer can surface errors', async () => {
        const service = new ModelProviderService(repository, secretStore);
        const error = new Error('delete failed');
        repository.deleteProviderById = vi.fn().mockRejectedValue(error);

        await expect(service.deleteProvider('provider-id')).rejects.toThrow('delete failed');
        expect(logger.error).toHaveBeenCalledWith('Failed to delete provider', error);
    });

    it('creates togetherai provider using remote options', async () => {
        const encryptedKey = Buffer.from('together-secret').toString('base64');
        repository.findAll = vi.fn().mockResolvedValue([
            {
                id: 'together-id',
                name: 'Together AI',
                apiKey: encryptedKey,
                apiUrl: 'https://api.together.xyz/v1',
                type: ModelProviderTypeEnum.TOGETHERAI,
                createdAt: '2024-01-01T00:00:00Z',
                updatedAt: null,
            },
        ]);
        await new ModelProviderService(repository, secretStore).getModelProviderRegistry();

        expect(createTogetherAI).toHaveBeenCalledWith({
            apiKey: 'decrypted-key',
            baseURL: 'https://api.together.xyz/v1',
        });
    });

    it('creates fireworks provider using remote options', async () => {
        const encryptedKey = Buffer.from('fireworks-secret').toString('base64');
        repository.findAll = vi.fn().mockResolvedValue([
            {
                id: 'fireworks-id',
                name: 'Fireworks AI',
                apiKey: encryptedKey,
                apiUrl: 'https://api.fireworks.ai/inference/v1',
                type: ModelProviderTypeEnum.FIREWORKS,
                createdAt: '2024-01-01T00:00:00Z',
                updatedAt: null,
            },
        ]);
        await new ModelProviderService(repository, secretStore).getModelProviderRegistry();

        expect(createFireworks).toHaveBeenCalledWith({
            apiKey: 'decrypted-key',
            baseURL: 'https://api.fireworks.ai/inference/v1',
        });
    });

    it('creates baseten provider using remote options', async () => {
        const encryptedKey = Buffer.from('baseten-secret').toString('base64');
        repository.findAll = vi.fn().mockResolvedValue([
            {
                id: 'baseten-id',
                name: 'Baseten',
                apiKey: encryptedKey,
                apiUrl: '',
                type: ModelProviderTypeEnum.BASETEN,
                createdAt: '2024-01-01T00:00:00Z',
                updatedAt: null,
            },
        ]);
        await new ModelProviderService(repository, secretStore).getModelProviderRegistry();

        expect(createBaseten).toHaveBeenCalledWith({
            apiKey: 'decrypted-key',
        });
    });

    it('loads Baseten models from the bundled models.dev snapshot', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
        const service = new ModelProviderService(repository, secretStore);

        const result = await service.getModelsForProviderUsingModelsDotDev({
            name: 'Baseten',
            apiKey: 'test-key',
            type: ModelProviderTypeEnum.BASETEN,
            apiUrl: '',
        });

        expect(result.length).toBeGreaterThan(0);
        expect(
            result.some((model) => {
                return model.modelId.includes('/');
            }),
        ).toBe(true);
    });

    it('creates voyage provider using remote options', async () => {
        const encryptedKey = Buffer.from('voyage-secret').toString('base64');
        repository.findAll = vi.fn().mockResolvedValue([
            {
                id: 'voyage-id',
                name: 'Voyage AI',
                apiKey: encryptedKey,
                apiUrl: 'https://api.voyageai.com/v1',
                type: ModelProviderTypeEnum.VOYAGE,
                createdAt: '2024-01-01T00:00:00Z',
                updatedAt: null,
            },
        ]);
        await new ModelProviderService(repository, secretStore).getModelProviderRegistry();

        expect(createVoyage).toHaveBeenCalledWith({
            apiKey: 'decrypted-key',
            baseURL: 'https://api.voyageai.com/v1',
        });
    });

    it('records Ollama thinking capabilities from model discovery', async () => {
        vi.stubGlobal(
            'fetch',
            vi
                .fn()
                .mockResolvedValueOnce({
                    ok: true,
                    json: async () => {
                        return { models: [{ name: 'thinker', model: 'thinker', modified_at: 1 }] };
                    },
                })
                .mockResolvedValueOnce({
                    ok: true,
                    json: async () => {
                        return { capabilities: ['completion', 'thinking'], model_info: {} };
                    },
                }),
        );
        const service = new ModelProviderService(repository, secretStore);
        const models = await service.getModelsForProviderUsingModelsDotDev({
            name: 'Ollama',
            apiKey: '',
            type: ModelProviderTypeEnum.OLLAMA,
            apiUrl: '',
        });
        expect(models[0].reasoning).toBe(true);
    });

    it('returns voyage models for voyage provider', async () => {
        const service = new ModelProviderService(repository, secretStore);
        const result = await service.getModelsForProviderUsingModelsDotDev({
            name: 'Voyage AI',
            apiKey: 'test-key',
            type: ModelProviderTypeEnum.VOYAGE,
            apiUrl: '',
        });

        expect(result.length).toBeGreaterThan(0);
        expect(
            result.some((m) => {
                return m.modelId === 'voyage-4';
            }),
        ).toBe(true);
        expect(
            result.some((m) => {
                return m.modelId === 'rerank-2.5';
            }),
        ).toBe(true);
    });

    it('creates baseten provider using remote options', async () => {
        const encryptedKey = Buffer.from('baseten-secret').toString('base64');
        repository.findAll = vi.fn().mockResolvedValue([
            {
                id: 'baseten-id',
                name: 'Baseten',
                apiKey: encryptedKey,
                apiUrl: 'https://inference.baseten.co/v1',
                type: ModelProviderTypeEnum.BASETEN,
                createdAt: '2024-01-01T00:00:00Z',
                updatedAt: null,
            },
        ]);
        await new ModelProviderService(repository, secretStore).getModelProviderRegistry();

        expect(createBaseten).toHaveBeenCalledWith({
            apiKey: 'decrypted-key',
            baseURL: 'https://inference.baseten.co/v1',
        });
    });

    it('returns models for baseten provider from snapshot fallback', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
        const service = new ModelProviderService(repository, secretStore);
        const result = await service.getModelsForProviderUsingModelsDotDev({
            name: 'Baseten',
            apiKey: 'test-key',
            type: ModelProviderTypeEnum.BASETEN,
            apiUrl: '',
        });

        expect(result.length).toBeGreaterThan(0);
        expect(
            result.some((m) => {
                return m.modelId.includes('DeepSeek');
            }),
        ).toBe(true);
    });
});
