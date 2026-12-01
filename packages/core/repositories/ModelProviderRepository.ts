import { and, eq, getTableColumns, inArray } from 'drizzle-orm';
import { inject, injectable } from 'inversify';
import { DatabaseManager } from '../database/DatabaseManager';
import { model, modelProvider } from '../database/schema/modelProviderSchema'; // Use Drizzle-derived types

import {
    Model,
    ModelProvider,
    ModelProviderCreateInput,
    ModelProviderInsert,
    ModelProviderLite,
    NewModel,
    ProviderWithModels,
} from '../dto';
import { Base64SecretStore, type SecretStore } from '../platform/SecretStore';
import { CORETYPES } from '../types/types';

@injectable()
export class ModelProviderRepository {
    private db;

    constructor(
        @inject(CORETYPES.DatabaseManager) databaseManager: DatabaseManager,
        @inject(CORETYPES.SecretStore) private readonly secretStore: SecretStore = new Base64SecretStore(),
    ) {
        this.db = databaseManager.getInstance();
    }

    public async findAll(columns: { withApiKey: boolean }): Promise<ModelProviderLite[]> {
        if (columns.withApiKey) {
            return this.db.select().from(modelProvider);
        } else {
            // biome-ignore lint/correctness/noUnusedVariables: Exclude the secret from the selected columns.
            const { apiKey, ...rest } = getTableColumns(modelProvider);
            return this.db.select({ ...rest }).from(modelProvider);
        }
    }

    public async findDuplicates(provider: ModelProviderCreateInput): Promise<ModelProvider[]> {
        return this.db
            .select()
            .from(modelProvider)
            .where(
                and(
                    eq(modelProvider.type, provider.type),
                    eq(modelProvider.apiKey, provider.apiKey),
                    eq(modelProvider.apiUrl, provider.apiUrl ?? ''),
                    eq(modelProvider.name, provider.name),
                ),
            );
    }

    public async findProviderById(id: string): Promise<ProviderWithModels | undefined> {
        return await this.db.query.modelProvider.findFirst({
            columns: {
                apiKey: false,
            },
            where: eq(modelProvider.id, id),
            with: {
                models: true,
            },
        });
    }

    public async getAllWithModels(): Promise<ProviderWithModels[]> {
        const result = await this.db.query.modelProvider.findMany({
            columns: {
                apiKey: false,
            },
            with: {
                models: true,
            },
        });
        return result;
    }

    // Accepts the type-checked input from the service
    public async addProvider(
        newProvider: ModelProviderCreateInput,
        newModels: NewModel[],
    ): Promise<ProviderWithModels> {
        // Encrypt the key before hitting the database
        const encryptedData: ModelProviderInsert = {
            ...newProvider,
            apiKey: this.encryptApiKey(newProvider.apiKey),
        };

        // biome-ignore lint/correctness/noUnusedVariables: Exclude the secret from the selected columns.
        const { apiKey, ...providerRest } = getTableColumns(modelProvider);
        // biome-ignore lint/correctness/noUnusedVariables: Exclude the secret from the selected columns.
        const { providerId, ...modelRest } = getTableColumns(model);

        return this.db.transaction(async (tx) => {
            const [savedProvider] = await tx
                .insert(modelProvider)
                .values(encryptedData)
                .returning({ ...providerRest }); // Returning the DB record (with encrypted key)
            if (newModels && newModels.length > 0) {
                const modelsWithProvider = newModels.map((newModel) => {
                    return {
                        ...newModel,
                        createdAt: new Date(),
                        updatedAt: new Date(),
                        providerId: savedProvider.id,
                    };
                });
                const savedModels = await tx
                    .insert(model)
                    .values(modelsWithProvider)
                    .returning({ ...modelRest });
                return {
                    ...savedProvider,
                    models: savedModels,
                };
            }
            return {
                ...savedProvider,
                models: [],
            };
        });
    }

    public async deleteProviderById(id: string): Promise<void> {
        await this.db.delete(modelProvider).where(eq(modelProvider.id, id));
    }

    public async updateProvider(
        providerId: string,
        updateObject: Partial<ModelProviderCreateInput>,
        newModels?: NewModel[],
    ): Promise<ProviderWithModels> {
        // biome-ignore lint/correctness/noUnusedVariables: Exclude the secret from the selected columns.
        const { apiKey, ...providerRest } = getTableColumns(modelProvider);
        const { providerId: _, ...modelRest } = getTableColumns(model);

        // If apiKey is being updated, always encrypt it before persistence.
        if (updateObject.apiKey !== undefined) {
            updateObject.apiKey = this.encryptApiKey(updateObject.apiKey);
        }

        return this.db.transaction(async (tx) => {
            const [updatedProvider] = await tx
                .update(modelProvider)
                .set(updateObject)
                .where(eq(modelProvider.id, providerId))
                .returning({ ...providerRest });

            if (newModels && newModels.length > 0) {
                // Delete existing models for this provider
                await tx.delete(model).where(eq(model.providerId, providerId));

                // Insert new models
                const modelsWithProvider = newModels.map((newModel) => {
                    return {
                        ...newModel,
                        createdAt: new Date(),
                        updatedAt: new Date(),
                        providerId: providerId,
                    };
                });
                const savedModels = await tx
                    .insert(model)
                    .values(modelsWithProvider)
                    .returning({ ...modelRest });
                return {
                    ...updatedProvider,
                    models: savedModels,
                };
            }

            // If no new models provided, fetch existing models
            const existingModels = await tx.select().from(model).where(eq(model.providerId, providerId));
            return {
                ...updatedProvider,
                models: existingModels,
            };
        });
    }

    // Delete only the requested model records without changing providers or their credentials.
    public async deleteModels(modelIds: string[]): Promise<void> {
        if (modelIds.length === 0) return;
        await this.db.delete(model).where(inArray(model.id, modelIds));
    }

    public async getModels(provider: ModelProvider): Promise<Model[]> {
        return this.db.select().from(model).where(eq(model.providerId, provider.id));
    }

    private encryptApiKey = (apiKey: string): string => {
        return this.secretStore.encrypt(apiKey);
    };
}
