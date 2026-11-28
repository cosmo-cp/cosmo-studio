import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderManagement } from '../provider-management';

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
            return { data: [], isLoading: false, error: new Error('Provider service unavailable') };
        },
        useGetAvailableModelsForProviderMutation: () => {
            return [vi.fn()];
        },
        useSaveProviderMutation: () => {
            return [vi.fn()];
        },
        useDeleteProviderMutation: () => {
            return [vi.fn()];
        },
    };
});

describe('ProviderManagement', () => {
    afterEach(() => {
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

    it('shows a provider loading error without rendering the Error object or an empty state', () => {
        render(<ProviderManagement />);

        expect(screen.getByRole('alert')).toHaveTextContent('Provider service unavailable');
        expect(screen.queryByText('No providers added yet.')).not.toBeInTheDocument();
    });
});
