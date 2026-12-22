import { StoreProvider } from '@/app/store-provider';
import { MultimodalInput } from '@/components/multimodal-input';
import { TooltipProvider } from '@/components/ui/tooltip';
import { WEB_SEARCH_NONE_OPTION_ID } from '@/lib/web-search-options';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessage } from 'ai';
import { AcpAgentInstallStatusEnum, AcpAgentSourceEnum } from 'core/database/schema/acpAgentSchema';
import { ModelProviderTypeEnum, ModelStatusEnum } from 'core/database/schema/modelProviderSchema';
import { WebSearchProviderTypeEnum } from 'core/database/schema/webSearchConfigSchema';
import type { AcpAgentView, Chat, Persona, ProviderWithModels, WebSearchConfigView } from 'core/dto';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

class ResizeObserverMock {
    // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
    observe() {}

    // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
    unobserve() {}

    // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
    disconnect() {}
}

function buildChat(overrides: Partial<Chat> = {}): Chat {
    return {
        id: 'chat-1',
        organizationId: null,
        userId: null,
        createdAt: new Date('2026-03-18T00:00:00.000Z'),
        updatedAt: new Date('2026-03-18T00:00:00.000Z'),
        title: 'Chat 1',
        pinned: false,
        pinnedAt: null,
        selectedProvider: 'Primary Provider',
        selectedModelId: 'model-a',
        selectedPersonaId: null,
        selectedAgentId: null,
        selectedRuntime: 'model',
        selected: true,
        lastMessage: null,
        lastMessageAt: null,
        workspaceId: null,
        ...overrides,
    };
}

function buildProvider(): ProviderWithModels {
    return {
        id: 'provider-1',
        organizationId: null,
        userId: null,
        createdAt: new Date('2026-03-18T00:00:00.000Z'),
        updatedAt: null,
        type: ModelProviderTypeEnum.OPENAI,
        name: 'Primary Provider',
        apiKey: 'secret',
        apiUrl: null,
        models: [
            {
                id: 'model-1',
                organizationId: null,
                userId: null,
                createdAt: new Date('2026-03-18T00:00:00.000Z'),
                updatedAt: null,
                name: 'Model A',
                modelId: 'model-a',
                description: null,
                reasoning: false,
                attachment: false,
                toolCall: true,
                status: ModelStatusEnum.NOT_DEFINED,
                inputModalities: [],
                outputModalities: [],
                releaseDate: null,
                lastUpdatedByProvider: null,
                contextWindow: null,
                maxOutputWindow: null,
            },
        ],
    };
}

function buildPersona(overrides: Partial<Persona> = {}): Persona {
    return {
        id: 'persona-1',
        organizationId: null,
        userId: null,
        name: 'Research Assistant',
        role: null,
        description: null,
        avatarUrl: null,
        details: 'Focus on structured analysis.',
        systemPrompt: null,
        modelIdentifier: null,
        temperature: null,
        reasoningEffort: null,
        agentModel: null,
        agentThoughtLevel: null,
        skills: [],
        toolAccessMode: 'all',
        allowedMcpServers: [],
        allowedTools: [],
        webSearchEnabled: true,
        createdAt: new Date('2026-03-18T00:00:00.000Z'),
        updatedAt: new Date('2026-03-18T00:00:00.000Z'),
        ...overrides,
    };
}

