import type { AppDataSource } from '@/lib/store/app-data-source';

type AppDataSourceOverrides = {
    chat?: Partial<AppDataSource['chat']>;
    message?: Partial<AppDataSource['message']>;
    command?: Partial<AppDataSource['command']>;
    persona?: Partial<AppDataSource['persona']>;
    modelProvider?: Partial<AppDataSource['modelProvider']>;
    webSearch?: Partial<AppDataSource['webSearch']>;
    mcpServer?: Partial<AppDataSource['mcpServer']>;
    acpAgent?: Partial<AppDataSource['acpAgent']>;
    workflow?: Partial<AppDataSource['workflow']>;
    task?: Partial<AppDataSource['task']>;
    workspace?: Partial<AppDataSource['workspace']>;
    user?: Partial<AppDataSource['user']>;
    powerMode?: Partial<AppDataSource['powerMode']>;
    guardrails?: Partial<AppDataSource['guardrails']>;
    streaming?: Partial<AppDataSource['streaming']>;
    skill?: Partial<AppDataSource['skill']>;
};

export function createMockAppDataSource(overrides: AppDataSourceOverrides = {}): AppDataSource {
    return {
        chat: {
            getAllChats: async () => {
                return [];
            },
            getChatById: async () => {
                return undefined;
            },
            createChat: async (newChat) => {
                return {
                    id: 'mock-chat-id',
                    organizationId: null,
                    userId: null,
                    title: newChat.title ?? 'New Chat',
                    createdAt: new Date(),
                    updatedAt: new Date(),
                    pinned: false,
                    pinnedAt: null,
                    selectedProvider: null,
                    selectedModelId: null,
                    selectedRuntime: 'model',
                    selectedAgentId: null,
                    selectedPersonaId: null,
                    selected: true,
                    lastMessage: null,
                    lastMessageAt: null,
                    workspaceId: null,
                };
            },
            updateChat: async () => {
                throw new Error('chat.updateChat not mocked');
            },
            updateSelectedChat: async () => {
                return undefined;
            },
            deleteChat: async () => {
                return undefined;
            },
            updatePinnedStatusForChat: async () => {
                return undefined;
            },
            getSelectedModelForChat: async () => {
                return null;
            },
            updateSelectedModelForChat: async () => {
                return undefined;
            },
            updateSelectedAgentForChat: async () => {
                return undefined;
            },
            updateSelectedPersonaForChat: async () => {
                return undefined;
            },
            updateSelectedWorkspaceForChat: async () => {
                return undefined;
            },
            ...overrides.chat,
        },
        message: {
            getFileDiff: async (): Promise<string | null> => {
                return null;
            },
            getByChat: async () => {
                return [];
            },
            save: async () => {
                throw new Error('message.save not mocked');
            },
            update: async () => {
                return undefined;
            },
            delete: async () => {
                return undefined;
            },
            ...overrides.message,
        },
        command: {
            listAll: async () => {
                return [];
            },
            create: async () => {
                throw new Error('command.create not mocked');
            },
            update: async () => {
                throw new Error('command.update not mocked');
            },
            delete: async () => {
                return undefined;
            },
            execute: async () => {
                return {
                    name: '/noop',
                    resolvedText: '',
                };
            },
            ...overrides.command,
        },
        persona: {
            getAll: async () => {
                return [];
            },
            getById: async () => {
                return undefined;
            },
            getByName: async () => {
                return undefined;
            },
            create: async () => {
                throw new Error('persona.create not mocked');
            },
            update: async () => {
                throw new Error('persona.update not mocked');
            },
            delete: async () => {
                return undefined;
            },
            ...overrides.persona,
        },
        modelProvider: {
            getProviderForId: async () => {
                return undefined;
            },
            getProviders: async () => {
                return [];
            },
            getProvidersWithModels: async () => {
                return [];
            },
            getAvailableModelsFromProviders: async () => {
                return [];
            },
            addProvider: async () => {
                throw new Error('modelProvider.addProvider not mocked');
            },
            updateProvider: async () => {
                throw new Error('modelProvider.updateProvider not mocked');
            },
            deleteModels: async () => {
                return undefined;
            },
            deleteProvider: async () => {
                return undefined;
            },
            ...overrides.modelProvider,
        },
        webSearch: {
            getConfig: async () => {
                return null;
            },
            saveConfig: async () => {
                throw new Error('webSearch.saveConfig not mocked');
            },
            deleteConfig: async () => {
                return undefined;
            },
            ...overrides.webSearch,
        },
        mcpServer: {
            getAll: async () => {
                return [];
            },
            getAllEnabled: async () => {
                return [];
            },
            getById: async () => {
                return undefined;
            },
            getByName: async () => {
                return undefined;
            },
            create: async () => {
                throw new Error('mcpServer.create not mocked');
            },
            update: async () => {
                throw new Error('mcpServer.update not mocked');
            },
            delete: async () => {
                return undefined;
            },
            enable: async () => {
                throw new Error('mcpServer.enable not mocked');
            },
            disable: async () => {
                throw new Error('mcpServer.disable not mocked');
            },
            refreshClient: async () => {
                return undefined;
            },
            getClientCount: async () => {
                return 0;
            },
            getServerTools: async () => {
                return [];
            },
            getConnectionStatus: async () => {
                return { state: 'disconnected', signedIn: false };
            },
            startOAuth: async () => {
                throw new Error('mcpServer.startOAuth not mocked');
            },
            cancelOAuth: async () => {
                return undefined;
            },
            signOutOAuth: async () => {
                return undefined;
            },
            updateToolApproval: async () => {
                throw new Error('mcpServer.updateToolApproval not mocked');
            },
            ...overrides.mcpServer,
        },
        acpAgent: {
            getThoughtOptions: async () => {
                return { models: [], thoughts: [] };
            },
            getAll: async () => {
                return [];
            },
            create: async () => {
                throw new Error('acpAgent.create not mocked');
            },
            update: async () => {
                throw new Error('acpAgent.update not mocked');
            },
            delete: async () => {
                return undefined;
            },
            enable: async () => {
                throw new Error('acpAgent.enable not mocked');
            },
            disable: async () => {
                throw new Error('acpAgent.disable not mocked');
            },
            getRegistry: async () => {
                return { version: 'test', fetchedAt: null, agents: [] };
            },
            refreshRegistry: async () => {
                return { version: 'test', fetchedAt: new Date(), agents: [] };
            },
            installFromRegistry: async () => {
                throw new Error('acpAgent.installFromRegistry not mocked');
            },
            test: async () => {
                return { ok: true, message: 'ok' };
            },
            ...overrides.acpAgent,
        },
        workflow: {
            list: async () => {
                return [];
            },
            get: async () => {
                return undefined;
            },
            create: async (input) => {
                return {
                    id: crypto.randomUUID(),
                    organizationId: null,
                    userId: null,
                    title: input.title,
                    summary: input.summary ?? null,
                    status: 'active',
                    latestVersion: 1,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                };
            },
            update: async () => {
                return undefined;
            },
            delete: async () => {
                return undefined;
            },
            saveGraph: async (id, graph) => {
                const now = new Date();
                return {
                    id: crypto.randomUUID(),
                    organizationId: null,
                    userId: null,
                    workflowId: id,
                    version: 1,
                    graph: graph,
                    createdAt: now,
                    updatedAt: now,
                };
            },
            runStart: async (input) => {
                const now = new Date();
                return {
                    id: crypto.randomUUID(),
                    organizationId: null,
                    userId: null,
                    workflowId: input.workflowId,
                    workflowVersionId: input.workflowVersionId ?? crypto.randomUUID(),
                    status: 'queued',
                    startedAt: now,
                    completedAt: null,
                    errorMessage: null,
                    createdAt: now,
                    updatedAt: now,
                };
            },
            runCancel: async () => {
                return undefined;
            },
            runGet: async () => {
                return undefined;
            },
            ...overrides.workflow,
        },
        task: {
            list: async () => {
                return [];
            },
            get: async () => {
                return undefined;
            },
            create: async () => {
                throw new Error('task.create not mocked');
            },
            createPlan: async () => {
                throw new Error('Plan not mocked');
            },
            confirmReview: async () => {
                throw new Error('No review');
            },
            update: async () => {
                throw new Error('task.update not mocked');
            },
            close: async () => {
                throw new Error('task.close not mocked');
            },
            overrideStatus: async () => {
                throw new Error('task.overrideStatus not mocked');
            },
            link: async () => {
                return undefined;
            },
            unlink: async () => {
                return undefined;
            },
            execute: async () => {
                throw new Error('task.execute not mocked');
            },
            cancel: async () => {
                return undefined;
            },
            listComments: async () => {
                return [];
            },
            createComment: async () => {
                throw new Error('task.createComment not mocked');
            },
            ...overrides.task,
        },
        workspace: {
            list: async () => {
                return [];
            },
            get: async () => {
                return undefined;
            },
            create: async () => {
                throw new Error('workspace.create not mocked');
            },
            update: async () => {
                throw new Error('workspace.update not mocked');
            },
            delete: async () => {
                return false;
            },
            pickFolder: async () => {
                return null;
            },
            checkReachability: async () => {
                return { reachable: true };
            },
            checkAllReachability: async () => {
                return {};
            },
            ...overrides.workspace,
        },
        user: {
            evaluateExperimentalFlags: async () => {
                return { tasks: true, workflow: true };
            },
            // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
            saveExperimentalFlag: async () => {},
            getProfile: async () => {
                return {
                    name: 'Gaurav',
                    initials: 'GA',
                    photo: null,
                    isConfigured: true,
                };
            },
            saveProfile: async (input) => {
                return {
                    name: input.name,
                    initials: input.name.slice(0, 2).toUpperCase(),
                    photo: input.photo ?? null,
                    isConfigured: true,
                };
            },
            ...overrides.user,
        },
        notification: {
            inbox: async () => {
                return { items: [], unread: 0 };
            },
        },
        powerMode: {
            layout: async () => {
                return { status: 'error' };
            },
            ...overrides.powerMode,
        },
        guardrails: {
            getConfig: async () => {
                return {
                    id: 'mock-guardrails-id',
                    createdAt: new Date(),
                    updatedAt: null,
                    enabled: true,
                    injectionEnabled: true,
                    injectionMode: 'heuristic',
                    injectionThreshold: 0.7,
                    leakageEnabled: true,
                    leakageMode: 'heuristic',
                    leakageThreshold: 0.7,
                    piiEnabled: true,
                    piiMode: 'redact',
                    secretEnabled: true,
                    secretMode: 'block',
                };
            },
            saveConfig: async (input) => {
                return {
                    id: 'mock-guardrails-id',
                    createdAt: new Date(),
                    updatedAt: new Date(),
                    ...input,
                };
            },
            evaluate: async (text) => {
                return {
                    passed: true,
                    blocked: false,
                    redacted: false,
                    violations: [],
                    sanitizedText: text,
                    originalText: text,
                };
            },
            ...overrides.guardrails,
        },
        streaming: {
            sendMessage: () => {
                return undefined;
            },
            abortMessage: () => {
                return undefined;
            },
            runStreamStart: () => {
                return undefined;
            },
            runStreamAbort: () => {
                return undefined;
            },
            onData: () => {
                return undefined;
            },
            onEnd: () => {
                return undefined;
            },
            onError: () => {
                return undefined;
            },
            removeListeners: () => {
                return undefined;
            },
            ...overrides.streaming,
        },
        skill: {
            getAll: async () => {
                return [];
            },
            getByName: async () => {
                return undefined;
            },
            getContent: async () => {
                return undefined;
            },
            upload: async (input) => {
                return {
                    name: input.name ?? 'uploaded-skill',
                    description: 'Mock uploaded skill',
                    path: `/mock/skills/${input.name ?? 'uploaded-skill'}`,
                    isBuiltIn: false,
                };
            },
            delete: async () => {
                return true;
            },
            ...overrides.skill,
        },
    };
}
