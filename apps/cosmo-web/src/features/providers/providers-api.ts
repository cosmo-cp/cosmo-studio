import { useBackendMutation, useBackendQuery } from '@/lib/store/backend-hooks';
import type { ModelProviderCreateInput, NewModel } from 'core/dto';

const providerKeys = {
    list: ['providers', 'list'] as const,
};

export function useGetProvidersQuery() {
    return useBackendQuery(providerKeys.list, (appDataSource) => {
        return appDataSource.modelProvider.getProvidersWithModels();
    });
}

export function useGetAvailableModelsForProviderMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to load models for this provider',
        run: (appDataSource, provider: ModelProviderCreateInput) => {
            return appDataSource.modelProvider.getAvailableModelsFromProviders(provider);
        },
    });
}

export function useSaveProviderMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to save provider',
        run: (
            appDataSource,
            payload:
                | { providerId: string; providerData: Partial<ModelProviderCreateInput>; models: NewModel[] }
                | { providerData: ModelProviderCreateInput; models: NewModel[] },
        ) => {
            return 'providerId' in payload
                ? appDataSource.modelProvider.updateProvider(payload.providerId, payload.providerData, payload.models)
                : appDataSource.modelProvider.addProvider(payload.providerData, payload.models);
        },
        revalidate: async (_arg, _result, { revalidateKeys }) => {
            await revalidateKeys([providerKeys.list]);
        },
    });
}

export function useDeleteProviderMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to delete provider',
        run: (appDataSource, providerId: string) => {
            return appDataSource.modelProvider.deleteProvider(providerId);
        },
        revalidate: async (_arg, _result, { revalidateKeys }) => {
            await revalidateKeys([providerKeys.list]);
        },
    });
}

// Remove only the selected model records and refresh provider-backed views.
export function useDeleteModelsMutation() {
    return useBackendMutation({
        errorMessage: 'Failed to delete models',
        run: (appDataSource, modelIds: string[]) => {
            return appDataSource.modelProvider.deleteModels(modelIds);
        },
        revalidate: async (_arg, _result, { revalidateKeys }) => {
            await revalidateKeys([providerKeys.list]);
        },
    });
}
