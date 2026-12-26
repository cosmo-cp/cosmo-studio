import { StoreProvider } from '@/app/store-provider';
import { PersonaList } from '@/components/persona-list';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { fireEvent, render, screen } from '@testing-library/react';
import type { AcpAgentView, Persona, ProviderWithModels, SkillManifest } from 'core/dto';
import React from 'react';
import { beforeAll, describe, expect, it } from 'vitest';

const mockPersona: Persona = {
    id: '11111111-1111-4111-8111-111111111111',
    organizationId: null,
    userId: null,
    name: 'EGM Architect',
    role: 'Lead Architect',
    description: 'Expert in Elephant-Goldfish Model',
    details: 'System prompt instructions',
    systemPrompt: 'System prompt instructions',
    avatarUrl: null,
    modelIdentifier: 'anthropic:claude-3-7-sonnet',
    temperature: 0.2,
    reasoningEffort: 'high',
    agentModel: null,
    agentThoughtLevel: null,
    skills: ['egm-bootstrap'],
    toolAccessMode: 'custom',
    allowedMcpServers: [],
    allowedTools: [],
    webSearchEnabled: true,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
};

const mockSkill: SkillManifest = {
    name: 'egm-bootstrap',
    description: 'Bootstrap codebase with EGM architecture',
    path: '/repos/cosmocp-desktop/skills/egm-bootstrap',
    isBuiltIn: false,
};

beforeAll(() => {
    global.ResizeObserver = class ResizeObserver {
        // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
        observe() {}
        // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
        unobserve() {}
        // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
        disconnect() {}
    };
});