describe('MultimodalInput', () => {
    beforeEach(() => {
        vi.stubGlobal('ResizeObserver', ResizeObserverMock);
        HTMLElement.prototype.hasPointerCapture = vi.fn(() => {
            return false;
        });
        HTMLElement.prototype.setPointerCapture = vi.fn();
        HTMLElement.prototype.releasePointerCapture = vi.fn();
        HTMLElement.prototype.scrollIntoView = vi.fn();
    });

    it('offers to add a persona when none have been created', async () => {
        const user = userEvent.setup();
        const getAll = vi.fn().mockResolvedValue([]);
        render(
            <TooltipProvider>
                <StoreProvider appDataSource={createMockAppDataSource({ persona: { getAll: getAll } })}>
                    <MultimodalInput
                        chat={buildChat()}
                        messages={[]}
                        status="ready"
                        sendMessage={vi.fn()}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );
        await waitFor(() => {
            return expect(getAll).toHaveBeenCalled();
        });
        await user.click(screen.getByRole('button', { name: 'Persona' }));
        expect(await screen.findByRole('menuitem', { name: 'Add persona' })).toHaveAttribute(
            'href',
            '/settings/persona',
        );
        expect(screen.getByText('No personas available.')).toBeInTheDocument();
    });

    it('keeps a dismissed assistant task hidden after cancelling and saving local drafts', async () => {
        const user = userEvent.setup();
        const send = vi.fn();
        const create = vi.fn().mockResolvedValue({ id: 'saved', title: 'Reviewed' });
        const getProvidersWithModels = vi.fn().mockResolvedValue([buildProvider()]);
        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        task: { create: create },
                        modelProvider: { getProvidersWithModels: getProvidersWithModels },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat({ selectedProvider: null, selectedModelId: null })}
                        messages={[
                            {
                                id: 'reply',
                                role: 'assistant',
                                parts: [],
                                metadata: {
                                    taskDraft: {
                                        requestId: crypto.randomUUID(),
                                        title: 'Assistant proposal',
                                        description: 'Earlier request',
                                    },
                                },
                            },
                        ]}
                        status="ready"
                        sendMessage={send}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        expect(await screen.findByTestId('task-title-input')).toHaveValue('Assistant proposal');
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        const input = screen.getByRole('textbox');
        fireEvent.change(input, { target: { value: '/task First' } });
        fireEvent.submit(input.closest('form')!);
        await user.click(await screen.findByRole('button', { name: 'Cancel' }));
        expect(screen.queryByTestId('task-title-input')).not.toBeInTheDocument();
        expect(create).not.toHaveBeenCalled();
        fireEvent.change(input, { target: { value: '/task Review changes' } });
        fireEvent.submit(input.closest('form')!);
        const title = await screen.findByTestId('task-title-input');
        fireEvent.change(title, { target: { value: 'Reviewed' } });
        await user.click(screen.getByText('Enter a folder path'));
        fireEvent.change(screen.getByTestId('task-workspace-input'), { target: { value: '/example' } });
        await user.click(screen.getByTestId('submit-create-task'));
        expect(await screen.findByText('View task')).toHaveAttribute('href', '/tasks?task=saved');
        expect(screen.queryByTestId('task-title-input')).not.toBeInTheDocument();
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({
                title: 'Reviewed',
                description: 'Review changes',
                requestId: expect.any(String),
            }),
        );
        expect(send).not.toHaveBeenCalled();
    });
    it('offers to add a provider when none have been configured', async () => {
        const user = userEvent.setup();
        const getProvidersWithModels = vi.fn().mockResolvedValue([]);
        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: { getProvidersWithModels: getProvidersWithModels },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat({ selectedProvider: null, selectedModelId: null })}
                        messages={[]}
                        status="ready"
                        sendMessage={vi.fn()}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );
        await waitFor(() => {
            return expect(getProvidersWithModels).toHaveBeenCalled();
        });
        await user.click(screen.getByRole('button', { name: 'Model' }));
        expect(await screen.findByText('No providers added yet.')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Add provider' })).toHaveAttribute('href', '/settings/provider');
    });

    it('shows No models found without Add provider when a provider exists but search has no match', async () => {
        const user = userEvent.setup();
        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat()}
                        messages={[]}
                        status="ready"
                        sendMessage={vi.fn()}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );
        await screen.findByText('Model A');
        await user.click(screen.getByRole('button', { name: 'Model' }));
        await user.click(screen.getByRole('button', { name: 'Change model, Model A' }));
        await user.type(screen.getByPlaceholderText('Search models...'), 'nonexistent-model');
        expect(await screen.findByText('No models found.')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Add provider' })).not.toBeInTheDocument();
    });

    it('lets a user set reasoning effort for the next chat request', async () => {
        const user = userEvent.setup();
        const sendMessage = vi.fn().mockResolvedValue(undefined);
        const provider = buildProvider();
        provider.models[0].reasoning = true;
        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [provider];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat()}
                        messages={[]}
                        status="ready"
                        sendMessage={sendMessage}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );
        await screen.findByText('Model A');
        await user.click(screen.getByRole('button', { name: 'Model' }));
        await user.click(screen.getByRole('button', { name: 'Change model, Model A' }));
        expect(screen.getByPlaceholderText('Search models...')).toBeInTheDocument();
        await user.click(screen.getByRole('option', { name: /Model A/ }));
        expect(screen.getByRole('button', { name: 'Change model, Model A' })).toBeInTheDocument();
        fireEvent.change(screen.getByRole('slider', { name: 'Effort' }), { target: { value: '3' } });
        expect(screen.getByRole('slider', { name: 'Effort' })).toHaveAttribute('aria-valuetext', 'high');
        await user.click(screen.getByRole('button', { name: 'Model' }));
        await user.type(screen.getByRole('textbox'), 'Hello{Enter}');
        await waitFor(() => {
            return expect(sendMessage).toHaveBeenCalledWith(
                expect.objectContaining({ text: 'Hello' }),
                expect.objectContaining({ metadata: expect.objectContaining({ reasoningEffort: 'high' }) }),
            );
        });
    });

    it('sends an attached file as a data URL when Enter is pressed', async () => {
        const user = userEvent.setup();
        const sendMessage = vi.fn(async () => {
            return undefined;
        });
        vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:attachment');
        // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
            blob: async () => {
                return new Blob(['hello'], { type: 'text/plain' });
            },
        } as Response);
        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat()}
                        messages={[]}
                        status="ready"
                        sendMessage={sendMessage}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );
        expect(await screen.findByText('Model A')).toBeInTheDocument();
        await user.upload(
            screen.getByLabelText('Upload files'),
            new File(['hello'], 'hello.txt', { type: 'text/plain' }),
        );
        expect(screen.getByText('hello.txt')).toBeInTheDocument();
        await user.type(screen.getByRole('textbox'), 'Read this{Enter}');
        await waitFor(() => {
            return expect(sendMessage).toHaveBeenCalledWith(
                expect.objectContaining({
                    text: 'Read this',
                    files: [expect.objectContaining({ filename: 'hello.txt', url: 'data:text/plain;base64,aGVsbG8=' })],
                }),
                expect.anything(),
            );
        });
        await waitFor(() => {
            return expect(revoke).toHaveBeenCalledWith('blob:attachment');
        });
        fetchMock.mockRestore();
    });

    it('clears a submitted draft immediately and keeps a new draft while the response is pending', async () => {
        const user = userEvent.setup();
        let finishResponse: () => void = () => {
            return undefined;
        };
        const sendMessage = vi.fn(() => {
            return new Promise<void>((resolve) => {
                finishResponse = resolve;
            });
        });
        render(
            <TooltipProvider>
                <StoreProvider appDataSource={createMockAppDataSource()}>
                    <MultimodalInput
                        chat={buildChat()}
                        messages={[]}
                        status="ready"
                        sendMessage={sendMessage}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );
        const input = screen.getByRole('textbox');
        await user.type(input, 'First message{Enter}');
        await waitFor(() => {
            return expect(sendMessage).toHaveBeenCalled();
        });
        expect(input).toHaveValue('');
        await user.type(input, 'Next draft');
        finishResponse();
        expect(input).toHaveValue('Next draft');
    });

    it('allows ACP agent MCP tools to be excluded from a message', async () => {
        const user = userEvent.setup();
        const sendMessage = vi.fn().mockResolvedValue(undefined);
        const agent = {
            id: 'agent-1',
            name: 'Agent',
            enabled: true,
            defaultCwd: '/workspace',
            defaultWorkspaceId: null,
            mcpServerIds: [],
        } as unknown as AcpAgentView;
        const server = { id: 'server-1', name: 'Server', enabled: true } as never;
        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        acpAgent: {
                            getAll: async () => {
                                return [agent];
                            },
                        },
                        mcpServer: {
                            getAll: async () => {
                                return [server];
                            },
                            getServerTools: async () => {
                                return [{ name: 'read' }, { name: 'write' }];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat({ selectedRuntime: 'agent', selectedAgentId: 'agent-1' })}
                        messages={[]}
                        status="ready"
                        sendMessage={sendMessage}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );
        const toolsButton = await screen.findByRole('button', { name: /tools/i });
        await user.click(toolsButton);
        await user.click(await screen.findByRole('checkbox', { name: 'Server: write' }));
        await user.click(toolsButton);
        await user.type(screen.getByRole('textbox'), 'Read this{Enter}');
        await waitFor(() => {
            return expect(sendMessage).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({
                    metadata: expect.objectContaining({
                        runtime: 'agent',
                        mcpTools: [{ serverId: 'server-1', name: 'read' }],
                    }),
                }),
            );
        });
    });

    it('hides tool controls and ignores previous exclusions for a selected persona', async () => {
        const user = userEvent.setup();
        const sendMessage = vi.fn().mockResolvedValue(undefined);
        const persona = buildPersona({ modelIdentifier: 'Primary Provider:model-a', toolAccessMode: 'none' });
        const dataSource = createMockAppDataSource({
            persona: {
                getAll: async () => {
                    return [persona];
                },
            },
            mcpServer: {
                getAll: async () => {
                    return [{ id: 'server-1', name: 'Server', enabled: true }] as never;
                },
                getServerTools: async () => {
                    return [{ name: 'read' }, { name: 'write' }];
                },
            },
        });
        function Composer() {
            const [chat, setChat] = useState(buildChat());
            return (
                <MultimodalInput
                    chat={chat}
                    messages={[]}
                    status="ready"
                    sendMessage={sendMessage}
                    onModelChange={vi.fn()}
                    onAgentChange={vi.fn()}
                    onPersonaChange={(id) => {
                        setChat((current) => {
                            return { ...current, selectedPersonaId: id };
                        });
                    }}
                    onWebSearchChange={vi.fn()}
                    selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                />
            );
        }
        render(
            <TooltipProvider>
                <StoreProvider appDataSource={dataSource}>
                    <Composer />
                </StoreProvider>
            </TooltipProvider>,
        );
        const toolsButton = screen.getByRole('button', { name: /tools/i });
        await user.click(toolsButton);
        await user.click(await screen.findByRole('checkbox', { name: 'Server: write' }));
        await user.click(toolsButton);
        await user.click(screen.getByRole('button', { name: 'Persona' }));
        await user.click(await screen.findByRole('menuitemradio', { name: persona.name }));
        expect(screen.queryByRole('button', { name: /tools/i })).not.toBeInTheDocument();
        await user.type(screen.getByRole('textbox'), 'Hello{Enter}');
        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalled();
        });
        expect(sendMessage.mock.calls[0][1].metadata).not.toHaveProperty('mcpTools');
    });

    it('selects an agent or clears it from the Agent menu', async () => {
        const user = userEvent.setup();
        const onAgentChange = vi.fn();
        const agent: AcpAgentView = {
            id: 'agent-1',
            organizationId: null,
            userId: null,
            name: 'Test Agent',
            description: null,
            source: AcpAgentSourceEnum.CUSTOM,
            registryId: null,
            version: null,
            command: 'test-agent',
            args: [],
            envKeys: [],
            defaultCwd: '/workspace',
            defaultWorkspaceId: null,
            authMethodId: null,
            enabled: true,
            installStatus: AcpAgentInstallStatusEnum.INSTALLED,
            mcpServerIds: [],
            metadata: {},
            createdAt: new Date(),
            updatedAt: new Date(),
        };
        const nextAgent = { ...agent, id: 'agent-2', name: 'Second Agent' };

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        acpAgent: {
                            getAll: async () => {
                                return [agent, nextAgent];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat({ selectedRuntime: 'agent', selectedAgentId: agent.id })}
                        hideWebSearchControls
                        messages={[]}
                        status="ready"
                        sendMessage={vi.fn(async () => {
                            return undefined;
                        })}
                        onModelChange={vi.fn()}
                        onAgentChange={onAgentChange}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        const trigger = screen.getByRole('button', { name: 'Agent' });
        expect(trigger).toHaveAttribute('aria-pressed', 'true');
        expect(await screen.findByText('Test Agent')).toBeInTheDocument();

        await user.click(trigger);
        expect(screen.getByText('Agent default')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Change agent, Test Agent' }));
        await user.click(await screen.findByRole('option', { name: nextAgent.name }));
        expect(onAgentChange).toHaveBeenLastCalledWith(nextAgent.id, 'agent');

        await user.click(screen.getByRole('button', { name: 'Change agent, Test Agent' }));
        expect(screen.queryByRole('option', { name: 'None' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /agent workspace/i })).toHaveTextContent(/default workspace/i);
    });

    it('shows web search choices from the shared app data source and reports selection changes', async () => {
        const user = userEvent.setup();
        const onWebSearchChange = vi.fn();
        const sendMessage = vi.fn(async () => {
            return undefined;
        });
        const exaConfig: WebSearchConfigView = {
            id: 'exa-config-1',
            createdAt: new Date('2026-03-18T00:00:00.000Z'),
            updatedAt: new Date('2026-03-18T01:00:00.000Z'),
            type: WebSearchProviderTypeEnum.EXA,
            enabled: true,
            hasApiKey: true,
        };

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                        persona: {
                            getAll: async () => {
                                return [buildPersona()];
                            },
                        },
                        webSearch: {
                            getConfig: async () => {
                                return exaConfig;
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat()}
                        messages={[] as UIMessage[]}
                        status="ready"
                        sendMessage={sendMessage}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={onWebSearchChange}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        await waitFor(() => {
            expect(screen.getByRole('combobox', { name: /web search/i })).toBeInTheDocument();
        });

        await user.click(screen.getByRole('combobox', { name: /web search/i }));
        expect(await screen.findByRole('option', { name: /disabled/i })).toBeInTheDocument();

        await user.click(screen.getByRole('option', { name: /exa web search/i }));
        expect(onWebSearchChange).toHaveBeenCalledWith(WebSearchProviderTypeEnum.EXA);
    });

    it('shows the persona selector as @ when personas are available', async () => {
        const user = userEvent.setup();
        const onPersonaChange = vi.fn();

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                        persona: {
                            getAll: async () => {
                                return [buildPersona()];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat()}
                        messages={[] as UIMessage[]}
                        status="ready"
                        sendMessage={vi.fn(async () => {
                            return undefined;
                        })}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={onPersonaChange}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        const personaTrigger = await screen.findByRole('button', { name: /persona/i });
        expect(personaTrigger).toHaveAttribute('aria-pressed', 'false');

        await user.click(personaTrigger);
        await user.click(await screen.findByRole('menuitemradio', { name: /research assistant/i }));

        expect(onPersonaChange).toHaveBeenCalledWith('persona-1');
    });

    it('shows the selected persona name when a persona is active', async () => {
        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                        persona: {
                            getAll: async () => {
                                return [buildPersona()];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat({
                            selectedPersonaId: 'persona-1',
                        })}
                        messages={[] as UIMessage[]}
                        status="ready"
                        sendMessage={vi.fn(async () => {
                            return undefined;
                        })}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        const personaTrigger = await screen.findByRole('button', { name: /persona/i });
        expect(personaTrigger).toHaveAttribute('aria-pressed', 'true');
        expect(await screen.findByText('Research Assistant')).toBeInTheDocument();
    });

    it('shows an empty persona selector and leaves @ input untouched', async () => {
        const user = userEvent.setup();
        const sendMessage = vi.fn(async () => {
            return undefined;
        });

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat()}
                        messages={[] as UIMessage[]}
                        status="ready"
                        sendMessage={sendMessage}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        await waitFor(() => {
            expect(screen.getByRole('button', { name: /persona/i })).toBeInTheDocument();
        });

        await user.type(screen.getByRole('textbox'), '@research');
        await user.click(screen.getByRole('button', { name: /submit/i }));

        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalledWith(
                {
                    text: '@research',
                    files: [],
                },
                {
                    metadata: {
                        modelId: 'Primary Provider:model-a',
                        runtime: 'model',
                        agentId: null,
                        agentCwd: null,
                        workspaceId: null,
                        personaId: null,
                        webSearchOptionId: null,
                    },
                },
            );
        });
    });

    it('hides agent controls and falls back to model submission when configured', async () => {
        const user = userEvent.setup();
        const sendMessage = vi.fn(async () => {
            return undefined;
        });

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                        persona: {
                            getAll: async () => {
                                return [buildPersona()];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat({
                            selectedAgentId: 'agent-1',
                            selectedRuntime: 'agent',
                        })}
                        hideAgentControls
                        messages={[] as UIMessage[]}
                        status="ready"
                        sendMessage={sendMessage}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        await waitFor(() => {
            expect(screen.queryByRole('button', { name: 'Agent' })).not.toBeInTheDocument();
            expect(screen.queryByLabelText(/agent workspace/i)).not.toBeInTheDocument();
        });

        await user.type(screen.getByRole('textbox'), 'Use the model runtime');
        await user.click(screen.getByRole('button', { name: /submit/i }));

        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalledWith(
                {
                    text: 'Use the model runtime',
                    files: [],
                },
                {
                    metadata: {
                        modelId: 'Primary Provider:model-a',
                        runtime: 'model',
                        agentId: null,
                        agentCwd: null,
                        workspaceId: null,
                        personaId: null,
                        webSearchOptionId: null,
                    },
                },
            );
        });
    });

    it('hides web search controls and submits without web search metadata when configured', async () => {
        const user = userEvent.setup();
        const sendMessage = vi.fn(async () => {
            return undefined;
        });
        const exaConfig: WebSearchConfigView = {
            id: 'exa-config-1',
            createdAt: new Date('2026-03-18T00:00:00.000Z'),
            updatedAt: new Date('2026-03-18T01:00:00.000Z'),
            type: WebSearchProviderTypeEnum.EXA,
            enabled: true,
            hasApiKey: true,
        };

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                        persona: {
                            getAll: async () => {
                                return [buildPersona()];
                            },
                        },
                        webSearch: {
                            getConfig: async () => {
                                return exaConfig;
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat()}
                        hideWebSearchControls
                        messages={[] as UIMessage[]}
                        status="ready"
                        sendMessage={sendMessage}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WebSearchProviderTypeEnum.EXA}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        await waitFor(() => {
            expect(screen.queryByRole('combobox', { name: /web search/i })).not.toBeInTheDocument();
        });

        await user.type(screen.getByRole('textbox'), 'Do not use web search');
        await user.click(screen.getByRole('button', { name: /submit/i }));

        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalledWith(
                {
                    text: 'Do not use web search',
                    files: [],
                },
                {
                    metadata: {
                        modelId: 'Primary Provider:model-a',
                        runtime: 'model',
                        agentId: null,
                        agentCwd: null,
                        workspaceId: null,
                        personaId: null,
                        webSearchOptionId: null,
                    },
                },
            );
        });
    });

    it.each([
        { current: 'ws-1', chatWorkspace: null, defaultWorkspace: null, expected: undefined },
        { current: 'ws-1', chatWorkspace: null, defaultWorkspace: 'ws-2', expected: undefined },
        { current: null, chatWorkspace: 'ws-1', defaultWorkspace: 'ws-2', expected: undefined },
        { current: null, chatWorkspace: null, defaultWorkspace: 'ws-2', expected: 'ws-2' },
    ])(
        'preserves the current workspace when choosing an agent',
        async ({ current, chatWorkspace, defaultWorkspace, expected }) => {
            const user = userEvent.setup();
            const onWorkspaceChange = vi.fn();
            const onAgentChange = vi.fn();
            const agent = {
                id: 'agent-1',
                name: 'Workspace Agent',
                enabled: true,
                defaultWorkspaceId: defaultWorkspace,
                defaultCwd: null,
            } as AcpAgentView;
            render(
                <TooltipProvider>
                    <StoreProvider
                        appDataSource={createMockAppDataSource({
                            acpAgent: {
                                getAll: async () => {
                                    return [agent];
                                },
                            },
                        })}
                    >
                        <MultimodalInput
                            chat={buildChat({ workspaceId: chatWorkspace })}
                            selectedWorkspaceId={current}
                            onWorkspaceChange={onWorkspaceChange}
                            hideWebSearchControls
                            messages={[]}
                            status="ready"
                            sendMessage={vi.fn()}
                            onModelChange={vi.fn()}
                            onAgentChange={onAgentChange}
                            onPersonaChange={vi.fn()}
                            onWebSearchChange={vi.fn()}
                            selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                        />
                    </StoreProvider>
                </TooltipProvider>,
            );
            await user.click(screen.getByRole('button', { name: 'Agent' }));
            await user.click(await screen.findByText('Workspace Agent'));
            expect(onAgentChange).toHaveBeenLastCalledWith('agent-1', 'agent');
            if (expected) expect(onWorkspaceChange).toHaveBeenCalledWith(expected);
            else expect(onWorkspaceChange).not.toHaveBeenCalled();
        },
    );

    it('renders workspace selector and submits with workspaceId in agent mode', async () => {
        const user = userEvent.setup();
        const sendMessage = vi.fn(async () => {
            return undefined;
        });
        const agent: AcpAgentView = {
            id: 'agent-1',
            organizationId: null,
            userId: null,
            name: 'Workspace Agent',
            description: null,
            source: AcpAgentSourceEnum.CUSTOM,
            registryId: null,
            version: null,
            command: 'test-agent',
            args: [],
            envKeys: [],
            defaultCwd: null,
            defaultWorkspaceId: 'ws-1',
            authMethodId: null,
            enabled: true,
            installStatus: AcpAgentInstallStatusEnum.INSTALLED,
            mcpServerIds: [],
            metadata: {},
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        const mockWorkspace = {
            id: 'ws-1',
            organizationId: null,
            userId: null,
            name: 'Project Alpha',
            canonicalPath: '/path/to/alpha',
            rawPath: '/path/to/alpha',
            allowConcurrentSessions: false,
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        acpAgent: {
                            getThoughtOptions: async (input) => {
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
                                            currentValue: 'fast',
                                            options: [
                                                { value: 'fast', name: 'Fast' },
                                                input.agentModel?.value === 'advanced'
                                                    ? { value: 'deep', name: 'Deep' }
                                                    : { value: 'normal', name: 'Normal' },
                                            ],
                                        },
                                    ],
                                };
                            },
                            getAll: async () => {
                                return [agent];
                            },
                        },
                        workspace: {
                            list: async () => {
                                return [mockWorkspace];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat({ selectedRuntime: 'agent', selectedAgentId: agent.id })}
                        hideWebSearchControls
                        messages={[]}
                        status="ready"
                        sendMessage={sendMessage}
                        selectedWorkspaceId="ws-1"
                        isWorkspaceLocked={false}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        await waitFor(() => {
            expect(screen.getByRole('button', { name: /agent workspace/i })).toHaveTextContent('Project Alpha');
        });

        await user.click(screen.getByRole('button', { name: 'Agent' }));
        await user.selectOptions(await screen.findByRole('combobox', { name: 'Model' }), 'advanced');
        const slider = await screen.findByRole('slider', { name: 'Effort' });
        await waitFor(() => {
            return expect(slider).toHaveAttribute('max', '1');
        });
        expect(slider).toHaveAttribute('aria-valuetext', 'Fast');
        fireEvent.change(slider, { target: { value: '1' } });
        expect(slider).toHaveAttribute('aria-valuetext', 'Deep');
        await user.click(screen.getByRole('button', { name: 'Agent' }));
        await user.type(screen.getByRole('textbox'), 'Hello agent');
        await user.click(screen.getByRole('button', { name: /submit/i }));

        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalledWith(
                {
                    text: 'Hello agent',
                    files: [],
                },
                {
                    metadata: {
                        modelId: undefined,
                        agentThoughtLevel: { id: 'thought', value: 'deep' },
                        agentModel: { id: 'model', value: 'advanced' },
                        runtime: 'agent',
                        agentId: 'agent-1',
                        agentCwd: null,
                        workspaceId: 'ws-1',
                        personaId: null,
                        webSearchOptionId: null,
                    },
                },
            );
        });
    });

    it('renders workspace selector as locked when isWorkspaceLocked is true', async () => {
        const agent: AcpAgentView = {
            id: 'agent-1',
            organizationId: null,
            userId: null,
            name: 'Locked Agent',
            description: null,
            source: AcpAgentSourceEnum.CUSTOM,
            registryId: null,
            version: null,
            command: 'test-agent',
            args: [],
            envKeys: [],
            defaultCwd: null,
            defaultWorkspaceId: 'ws-1',
            authMethodId: null,
            enabled: true,
            installStatus: AcpAgentInstallStatusEnum.INSTALLED,
            mcpServerIds: [],
            metadata: {},
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        const mockWorkspace = {
            id: 'ws-1',
            organizationId: null,
            userId: null,
            name: 'Project Locked',
            canonicalPath: '/path/to/locked',
            rawPath: '/path/to/locked',
            allowConcurrentSessions: false,
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        acpAgent: {
                            getAll: async () => {
                                return [agent];
                            },
                        },
                        workspace: {
                            list: async () => {
                                return [mockWorkspace];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat({ selectedRuntime: 'agent', selectedAgentId: agent.id, workspaceId: 'ws-1' })}
                        hideWebSearchControls
                        messages={[{ id: 'msg-1', role: 'user', content: 'test', parts: [] } as UIMessage]}
                        status="ready"
                        sendMessage={vi.fn(async () => {
                            return undefined;
                        })}
                        selectedWorkspaceId="ws-1"
                        isWorkspaceLocked={true}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        await waitFor(() => {
            const button = screen.getByRole('button', { name: /agent workspace/i });
            expect(button).toBeDisabled();
            expect(screen.getByText('Locked')).toBeInTheDocument();
        });
    });

    it('guides agent selection first, then model, then reasoning effort without closing or hiding the model selector', async () => {
        const user = userEvent.setup();
        let resolveInitial!: (value: {
            models: { id: string; currentValue: string; options: { value: string; name: string }[] }[];
            thoughts: { id: string; currentValue: string; options: { value: string; name: string }[] }[];
        }) => void;
        let resolveModelChange!: (value: {
            models: { id: string; currentValue: string; options: { value: string; name: string }[] }[];
            thoughts: { id: string; currentValue: string; options: { value: string; name: string }[] }[];
        }) => void;
        const getThoughtOptions = vi
            .fn()
            .mockImplementationOnce(() => {
                return new Promise((resolve) => {
                    resolveInitial = resolve;
                });
            })
            .mockImplementationOnce(() => {
                return new Promise((resolve) => {
                    resolveModelChange = resolve;
                });
            });

        const agent: AcpAgentView = {
            id: 'agent-1',
            organizationId: null,
            userId: null,
            name: 'Sequential Agent',
            description: null,
            source: AcpAgentSourceEnum.CUSTOM,
            registryId: null,
            version: null,
            command: 'test-agent',
            args: [],
            envKeys: [],
            defaultCwd: '/workspace',
            defaultWorkspaceId: null,
            authMethodId: null,
            enabled: true,
            installStatus: AcpAgentInstallStatusEnum.INSTALLED,
            mcpServerIds: [],
            metadata: {},
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        function StatefulComposer() {
            const [chat, setChat] = useState<Chat>(() => {
                return buildChat({ selectedRuntime: 'model', selectedAgentId: null });
            });
            return (
                <MultimodalInput
                    chat={chat}
                    hideWebSearchControls
                    messages={[]}
                    status="ready"
                    sendMessage={vi.fn(async () => {
                        return undefined;
                    })}
                    onModelChange={(providerName, modelId) => {
                        setChat((current) => {
                            return {
                                ...current,
                                selectedProvider: providerName,
                                selectedModelId: modelId,
                                selectedRuntime: 'model',
                            };
                        });
                    }}
                    onAgentChange={(agentId, runtime) => {
                        setChat((current) => {
                            return { ...current, selectedAgentId: agentId, selectedRuntime: runtime };
                        });
                    }}
                    onPersonaChange={vi.fn()}
                    onWebSearchChange={vi.fn()}
                    selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                />
            );
        }

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                        acpAgent: {
                            getAll: async () => {
                                return [agent];
                            },
                            getThoughtOptions: getThoughtOptions,
                        },
                    })}
                >
                    <StatefulComposer />
                </StoreProvider>
            </TooltipProvider>,
        );

        // Step 1: Clicking Agent with no agent selected opens the agent list directly, without Effort.
        await user.click(screen.getByRole('button', { name: 'Agent' }));
        expect(screen.getByPlaceholderText('Search agents...')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /back/i })).not.toBeInTheDocument();
        expect(screen.queryByText('Agent default')).not.toBeInTheDocument();

        // Selecting the agent keeps the popover open and loads models before showing Effort.
        await user.click(await screen.findByRole('option', { name: 'Sequential Agent' }));
        await waitFor(() => {
            expect(screen.getByRole('button', { name: 'Change agent, Sequential Agent' })).toBeInTheDocument();
        });
        const dialog = screen.getByRole('dialog');
        expect(within(dialog).getByText('Model')).toBeInTheDocument();
        expect(within(dialog).getByText('Loading…')).toBeInTheDocument();
        expect(within(dialog).queryByText('Effort')).not.toBeInTheDocument();

        // Step 2: Models arrive alongside the active model's efforts.
        resolveInitial({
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
                    options: [
                        { value: 'low', name: 'Low' },
                        { value: 'medium', name: 'Medium' },
                    ],
                },
            ],
        });

        const modelSelect = await screen.findByRole('combobox', { name: 'Model' });
        expect(modelSelect).toHaveValue('basic');
        expect(await screen.findByRole('slider', { name: 'Effort' })).toHaveAttribute('aria-valuetext', 'Low');

        // Step 3: Changing model keeps the Model selector visible while loading the new model's reasoning efforts.
        await user.selectOptions(modelSelect, 'advanced');
        expect(screen.getByRole('combobox', { name: 'Model' })).toHaveValue('advanced');
        expect(screen.getByText('Effort')).toBeInTheDocument();
        expect(screen.getByText('Loading…')).toBeInTheDocument();
        expect(screen.queryByRole('slider', { name: 'Effort' })).not.toBeInTheDocument();

        resolveModelChange({
            models: [
                {
                    id: 'model',
                    currentValue: 'advanced',
                    options: [
                        { value: 'basic', name: 'Basic' },
                        { value: 'advanced', name: 'Advanced' },
                    ],
                },
            ],
            thoughts: [
                {
                    id: 'thought',
                    currentValue: 'deep',
                    options: [
                        { value: 'fast', name: 'Fast' },
                        { value: 'deep', name: 'Deep' },
                    ],
                },
            ],
        });

        await waitFor(() => {
            expect(screen.getByRole('slider', { name: 'Effort' })).toHaveAttribute('aria-valuetext', 'Deep');
        });
    });

    it('prompts for workspace instead of showing effort when the selected agent has no workspace', async () => {
        const user = userEvent.setup();
        const agent: AcpAgentView = {
            id: 'agent-1',
            organizationId: null,
            userId: null,
            name: 'No Workspace Agent',
            description: null,
            source: AcpAgentSourceEnum.CUSTOM,
            registryId: null,
            version: null,
            command: 'test-agent',
            args: [],
            envKeys: [],
            defaultCwd: null,
            defaultWorkspaceId: null,
            authMethodId: null,
            enabled: true,
            installStatus: AcpAgentInstallStatusEnum.INSTALLED,
            mcpServerIds: [],
            metadata: {},
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        acpAgent: {
                            getAll: async () => {
                                return [agent];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat({ selectedRuntime: 'agent', selectedAgentId: agent.id })}
                        hideWebSearchControls
                        messages={[]}
                        status="ready"
                        sendMessage={vi.fn(async () => {
                            return undefined;
                        })}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        await user.click(screen.getByRole('button', { name: 'Agent' }));
        expect(screen.getByText('Select workspace')).toBeInTheDocument();
        expect(screen.queryByText('Effort')).not.toBeInTheDocument();
    });

    it('shows workspace selection for agent personas but not model personas', async () => {
        const agentPersona = buildPersona({ id: 'agent-persona', modelIdentifier: 'agent:agent-1' });
        const modelPersona = buildPersona({ id: 'model-persona', modelIdentifier: 'Primary Provider:model-a' });
        const dataSource = createMockAppDataSource({
            persona: {
                getAll: async () => {
                    return [agentPersona, modelPersona];
                },
            },
        });
        const composer = (personaId: string) => {
            return (
                <TooltipProvider>
                    <StoreProvider appDataSource={dataSource}>
                        <MultimodalInput
                            chat={buildChat({
                                selectedPersonaId: personaId,
                                selectedRuntime: 'agent',
                                selectedAgentId: 'agent-1',
                            })}
                            hideAgentControls
                            messages={[]}
                            status="ready"
                            sendMessage={vi.fn()}
                            onModelChange={vi.fn()}
                            onAgentChange={vi.fn()}
                            onPersonaChange={vi.fn()}
                            onWebSearchChange={vi.fn()}
                            selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                        />
                    </StoreProvider>
                </TooltipProvider>
            );
        };
        const { rerender } = render(composer(agentPersona.id));
        expect(await screen.findByRole('button', { name: 'Agent workspace' })).toBeInTheDocument();
        rerender(composer(modelPersona.id));
        await waitFor(() => {
            expect(screen.queryByRole('button', { name: 'Agent workspace' })).not.toBeInTheDocument();
        });
    });

    it('switches across Persona (agent-backed), Agent, Model, and Persona on first click and opens each dropdown', async () => {
        const user = userEvent.setup();
        const agentPersona = buildPersona({
            id: 'persona-agent',
            name: 'Agent Persona',
            modelIdentifier: 'agent:agent-1',
        });
        const agent: AcpAgentView = {
            id: 'agent-1',
            organizationId: null,
            userId: null,
            name: 'Coding Agent',
            description: null,
            source: AcpAgentSourceEnum.CUSTOM,
            registryId: null,
            version: null,
            command: 'test-agent',
            args: [],
            envKeys: [],
            defaultCwd: '/workspace',
            defaultWorkspaceId: null,
            authMethodId: null,
            enabled: true,
            installStatus: AcpAgentInstallStatusEnum.INSTALLED,
            mcpServerIds: [],
            metadata: {},
            createdAt: new Date(),
            updatedAt: new Date(),
        };
        const onPersonaChange = vi.fn();
        const onAgentChange = vi.fn();

        function StatefulModeComposer() {
            const [chat, setChat] = useState<Chat>(() => {
                return buildChat({
                    selectedRuntime: 'model',
                    selectedAgentId: null,
                    selectedPersonaId: agentPersona.id,
                });
            });
            return (
                <MultimodalInput
                    chat={chat}
                    hideWebSearchControls
                    messages={[]}
                    status="ready"
                    sendMessage={vi.fn(async () => {
                        return undefined;
                    })}
                    onModelChange={(providerName, modelId) => {
                        setChat((current) => {
                            return {
                                ...current,
                                selectedProvider: providerName,
                                selectedModelId: modelId,
                                selectedRuntime: 'model',
                            };
                        });
                    }}
                    onAgentChange={(agentId, runtime) => {
                        onAgentChange(agentId, runtime);
                        setChat((current) => {
                            return { ...current, selectedAgentId: agentId, selectedRuntime: runtime };
                        });
                    }}
                    onPersonaChange={(personaId) => {
                        onPersonaChange(personaId);
                        setChat((current) => {
                            return { ...current, selectedPersonaId: personaId };
                        });
                    }}
                    onWebSearchChange={vi.fn()}
                    selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                />
            );
        }

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                        persona: {
                            getAll: async () => {
                                return [agentPersona];
                            },
                        },
                        acpAgent: {
                            getAll: async () => {
                                return [agent];
                            },
                        },
                    })}
                >
                    <StatefulModeComposer />
                </StoreProvider>
            </TooltipProvider>,
        );

        const modelButton = await screen.findByRole('button', { name: 'Model' });
        const agentButton = screen.getByRole('button', { name: 'Agent' });
        const personaButton = screen.getByRole('button', { name: 'Persona' });

        await waitFor(() => {
            expect(personaButton).toHaveAttribute('aria-pressed', 'true');
        });
        expect(modelButton).toHaveAttribute('aria-pressed', 'false');
        expect(agentButton).toHaveAttribute('aria-pressed', 'false');
        expect(screen.getByRole('button', { name: 'Agent workspace' })).toBeInTheDocument();

        // Open Persona menu first, then move directly to Agent in one click.
        await user.click(personaButton);
        expect(await screen.findByRole('menu')).toBeInTheDocument();

        await user.click(agentButton);
        expect(onPersonaChange).toHaveBeenCalledWith(null);
        expect(onAgentChange).toHaveBeenLastCalledWith(null, 'agent');
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(personaButton).toHaveAttribute('aria-pressed', 'false');
        expect(modelButton).toHaveAttribute('aria-pressed', 'false');
        expect(agentButton).toHaveAttribute('aria-pressed', 'true');
        expect(await screen.findByPlaceholderText('Search agents...')).toBeInTheDocument();

        // While Agent popover is open, move directly to Model in one click.
        await user.click(modelButton);
        expect(screen.queryByPlaceholderText('Search agents...')).not.toBeInTheDocument();
        expect(agentButton).toHaveAttribute('aria-pressed', 'false');
        expect(modelButton).toHaveAttribute('aria-pressed', 'true');
        expect(await screen.findByRole('button', { name: 'Change model, Model A' })).toBeInTheDocument();

        // While Model popover is open, move directly to Persona in one click.
        await user.click(personaButton);
        expect(screen.queryByRole('button', { name: 'Change model, Model A' })).not.toBeInTheDocument();
        expect(modelButton).toHaveAttribute('aria-pressed', 'false');
        expect(personaButton).toHaveAttribute('aria-pressed', 'true');
        expect(await screen.findByRole('menu')).toBeInTheDocument();

        // While Persona menu is open, move directly to Model in one click.
        await user.click(modelButton);
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(personaButton).toHaveAttribute('aria-pressed', 'false');
        expect(modelButton).toHaveAttribute('aria-pressed', 'true');
        expect(await screen.findByRole('button', { name: 'Change model, Model A' })).toBeInTheDocument();
    });

    it('switches from model-backed Persona to Model and reverts Persona highlight when dismissed unselected', async () => {
        const user = userEvent.setup();
        const modelPersona = buildPersona({
            id: 'persona-model',
            name: 'Model Persona',
            modelIdentifier: 'Primary Provider:model-a',
        });
        const agent: AcpAgentView = {
            id: 'agent-1',
            organizationId: null,
            userId: null,
            name: 'Coding Agent',
            description: null,
            source: AcpAgentSourceEnum.CUSTOM,
            registryId: null,
            version: null,
            command: 'test-agent',
            args: [],
            envKeys: [],
            defaultCwd: '/workspace',
            defaultWorkspaceId: null,
            authMethodId: null,
            enabled: true,
            installStatus: AcpAgentInstallStatusEnum.INSTALLED,
            mcpServerIds: [],
            metadata: {},
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        function StatefulModeComposer() {
            const [chat, setChat] = useState<Chat>(() => {
                return buildChat({
                    selectedRuntime: 'model',
                    selectedAgentId: null,
                    selectedPersonaId: modelPersona.id,
                });
            });
            return (
                <MultimodalInput
                    chat={chat}
                    hideWebSearchControls
                    messages={[]}
                    status="ready"
                    sendMessage={vi.fn(async () => {
                        return undefined;
                    })}
                    onModelChange={(providerName, modelId) => {
                        setChat((current) => {
                            return {
                                ...current,
                                selectedProvider: providerName,
                                selectedModelId: modelId,
                                selectedRuntime: 'model',
                            };
                        });
                    }}
                    onAgentChange={(agentId, runtime) => {
                        setChat((current) => {
                            return { ...current, selectedAgentId: agentId, selectedRuntime: runtime };
                        });
                    }}
                    onPersonaChange={(personaId) => {
                        setChat((current) => {
                            return { ...current, selectedPersonaId: personaId };
                        });
                    }}
                    onWebSearchChange={vi.fn()}
                    selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                />
            );
        }

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                        persona: {
                            getAll: async () => {
                                return [modelPersona];
                            },
                        },
                        acpAgent: {
                            getAll: async () => {
                                return [agent];
                            },
                        },
                    })}
                >
                    <StatefulModeComposer />
                </StoreProvider>
            </TooltipProvider>,
        );

        const modelButton = await screen.findByRole('button', { name: 'Model' });
        const agentButton = screen.getByRole('button', { name: 'Agent' });
        const personaButton = screen.getByRole('button', { name: 'Persona' });

        await waitFor(() => {
            expect(personaButton).toHaveAttribute('aria-pressed', 'true');
        });

        // Switch from model-backed Persona directly to Model.
        await user.click(modelButton);
        expect(personaButton).toHaveAttribute('aria-pressed', 'false');
        expect(modelButton).toHaveAttribute('aria-pressed', 'true');
        expect(await screen.findByRole('button', { name: 'Change model, Model A' })).toBeInTheDocument();

        // Switch from open Model popover directly to Agent.
        await user.click(agentButton);
        expect(screen.queryByRole('button', { name: 'Change model, Model A' })).not.toBeInTheDocument();
        expect(modelButton).toHaveAttribute('aria-pressed', 'false');
        expect(agentButton).toHaveAttribute('aria-pressed', 'true');
        expect(await screen.findByPlaceholderText('Search agents...')).toBeInTheDocument();

        // Switch from open Agent popover directly to Persona, then dismiss without choosing a persona.
        await user.click(personaButton);
        expect(screen.queryByPlaceholderText('Search agents...')).not.toBeInTheDocument();
        expect(agentButton).toHaveAttribute('aria-pressed', 'false');
        expect(personaButton).toHaveAttribute('aria-pressed', 'true');
        expect(await screen.findByRole('menu')).toBeInTheDocument();

        await user.keyboard('{Escape}');
        await waitFor(() => {
            expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        });
        expect(personaButton).toHaveAttribute('aria-pressed', 'false');
        expect(modelButton).toHaveAttribute('aria-pressed', 'true');
    });

    it('renders the selected model, agent, or persona label to the right of the selector controls', async () => {
        const user = userEvent.setup();
        const persona = buildPersona({
            id: 'persona-1',
            name: 'Research Assistant',
        });
        const agent: AcpAgentView = {
            id: 'agent-1',
            organizationId: null,
            userId: null,
            name: 'Coding Agent',
            description: null,
            source: AcpAgentSourceEnum.CUSTOM,
            registryId: null,
            version: null,
            command: 'test-agent',
            args: [],
            envKeys: [],
            defaultCwd: '/workspace',
            defaultWorkspaceId: null,
            authMethodId: null,
            enabled: true,
            installStatus: AcpAgentInstallStatusEnum.INSTALLED,
            mcpServerIds: [],
            metadata: {},
            createdAt: new Date(),
            updatedAt: new Date(),
        };

        function StatefulLabelComposer() {
            const [chat, setChat] = useState<Chat>(() => {
                return buildChat({ selectedRuntime: 'model' });
            });
            return (
                <MultimodalInput
                    chat={chat}
                    hideWebSearchControls
                    messages={[]}
                    status="ready"
                    sendMessage={vi.fn(async () => {
                        return undefined;
                    })}
                    onModelChange={(providerName, modelId) => {
                        setChat((current) => {
                            return {
                                ...current,
                                selectedProvider: providerName,
                                selectedModelId: modelId,
                                selectedRuntime: 'model',
                            };
                        });
                    }}
                    onAgentChange={(agentId, runtime) => {
                        setChat((current) => {
                            return { ...current, selectedAgentId: agentId, selectedRuntime: runtime };
                        });
                    }}
                    onPersonaChange={(personaId) => {
                        setChat((current) => {
                            return { ...current, selectedPersonaId: personaId };
                        });
                    }}
                    onWebSearchChange={vi.fn()}
                    selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                />
            );
        }

        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        modelProvider: {
                            getProvidersWithModels: async () => {
                                return [buildProvider()];
                            },
                        },
                        persona: {
                            getAll: async () => {
                                return [persona];
                            },
                        },
                        acpAgent: {
                            getAll: async () => {
                                return [agent];
                            },
                        },
                    })}
                >
                    <StatefulLabelComposer />
                </StoreProvider>
            </TooltipProvider>,
        );

        const personaButton = await screen.findByRole('button', { name: 'Persona' });
        const submitButton = screen.getByRole('button', { name: /submit/i });
        const rightToolbar = submitButton.parentElement;
        expect(rightToolbar).toHaveClass('ml-auto');

        const modelLabel = await screen.findByTitle('Model A');
        expect(rightToolbar).toContainElement(modelLabel);
        expect(personaButton.compareDocumentPosition(modelLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        await user.click(screen.getByRole('button', { name: 'Agent' }));
        await user.click(await screen.findByRole('option', { name: 'Coding Agent' }));
        const agentLabel = await screen.findByTitle('Coding Agent');
        const workspaceButton = screen.getByRole('button', { name: /agent workspace/i });
        expect(rightToolbar).toContainElement(agentLabel);
        expect(workspaceButton.compareDocumentPosition(agentLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

        await user.click(personaButton);
        await user.click(await screen.findByRole('menuitemradio', { name: 'Research Assistant' }));
        const personaLabel = await screen.findByTitle('Research Assistant');
        expect(rightToolbar).toContainElement(personaLabel);
        expect(personaButton.compareDocumentPosition(personaLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('sends persona-configured agent model and thought level defaults in chat', async () => {
        const user = userEvent.setup();
        const sendMessage = vi.fn().mockResolvedValue(undefined);
        const agent: AcpAgentView = {
            id: 'agent-1',
            organizationId: null,
            userId: null,
            name: 'Coding Agent',
            description: null,
            source: AcpAgentSourceEnum.CUSTOM,
            registryId: null,
            version: null,
            command: 'test-agent',
            args: [],
            envKeys: [],
            defaultCwd: '/repo',
            defaultWorkspaceId: null,
            authMethodId: null,
            enabled: true,
            installStatus: AcpAgentInstallStatusEnum.INSTALLED,
            mcpServerIds: [],
            metadata: {},
            createdAt: new Date(),
            updatedAt: new Date(),
        };
        const persona = buildPersona({
            id: 'persona-agent',
            name: 'Agent Persona',
            modelIdentifier: 'agent:agent-1',
            agentModel: { id: 'model', value: 'opus' },
            agentThoughtLevel: { id: 'thought', value: 'deep' },
        });
        render(
            <TooltipProvider>
                <StoreProvider
                    appDataSource={createMockAppDataSource({
                        persona: {
                            getAll: async () => {
                                return [persona];
                            },
                        },
                        acpAgent: {
                            getAll: async () => {
                                return [agent];
                            },
                        },
                    })}
                >
                    <MultimodalInput
                        chat={buildChat({ selectedPersonaId: persona.id })}
                        hideWebSearchControls
                        messages={[]}
                        status="ready"
                        sendMessage={sendMessage}
                        selectedWorkspaceId={null}
                        isWorkspaceLocked={false}
                        onModelChange={vi.fn()}
                        onAgentChange={vi.fn()}
                        onPersonaChange={vi.fn()}
                        onWebSearchChange={vi.fn()}
                        selectedWebSearchOptionId={WEB_SEARCH_NONE_OPTION_ID}
                    />
                </StoreProvider>
            </TooltipProvider>,
        );

        await screen.findByTitle('Agent Persona');
        const textbox = screen.getByRole('textbox');
        await user.type(textbox, 'Hello agent');
        await user.click(screen.getByRole('button', { name: /submit/i }));

        await waitFor(() => {
            expect(sendMessage).toHaveBeenCalledWith(
                expect.objectContaining({ text: 'Hello agent' }),
                expect.objectContaining({
                    metadata: expect.objectContaining({
                        runtime: 'agent',
                        agentId: 'agent-1',
                        personaId: 'persona-agent',
                        agentModel: { id: 'model', value: 'opus' },
                        agentThoughtLevel: { id: 'thought', value: 'deep' },
                    }),
                }),
            );
        });
    });
});
