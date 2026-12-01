import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderManagement } from '../provider-management';

const state = vi.hoisted(() => {
    return {
        providers: [] as import('core/dto').ProviderWithModels[],
        error: null as Error | null,
        deleteModels: vi.fn().mockResolvedValue({ data: undefined }),
    };
});

vi.mock('core/providerCatalog', async (importOriginal) => {
    const catalog = await importOriginal<typeof import('core/providerCatalog')>();
    return {
        ...catalog,
        ProviderCatalog: catalog.ProviderCatalog.map((provider) => {
            return provider.name === 'OpenAI' ? { ...provider, hidden: true } : provider;
        }),
    };
});

vi.mock('@/features/providers/providers-api', () => {
    return {
        useGetProvidersQuery: () => {
            return { data: state.providers, isLoading: false, error: state.error };
        },
        useGetAvailableModelsForProviderMutation: () => {
            return [vi.fn()];
        },
        useSaveProviderMutation: () => {
            return [vi.fn()];
        },
        useDeleteModelsMutation: () => {
            return [state.deleteModels];
        },
        useDeleteProviderMutation: () => {
            return [vi.fn()];
        },
    };
});

describe('ProviderManagement', () => {
    afterEach(() => {
        state.providers = [];
        state.error = null;
        state.deleteModels.mockClear();
        return vi.unstubAllGlobals();
    });

    it('hides marked providers from the picker, including search results', () => {
        vi.stubGlobal(
            'ResizeObserver',
            class {
                // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
                observe() {}
                // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
                unobserve() {}
                // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
                disconnect() {}
            },
        );
        render(<ProviderManagement />);
        fireEvent.click(screen.getByRole('button', { name: 'Add Provider' }));

        expect(screen.queryByText('OpenAI', { exact: true })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Anthropic/ })).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'OpenAI' } });
        expect(screen.getByText('No providers match your search.')).toBeInTheDocument();
    });

    it('groups model rows by provider or model name and filters individual models', () => {
        state.providers = [
            {
                id: 'a',
                name: 'First',
                type: 'openai',
                models: [
                    { id: '1', name: 'Shared', modelId: 'shared' },
                    { id: '2', name: 'Other', modelId: 'other' },
                ],
            },
            { id: 'b', name: 'Second', type: 'openai', models: [{ id: '3', name: 'Shared', modelId: 'shared' }] },
        ] as unknown as import('core/dto').ProviderWithModels[];
        render(<ProviderManagement />);
        expect(screen.getByLabelText('Group by')).toHaveValue('none');
        expect(screen.getAllByRole('row')[1]).toHaveTextContent('Other');
        fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'type' } });
        expect(screen.getByRole('heading', { name: 'OpenAI' })).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'provider' } });
        expect(screen.getByRole('heading', { name: 'First' })).toBeInTheDocument();
        expect(screen.getAllByText('Shared')).toHaveLength(2);
        fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'model' } });
        expect(screen.getByRole('heading', { name: 'Shared' })).toBeInTheDocument();
        expect(screen.getAllByText('Second').length).toBeGreaterThan(0);
        fireEvent.change(screen.getByLabelText('Search providers or models'), { target: { value: 'other' } });
        expect(screen.getByRole('heading', { name: 'Other' })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Shared' })).not.toBeInTheDocument();
    });

    it('selects models and confirms their deletion', async () => {
        state.providers = [
            { id: 'a', name: 'First', type: 'openai', models: [{ id: '1', name: 'Alpha', modelId: 'alpha' }] },
        ] as unknown as import('core/dto').ProviderWithModels[];
        render(<ProviderManagement />);
        expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
        fireEvent.click(screen.getByRole('checkbox', { name: 'Select Alpha from First' }));
        fireEvent.click(screen.getByRole('button', { name: 'Delete (1)' }));
        expect(screen.getByRole('alertdialog')).toHaveTextContent('Delete 1 selected model');
        fireEvent.click(screen.getByRole('button', { name: 'Delete models' }));
        await waitFor(() => {
            return expect(state.deleteModels).toHaveBeenCalledWith(['1']);
        });
        await waitFor(() => {
            return expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
        });
    });

    it('shows a provider loading error without rendering the Error object or an empty state', () => {
        state.error = new Error('Provider service unavailable');
        render(<ProviderManagement />);

        expect(screen.getByRole('alert')).toHaveTextContent('Provider service unavailable');
        expect(screen.queryByText('No providers added yet.')).not.toBeInTheDocument();
    });
});
