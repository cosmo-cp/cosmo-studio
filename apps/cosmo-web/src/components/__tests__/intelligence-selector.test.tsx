/**
 * Unit tests for the unified `IntelligenceSelector` component.
 *
 * Verifies that Model and Agent share the searchable `<Popover>` + `<Command>` UI
 * across all callers, supports reasoning and ACP agent option panels (including
 * `allowDefault`, unavailable saved values, disabled messages, and workspace controls),
 * and generates unique input IDs when multiple instances are mounted.
 */
import { IntelligenceSelector, intelligenceSelectorGroupClass } from '@/components/intelligence-selector';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AcpAgentView, ProviderWithModels } from 'core/dto';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(() => {
    HTMLElement.prototype.scrollIntoView = vi.fn();
});

const agentThought = { loading: false, error: false, onOpenChange: vi.fn(), onChange: vi.fn(), onModelChange: vi.fn() };

const sampleProviders = [
    {
        name: 'openai',
        type: 'openai',
        models: [
            { modelId: 'gpt-5', name: 'GPT-5', reasoning: true },
            { modelId: 'gpt-4o', name: 'GPT-4o', reasoning: false },
        ],
    },
] as unknown as ProviderWithModels[];

const sampleAgents = [
    { id: 'agent-1', name: 'Coding Agent', enabled: true },
    { id: 'agent-2', name: 'Research Agent', enabled: true },
    { id: 'agent-3', name: 'Disabled Agent', enabled: false },
] as AcpAgentView[];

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

    it('uses the same searchable Command popover for agents without agentThought', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(
            <IntelligenceSelector
                providers={sampleProviders}
                agents={sampleAgents}
                value={null}
                onChange={onChange}
                showAddAgent
                groupLabel="Choose model or agent"
            />,
        );

        const group = screen.getByLabelText('Choose model or agent');
        expect(group).toHaveClass(...intelligenceSelectorGroupClass.split(' '));

        await user.click(screen.getByRole('button', { name: 'Agent' }));
        const searchInput = await screen.findByPlaceholderText('Search agents...');
        expect(screen.queryByRole('menuitemradio')).not.toBeInTheDocument();
        await user.type(searchInput, 'Research');
        expect(screen.queryByRole('option', { name: 'Coding Agent' })).not.toBeInTheDocument();
        await user.click(screen.getByRole('option', { name: 'Research Agent' }));
        expect(onChange).toHaveBeenCalledWith('agent:agent-2');
        expect(screen.queryByPlaceholderText('Search agents...')).not.toBeInTheDocument();
    });

    it('links to agent settings inside the shared popover without agentThought', async () => {
        const user = userEvent.setup();
        render(<IntelligenceSelector providers={[]} agents={[]} value={null} onChange={vi.fn()} showAddAgent />);

        await user.click(screen.getByRole('button', { name: 'Agent' }));
        expect(await screen.findByText('No agents added yet.')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Add agent' })).toHaveAttribute('href', '/settings/agents');
    });

    it('supports model search and direct selection without reasoning', async () => {
        const user = userEvent.setup();
        const onChange = vi.fn();
        render(
            <IntelligenceSelector
                providers={sampleProviders}
                agents={sampleAgents}
                value="openai:gpt-5"
                onChange={onChange}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Model' }));
        await user.type(await screen.findByPlaceholderText('Search models...'), '4o');
        await user.click(screen.getByRole('option', { name: 'GPT-4o' }));
        expect(onChange).toHaveBeenCalledWith('openai:gpt-4o');
        expect(screen.queryByPlaceholderText('Search models...')).not.toBeInTheDocument();
    });

    it('renders the reasoning effort slider and clears back to default', async () => {
        const user = userEvent.setup();
        const onEffortChange = vi.fn();
        render(
            <IntelligenceSelector
                providers={sampleProviders}
                agents={sampleAgents}
                value="openai:gpt-5"
                onChange={vi.fn()}
                reasoning={{
                    modelLabel: 'GPT-5',
                    efforts: ['low', 'medium', 'high'],
                    selected: 'medium',
                    defaultLabel: 'Provider default',
                    onChange: onEffortChange,
                }}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Model' }));
        const slider = await screen.findByRole('slider', { name: 'Effort' });
        expect(slider).toHaveValue('2');
        fireEvent.change(slider, { target: { value: '3' } });
        expect(onEffortChange).toHaveBeenLastCalledWith('high');
        fireEvent.change(slider, { target: { value: '0' } });
        expect(onEffortChange).toHaveBeenLastCalledWith(null);
    });

    it('supports allowDefault, unavailable saved values, and reset controls for agent options', async () => {
        const user = userEvent.setup();
        const onModelChange = vi.fn();
        const onEffortChange = vi.fn();
        render(
            <IntelligenceSelector
                providers={sampleProviders}
                agents={sampleAgents}
                value="agent:agent-1"
                onChange={vi.fn()}
                agentThought={{
                    agentSelected: true,
                    modelOption: {
                        id: 'model',
                        currentValue: 'basic',
                        options: [{ value: 'basic', name: 'Basic' }],
                    },
                    modelValue: 'legacy-model',
                    savedModelUnavailable: true,
                    option: {
                        id: 'thought',
                        currentValue: 'low',
                        options: [{ value: 'low', name: 'Low' }],
                    },
                    value: 'max',
                    savedEffortUnavailable: true,
                    allowDefault: true,
                    defaultLabel: 'Agent default',
                    loading: false,
                    error: false,
                    onModelChange: onModelChange,
                    onChange: onEffortChange,
                }}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Agent' }));
        expect(await screen.findByRole('option', { name: 'legacy-model (unavailable)' })).toBeInTheDocument();
        fireEvent.change(screen.getByRole('combobox', { name: 'Model' }), { target: { value: '' } });
        expect(onModelChange).toHaveBeenCalledWith('');

        expect(screen.getByText('max (unavailable)')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Reset to agent default' }));
        expect(onEffortChange).toHaveBeenCalledWith('');
    });

    it('shows disabled message and workspace control inside the Agent popover', async () => {
        const user = userEvent.setup();
        const { rerender } = render(
            <IntelligenceSelector
                providers={sampleProviders}
                agents={sampleAgents}
                value="agent:agent-3"
                onChange={vi.fn()}
                agentThought={{
                    agentSelected: true,
                    disabledMessage: 'Enable this agent to load options.',
                    loading: false,
                    error: false,
                    onModelChange: vi.fn(),
                    onChange: vi.fn(),
                }}
            />,
        );

        await user.click(screen.getByRole('button', { name: 'Agent' }));
        expect(await screen.findByText('Enable this agent to load options.')).toBeInTheDocument();
        expect(screen.queryByRole('combobox', { name: 'Model' })).not.toBeInTheDocument();

        rerender(
            <IntelligenceSelector
                providers={sampleProviders}
                agents={sampleAgents}
                value="agent:agent-1"
                onChange={vi.fn()}
                agentThought={{
                    agentSelected: true,
                    needsWorkspace: true,
                    workspaceControl: <button type="button">Pick workspace</button>,
                    loading: false,
                    error: false,
                    onModelChange: vi.fn(),
                    onChange: vi.fn(),
                }}
            />,
        );
        expect(await screen.findByRole('button', { name: 'Pick workspace' })).toBeInTheDocument();
        expect(screen.getByText('Select workspace')).toBeInTheDocument();
    });

    it('assigns unique control IDs when multiple selectors are mounted simultaneously', async () => {
        const user = userEvent.setup();
        render(
            <>
                <IntelligenceSelector
                    providers={sampleProviders}
                    agents={sampleAgents}
                    value="openai:gpt-5"
                    onChange={vi.fn()}
                    reasoning={{
                        modelLabel: 'GPT-5',
                        efforts: ['low', 'high'],
                        selected: 'low',
                        onChange: vi.fn(),
                    }}
                />
                <IntelligenceSelector
                    providers={sampleProviders}
                    agents={sampleAgents}
                    value="openai:gpt-5"
                    onChange={vi.fn()}
                    reasoning={{
                        modelLabel: 'GPT-5',
                        efforts: ['low', 'high'],
                        selected: 'high',
                        onChange: vi.fn(),
                    }}
                />
            </>,
        );

        const modelButtons = screen.getAllByRole('button', { name: 'Model' });
        await user.click(modelButtons[0]);
        const firstSlider = await screen.findByRole('slider', { name: 'Effort' });
        const firstId = firstSlider.id;

        await user.click(modelButtons[1]);
        const secondSlider = await screen.findByRole('slider', { name: 'Effort' });
        expect(secondSlider.id).not.toBe(firstId);
    });

    it('renders without an outer wrapper when embedded is true', () => {
        const { container } = render(
            <IntelligenceSelector
                embedded
                providers={sampleProviders}
                agents={sampleAgents}
                value={null}
                onChange={vi.fn()}
            />,
        );

        expect(container.firstElementChild?.tagName).toBe('BUTTON');
    });
});
