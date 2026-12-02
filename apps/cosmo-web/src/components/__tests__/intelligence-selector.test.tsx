import { IntelligenceSelector } from '@/components/intelligence-selector';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

const agentThought = { loading: false, error: false, onOpenChange: vi.fn(), onChange: vi.fn(), onModelChange: vi.fn() };

describe('IntelligenceSelector', () => {
    it('links to agent settings when chat has no agents', async () => {
        const user = userEvent.setup();
        render(
            <IntelligenceSelector
                providers={[]}
                agents={[]}
                value={null}
                onChange={vi.fn()}
                agentThought={agentThought}
                reasoning={{ modelLabel: '', efforts: [], selected: null, onChange: vi.fn() }}
                showAddAgent
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Agent' }));
        expect(await screen.findByRole('link', { name: 'Add agent' })).toHaveAttribute('href', '/settings/agents');
    });

    it('does not offer to add an agent when the empty state is not enabled', async () => {
        const user = userEvent.setup();
        render(
            <IntelligenceSelector
                providers={[]}
                agents={[]}
                value={null}
                onChange={vi.fn()}
                agentThought={agentThought}
                reasoning={{ modelLabel: '', efforts: [], selected: null, onChange: vi.fn() }}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Agent' }));
        expect(await screen.findByText('No agents found.')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Add agent' })).not.toBeInTheDocument();
    });

    it('links to provider settings when chat has no providers', async () => {
        const user = userEvent.setup();
        const onModelOpenChange = vi.fn();
        function ControlledSelector() {
            const [open, setOpen] = useState(false);
            return (
                <IntelligenceSelector
                    providers={[]}
                    agents={[]}
                    value={null}
                    onChange={vi.fn()}
                    modelOpen={open}
                    onModelOpenChange={(nextOpen) => {
                        onModelOpenChange(nextOpen);
                        setOpen(nextOpen);
                    }}
                    agentThought={agentThought}
                    reasoning={{ modelLabel: '', efforts: [], selected: null, onChange: vi.fn() }}
                    showAddProvider
                />
            );
        }
        render(<ControlledSelector />);

        await user.click(screen.getByRole('button', { name: 'Model' }));
        expect(await screen.findByText('No providers added yet.')).toBeInTheDocument();
        const addProviderLink = screen.getByRole('link', { name: 'Add provider' });
        expect(addProviderLink).toHaveAttribute('href', '/settings/provider');

        addProviderLink.addEventListener('click', (event) => {
            event.preventDefault();
        });
        await user.click(addProviderLink);
        expect(onModelOpenChange).toHaveBeenLastCalledWith(false);
        expect(screen.queryByRole('link', { name: 'Add provider' })).not.toBeInTheDocument();
    });

    it('does not offer to add a provider when the empty state is not enabled', async () => {
        const user = userEvent.setup();
        render(
            <IntelligenceSelector
                providers={[]}
                agents={[]}
                value={null}
                onChange={vi.fn()}
                agentThought={agentThought}
                reasoning={{ modelLabel: '', efforts: [], selected: null, onChange: vi.fn() }}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Model' }));
        await user.click(screen.getByRole('button', { name: 'Change model, Select model' }));
        expect(await screen.findByText('No models found.')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Add provider' })).not.toBeInTheDocument();
    });

    it('links to provider settings without reasoning when showAddProvider is enabled', async () => {
        const user = userEvent.setup();
        render(<IntelligenceSelector providers={[]} agents={[]} value={null} onChange={vi.fn()} showAddProvider />);

        await user.click(screen.getByRole('button', { name: 'Model' }));
        expect(await screen.findByRole('link', { name: 'Add provider' })).toHaveAttribute('href', '/settings/provider');
    });
});
