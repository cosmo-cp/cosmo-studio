import { ModelProviderTypeEnum } from 'core/database/schema/modelProviderSchema';
import type { ModelProviderCreateInput, ModelProviderLite, NewModel, ProviderWithModels } from 'core/dto';
import { ModelProviderService } from 'core/services/ModelProviderService';
import { CORETYPES } from 'core/types/types';
import { inject, injectable } from 'inversify';
import { z } from 'zod';
import { IpcController, IpcHandler } from '../ipc/Decorators';
import { Controller } from './Controller';

const providerFields = {
    type: z.enum(ModelProviderTypeEnum),
    name: z.string().trim().min(1).max(256),
    apiKey: z.string().max(16384),
    apiUrl: z.string().max(2048).nullish(),
    config: z.record(z.string().min(1).max(128), z.string().max(256)).optional(),
};
const modelProviderCreateInputSchema = z.strictObject(providerFields);
const newModelsSchema = z.array(z.custom<NewModel>());
const modelProviderUpdateSchema = z.strictObject(providerFields).partial();

@injectable()
@IpcController('modelProvider')
export class ModelProviderController implements Controller {
    constructor(
        @inject(CORETYPES.ModelProviderService)
        private modelProviderService: ModelProviderService,
    ) {}

    @IpcHandler('addProvider', z.tuple([modelProviderCreateInputSchema, newModelsSchema]))
    public async addProvider(providerData: ModelProviderCreateInput, models: NewModel[]): Promise<ProviderWithModels> {
        return this.modelProviderService.addProvider(providerData, models);
    }

    @IpcHandler('getProviderForId', z.tuple([z.string().min(1)]))
    public async getProviderForId(providerId: string): Promise<ProviderWithModels | undefined> {
        return this.modelProviderService.getProviderForId(providerId);
    }

    @IpcHandler('getProviders', z.tuple([]))
    public async getProviders(): Promise<ModelProviderLite[]> {
        return this.modelProviderService.getProviders({ withApiKey: false });
    }

    @IpcHandler('getProvidersWithModels', z.tuple([]))
    public async getProvidersWithModels(): Promise<ProviderWithModels[]> {
        return this.modelProviderService.getProvidersWithModels();
    }

    @IpcHandler('deleteProvider', z.tuple([z.string().min(1)]))
    public async deleteProvider(providerId: string): Promise<void> {
        return this.modelProviderService.deleteProvider(providerId);
    }

    // Allow clients to remove specific configured models across providers.
    @IpcHandler('deleteModels', z.tuple([z.array(z.string().uuid()).min(1).max(1000)]))
    public async deleteModels(modelIds: string[]): Promise<void> {
        return this.modelProviderService.deleteModels(modelIds);
    }

    @IpcHandler('updateProvider', z.tuple([z.string().min(1), modelProviderUpdateSchema, newModelsSchema]))
    public async updateProvider(
        providerId: string,
        updateObject: Partial<ModelProviderCreateInput>,
        modelsData: NewModel[],
    ): Promise<ProviderWithModels> {
        return this.modelProviderService.updateProvider(providerId, updateObject, modelsData);
    }

    @IpcHandler('getAvailableModelsFromProviders', z.tuple([modelProviderCreateInputSchema]))
    public async getAvailableModelsFromProviders(provider: ModelProviderCreateInput): Promise<NewModel[]> {
        return this.modelProviderService.getModelsForProviderUsingModelsDotDev(provider);
    }
}