describe('PersonaList component', () => {
    it('renders persona list with role, model, and skill badges', async () => {
        const appDataSource = createMockAppDataSource({
            persona: {
                getAll: async () => {
                    return [mockPersona];
                },
            },
            skill: {
                getAll: async () => {
                    return [mockSkill];
                },
            },
        });

        render(
            <StoreProvider appDataSource={appDataSource}>
                <PersonaList />
            </StoreProvider>,
        );

        expect(await screen.findByText('EGM Architect')).toBeInTheDocument();
        expect(screen.queryByText('Lead Architect')).not.toBeInTheDocument();
        expect(screen.getByText('anthropic:claude-3-7-sonnet')).toBeInTheDocument();
        expect(screen.getByText('egm-bootstrap')).toBeInTheDocument();
        expect(screen.getByText('Custom tools')).toBeInTheDocument();
    });

    it('shows an agent name in the list and editor', async () => {
        const appDataSource = createMockAppDataSource({
            persona: {
                getAll: async () => {
                    return [{ ...mockPersona, modelIdentifier: 'agent:agent-1' }];
                },
            },
            acpAgent: {
                getAll: async () => {
                    return [{ id: 'agent-1', name: 'Coding Agent', enabled: true } as AcpAgentView];
                },
            },
        });
        render(
            <StoreProvider appDataSource={appDataSource}>
                <PersonaList />
            </StoreProvider>,
        );
        expect(await screen.findByText('Coding Agent')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Edit EGM Architect' }));
        const tab = screen.getByRole('tab', { name: 'Intelligence' });
        fireEvent.pointerDown(tab, { button: 0, ctrlKey: false });
        fireEvent.keyDown(tab, { key: 'Enter' });
        fireEvent.click(tab);
        expect(await screen.findAllByText('Coding Agent')).toHaveLength(2);
        expect(screen.queryByText('agent:agent-1')).not.toBeInTheDocument();
    });

    it('opens dialog with Identity, Intelligence, Skills, and Tools tabs', async () => {
        const appDataSource = createMockAppDataSource({
            persona: {
                getAll: async () => {
                    return [mockPersona];
                },
            },
            skill: {
                getAll: async () => {
                    return [mockSkill];
                },
            },
        });

        render(
            <StoreProvider appDataSource={appDataSource}>
                <PersonaList />
            </StoreProvider>,
        );

        const addBtn = await screen.findByRole('button', { name: /add persona/i });
        fireEvent.click(addBtn);

        expect(screen.getByRole('tab', { name: /identity/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /intelligence/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /skills/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /tools/i })).toBeInTheDocument();

        // Switch to Intelligence tab
        const intelligenceTab = screen.getByRole('tab', { name: /intelligence/i });
        fireEvent.pointerDown(intelligenceTab, { button: 0, ctrlKey: false });
        fireEvent.keyDown(intelligenceTab, { key: 'Enter' });
        fireEvent.click(intelligenceTab);
        expect(await screen.findByText(/model or agent \(required\)/i)).toBeInTheDocument();
        expect(screen.queryByText(/temperature/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/reasoning effort/i)).not.toBeInTheDocument();

        // Switch to Skills tab
        const skillsTab = screen.getByRole('tab', { name: /skills/i });
        fireEvent.pointerDown(skillsTab, { button: 0, ctrlKey: false });
        fireEvent.keyDown(skillsTab, { key: 'Enter' });
        fireEvent.click(skillsTab);
        expect(await screen.findByText('Specialized Agent Skills')).toBeInTheDocument();
        const skillOption = await screen.findByRole('checkbox', { name: /egm-bootstrap/i });
        expect(skillOption).toHaveAttribute('aria-checked', 'false');
        fireEvent.keyDown(skillOption, { key: 'x' });
        expect(skillOption).toHaveAttribute('aria-checked', 'false');
        fireEvent.keyDown(skillOption, { key: ' ' });
        expect(skillOption).toHaveAttribute('aria-checked', 'true');
        fireEvent.keyDown(skillOption, { key: 'Enter' });
        expect(skillOption).toHaveAttribute('aria-checked', 'false');

        // Switch to Tools tab
        const toolsTab = screen.getByRole('tab', { name: /tools/i });
        fireEvent.pointerDown(toolsTab, { button: 0, ctrlKey: false });
        fireEvent.keyDown(toolsTab, { key: 'Enter' });
        fireEvent.click(toolsTab);
        expect(await screen.findByText('Tool Access Mode')).toBeInTheDocument();
        expect(screen.queryByText('Exa Web Search')).not.toBeInTheDocument();
    });

    it('lets users select agent model and effort options and saves them', async () => {
        let updatedPayload: unknown = null;
        const getOptionsCalls: unknown[] = [];
        const appDataSource = createMockAppDataSource({
            persona: {
                getAll: async () => {
                    return [
                        {
                            ...mockPersona,
                            modelIdentifier: 'agent:agent-1',
                            reasoningEffort: null,
                            agentModel: null,
                            agentThoughtLevel: null,
                        },
                    ];
                },
                update: async (_id, input) => {
                    updatedPayload = input;
                    return { ...mockPersona, ...input } as Persona;
                },
            },
            acpAgent: {
                getAll: async () => {
                    return [
                        {
                            id: 'agent-1',
                            name: 'Coding Agent',
                            enabled: true,
                            defaultCwd: '/repo',
                            defaultWorkspaceId: null,
                        } as AcpAgentView,
                    ];
                },
                getOptions: async (input) => {
                    getOptionsCalls.push(input);
                    return {
                        models: [
                            {
                                id: 'model',
                                currentValue: 'basic',
                                options: [
                                    { value: 'basic', name: 'Basic' },
                                    { value: 'advanced', name: 'Advanced' },
                                ],
                            },
                        ],
                        thoughts: [
                            {
                                id: 'thought',
                                currentValue: 'low',
                                options:
                                    input.agentModel?.value === 'advanced'
                                        ? [
                                              { value: 'low', name: 'Low' },
                                              { value: 'deep', name: 'Deep' },
                                          ]
                                        : [
                                              { value: 'low', name: 'Low' },
                                              { value: 'high', name: 'High' },
                                          ],
                            },
                        ],
                    };
                },
            },
        });

        render(
            <StoreProvider appDataSource={appDataSource}>
                <PersonaList />
            </StoreProvider>,
        );

        expect(await screen.findByText('Coding Agent')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Edit EGM Architect' }));
        const tab = screen.getByRole('tab', { name: 'Intelligence' });
        fireEvent.pointerDown(tab, { button: 0, ctrlKey: false });
        fireEvent.keyDown(tab, { key: 'Enter' });
        fireEvent.click(tab);

        expect(screen.queryByRole('combobox', { name: 'Model' })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Agent' }));

        const modelSelect = await screen.findByRole('combobox', { name: 'Model' });
        expect(await screen.findByRole('option', { name: 'Advanced' })).toBeInTheDocument();
        fireEvent.change(modelSelect, { target: { value: 'advanced' } });

        const effortSlider = await screen.findByRole('slider', { name: 'Effort' });
        expect(effortSlider).toHaveAttribute('max', '2');
        fireEvent.change(effortSlider, { target: { value: '2' } });

        expect(getOptionsCalls).toEqual([
            { agentId: 'agent-1', workspaceId: null, cwd: '/repo' },
            { agentId: 'agent-1', workspaceId: null, cwd: '/repo', agentModel: { id: 'model', value: 'advanced' } },
        ]);

        fireEvent.click(screen.getByRole('button', { name: 'Update persona' }));
        await screen.findByText('Coding Agent');
        expect(updatedPayload).toMatchObject({
            modelIdentifier: 'agent:agent-1',
            reasoningEffort: null,
            agentModel: { id: 'model', value: 'advanced' },
            agentThoughtLevel: { id: 'thought', value: 'deep' },
        });
    });

    it('shows unavailable saved agent options and prompts for a workspace when agent has none', async () => {
        const appDataSource = createMockAppDataSource({
            persona: {
                getAll: async () => {
                    return [
                        {
                            ...mockPersona,
                            modelIdentifier: 'agent:agent-1',
                            reasoningEffort: null,
                            agentModel: { id: 'model', value: 'legacy-model' },
                            agentThoughtLevel: { id: 'thought', value: 'max' },
                        },
                    ];
                },
            },
            acpAgent: {
                getAll: async () => {
                    return [
                        {
                            id: 'agent-1',
                            name: 'Coding Agent',
                            enabled: true,
                            defaultCwd: null,
                            defaultWorkspaceId: null,
                        } as AcpAgentView,
                    ];
                },
            },
        });

        render(
            <StoreProvider appDataSource={appDataSource}>
                <PersonaList />
            </StoreProvider>,
        );

        expect(await screen.findByText('legacy-model · max')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Edit EGM Architect' }));
        const tab = screen.getByRole('tab', { name: 'Intelligence' });
        fireEvent.pointerDown(tab, { button: 0, ctrlKey: false });
        fireEvent.keyDown(tab, { key: 'Enter' });
        fireEvent.click(tab);

        expect(screen.queryByRole('combobox', { name: 'Model' })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Agent' }));

        expect(await screen.findByText(/select a workspace to discover/i)).toBeInTheDocument();
        expect(screen.getByRole('combobox', { name: 'Model' })).toHaveValue('legacy-model');
        expect(screen.getByText('max')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reset to agent default' })).toBeInTheDocument();
    });

    it('configures provider reasoning effort inside the shared Model popover', async () => {
        let updatedPayload: unknown = null;
        const appDataSource = createMockAppDataSource({
            persona: {
                getAll: async () => {
                    return [mockPersona];
                },
                update: async (_id, input) => {
                    updatedPayload = input;
                    return { ...mockPersona, ...input } as Persona;
                },
            },
            modelProvider: {
                getProvidersWithModels: async () => {
                    return [
                        {
                            name: 'anthropic',
                            type: 'anthropic',
                            models: [{ modelId: 'claude-3-7-sonnet', name: 'Claude 3.7 Sonnet', reasoning: true }],
                        },
                    ] as unknown as ProviderWithModels[];
                },
            },
        });

        render(
            <StoreProvider appDataSource={appDataSource}>
                <PersonaList />
            </StoreProvider>,
        );

        expect(await screen.findByText('EGM Architect')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Edit EGM Architect' }));
        const tab = screen.getByRole('tab', { name: 'Intelligence' });
        fireEvent.pointerDown(tab, { button: 0, ctrlKey: false });
        fireEvent.keyDown(tab, { key: 'Enter' });
        fireEvent.click(tab);

        expect(screen.queryByRole('combobox', { name: /reasoning effort/i })).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Model' }));
        const effortSlider = await screen.findByRole('slider', { name: 'Effort' });
        fireEvent.change(effortSlider, { target: { value: '1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Update persona' }));
        await screen.findByText('EGM Architect');
        expect(updatedPayload).toMatchObject({
            modelIdentifier: 'anthropic:claude-3-7-sonnet',
            reasoningEffort: 'low',
        });
    });
});
