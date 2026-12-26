/** Supplies renderer test defaults without contacting either runtime. */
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
    workspaceMemory?: Partial<AppDataSource['workspaceMemory']>;
};

/** Merge test overrides into isolated, deterministic renderer defaults. */
export function createMockAppDataSource(overrides: AppDataSourceOverrides = {}): AppDataSource {
    return {
        chat: {
            /** Simulate chat.getAllChats for renderer tests without backend access. */
            getAllChats: async () => {
                return [];
            },
            /** Simulate chat.getChatById for renderer tests without backend access. */
            getChatById: async () => {
                return undefined;
            },
            /** Simulate chat.createChat for renderer tests without backend access. */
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
            /** Simulate chat.updateChat for renderer tests without backend access. */
            updateChat: async () => {
                throw new Error('chat.updateChat not mocked');
            },
            /** Simulate chat.updateSelectedChat for renderer tests without backend access. */
            updateSelectedChat: async () => {
                return undefined;
            },
            /** Simulate chat.deleteChat for renderer tests without backend access. */
            deleteChat: async () => {
                return undefined;
            },
            /** Simulate chat.updatePinnedStatusForChat for renderer tests without backend access. */
            updatePinnedStatusForChat: async () => {
                return undefined;
            },
            /** Simulate chat.getSelectedModelForChat for renderer tests without backend access. */
            getSelectedModelForChat: async () => {
                return null;
            },
            /** Simulate chat.updateSelectedModelForChat for renderer tests without backend access. */
            updateSelectedModelForChat: async () => {
                return undefined;
            },
            /** Simulate chat.updateSelectedAgentForChat for renderer tests without backend access. */
            updateSelectedAgentForChat: async () => {
                return undefined;
            },
            /** Simulate chat.updateSelectedPersonaForChat for renderer tests without backend access. */
            updateSelectedPersonaForChat: async () => {
                return undefined;
            },
            /** Simulate chat.updateSelectedWorkspaceForChat for renderer tests without backend access. */
            updateSelectedWorkspaceForChat: async () => {
                return undefined;
            },
            ...overrides.chat,
        },
        message: {
            /** Simulate message.getFileDiff for renderer tests without backend access. */
            getFileDiff: async (): Promise<string | null> => {
                return null;
            },
            /** Simulate message.getByChat for renderer tests without backend access. */
            getByChat: async () => {
                return [];
            },
            /** Simulate message.save for renderer tests without backend access. */
            save: async () => {
                throw new Error('message.save not mocked');
            },
            /** Simulate message.update for renderer tests without backend access. */
            update: async () => {
                return undefined;
            },
            /** Simulate message.delete for renderer tests without backend access. */
            delete: async () => {
                return undefined;
            },
            ...overrides.message,
        },
        command: {
            /** Simulate command.listAll for renderer tests without backend access. */
            listAll: async () => {
                return [];
            },
            /** Simulate command.create for renderer tests without backend access. */
            create: async () => {
                throw new Error('command.create not mocked');
            },
            /** Simulate command.update for renderer tests without backend access. */
            update: async () => {
                throw new Error('command.update not mocked');
            },
            /** Simulate command.delete for renderer tests without backend access. */
            delete: async () => {
                return undefined;
            },
            /** Simulate command.execute for renderer tests without backend access. */
            execute: async () => {
                return {
                    name: '/noop',
                    resolvedText: '',
                };
            },
            ...overrides.command,
        },
        persona: {
            /** Simulate persona.getAll for renderer tests without backend access. */
            getAll: async () => {
                return [];
            },
            /** Simulate persona.getById for renderer tests without backend access. */
            getById: async () => {
                return undefined;
            },
            /** Simulate persona.getByName for renderer tests without backend access. */
            getByName: async () => {
                return undefined;
            },
            /** Simulate persona.create for renderer tests without backend access. */
            create: async () => {
                throw new Error('persona.create not mocked');
            },
            /** Simulate persona.update for renderer tests without backend access. */
            update: async () => {
                throw new Error('persona.update not mocked');
            },
            /** Simulate persona.delete for renderer tests without backend access. */
            delete: async () => {
                return undefined;
            },
            ...overrides.persona,
        },
        modelProvider: {
            /** Simulate modelProvider.getProviderForId for renderer tests without backend access. */
            getProviderForId: async () => {
                return undefined;
            },
            /** Simulate modelProvider.getProviders for renderer tests without backend access. */
            getProviders: async () => {
                return [];
            },
            /** Simulate modelProvider.getProvidersWithModels for renderer tests without backend access. */
            getProvidersWithModels: async () => {
                return [];
            },
            /** Simulate modelProvider.getAvailableModelsFromProviders for renderer tests without backend access. */
            getAvailableModelsFromProviders: async () => {
                return [];
            },
            /** Simulate modelProvider.addProvider for renderer tests without backend access. */
            addProvider: async () => {
                throw new Error('modelProvider.addProvider not mocked');
            },
            /** Simulate modelProvider.updateProvider for renderer tests without backend access. */
            updateProvider: async () => {
                throw new Error('modelProvider.updateProvider not mocked');
            },
            /** Simulate modelProvider.deleteModels for renderer tests without backend access. */
            deleteModels: async () => {
                return undefined;
            },
            /** Simulate modelProvider.deleteProvider for renderer tests without backend access. */
            deleteProvider: async () => {
                return undefined;
            },
            ...overrides.modelProvider,
        },
        webSearch: {
            /** Simulate webSearch.getConfig for renderer tests without backend access. */
            getConfig: async () => {
                return null;
            },
            /** Simulate webSearch.saveConfig for renderer tests without backend access. */
            saveConfig: async () => {
                throw new Error('webSearch.saveConfig not mocked');
            },
            /** Simulate webSearch.deleteConfig for renderer tests without backend access. */
            deleteConfig: async () => {
                return undefined;
            },
            ...overrides.webSearch,
        },
        mcpServer: {
            /** Simulate mcpServer.getAll for renderer tests without backend access. */
            getAll: async () => {
                return [];
            },
            /** Simulate mcpServer.getAllEnabled for renderer tests without backend access. */
            getAllEnabled: async () => {
                return [];
            },
            /** Simulate mcpServer.getById for renderer tests without backend access. */
            getById: async () => {
                return undefined;
            },
            /** Simulate mcpServer.getByName for renderer tests without backend access. */
            getByName: async () => {
                return undefined;
            },
            /** Simulate mcpServer.create for renderer tests without backend access. */
            create: async () => {
                throw new Error('mcpServer.create not mocked');
            },
            /** Simulate mcpServer.update for renderer tests without backend access. */
            update: async () => {
                throw new Error('mcpServer.update not mocked');
            },
            /** Simulate mcpServer.delete for renderer tests without backend access. */
            delete: async () => {
                return undefined;
            },
            /** Simulate mcpServer.enable for renderer tests without backend access. */
            enable: async () => {
                throw new Error('mcpServer.enable not mocked');
            },
            /** Simulate mcpServer.disable for renderer tests without backend access. */
            disable: async () => {
                throw new Error('mcpServer.disable not mocked');
            },
            /** Simulate mcpServer.refreshClient for renderer tests without backend access. */
            refreshClient: async () => {
                return undefined;
            },
            /** Simulate mcpServer.getClientCount for renderer tests without backend access. */
            getClientCount: async () => {
                return 0;
            },
            /** Simulate mcpServer.getServerTools for renderer tests without backend access. */
            getServerTools: async () => {
                return [];
            },
            /** Simulate mcpServer.getConnectionStatus for renderer tests without backend access. */
            getConnectionStatus: async () => {
                return { state: 'disconnected', signedIn: false };
            },
            /** Simulate mcpServer.startOAuth for renderer tests without backend access. */
            startOAuth: async () => {
                throw new Error('mcpServer.startOAuth not mocked');
            },
            /** Simulate mcpServer.cancelOAuth for renderer tests without backend access. */
            cancelOAuth: async () => {
                return undefined;
            },
            /** Simulate mcpServer.signOutOAuth for renderer tests without backend access. */
            signOutOAuth: async () => {
                return undefined;
            },
            /** Simulate mcpServer.updateToolApproval for renderer tests without backend access. */
            updateToolApproval: async () => {
                throw new Error('mcpServer.updateToolApproval not mocked');
            },
            ...overrides.mcpServer,
        },
        acpAgent: {
            /** Simulate acpAgent.getThoughtOptions for renderer tests without backend access. */
            getThoughtOptions: async () => {
                return { models: [], thoughts: [] };
            },
            /** Simulate acpAgent.getOptions for renderer tests without backend access. */
            getOptions: async () => {
                return { models: [], thoughts: [] };
            },
            /** Simulate acpAgent.getAll for renderer tests without backend access. */
            getAll: async () => {
                return [];
            },
            /** Simulate acpAgent.create for renderer tests without backend access. */
            create: async () => {
                throw new Error('acpAgent.create not mocked');
            },
            /** Simulate acpAgent.update for renderer tests without backend access. */
            update: async () => {
                throw new Error('acpAgent.update not mocked');
            },
            /** Simulate acpAgent.delete for renderer tests without backend access. */
            delete: async () => {
                return undefined;
            },
            /** Simulate acpAgent.enable for renderer tests without backend access. */
            enable: async () => {
                throw new Error('acpAgent.enable not mocked');
            },
            /** Simulate acpAgent.disable for renderer tests without backend access. */
            disable: async () => {
                throw new Error('acpAgent.disable not mocked');
            },
            /** Simulate acpAgent.getRegistry for renderer tests without backend access. */
            getRegistry: async () => {
                return { version: 'test', fetchedAt: null, agents: [] };
            },
            /** Simulate acpAgent.refreshRegistry for renderer tests without backend access. */
            refreshRegistry: async () => {
                return { version: 'test', fetchedAt: new Date(), agents: [] };
            },
            /** Simulate acpAgent.installFromRegistry for renderer tests without backend access. */
            installFromRegistry: async () => {
                throw new Error('acpAgent.installFromRegistry not mocked');
            },
            /** Simulate acpAgent.test for renderer tests without backend access. */
            test: async () => {
                return { ok: true, message: 'ok' };
            },
            ...overrides.acpAgent,
        },
        workflow: {
            /** Simulate workflow.list for renderer tests without backend access. */
            list: async () => {
                return [];
            },
            /** Simulate workflow.get for renderer tests without backend access. */
            get: async () => {
                return undefined;
            },
            /** Simulate workflow.create for renderer tests without backend access. */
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
            /** Simulate workflow.update for renderer tests without backend access. */
            update: async () => {
                return undefined;
            },
            /** Simulate workflow.delete for renderer tests without backend access. */
            delete: async () => {
                return undefined;
            },
            /** Simulate workflow.saveGraph for renderer tests without backend access. */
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
            /** Simulate workflow.runStart for renderer tests without backend access. */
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
            /** Simulate workflow.runCancel for renderer tests without backend access. */
            runCancel: async () => {
                return undefined;
            },
            /** Simulate workflow.runGet for renderer tests without backend access. */
            runGet: async () => {
                return undefined;
            },
            ...overrides.workflow,
        },
        task: {
            /** Simulate an inactive task unless a test supplies a reader. */
            openOutput: async () => {
                return null;
            },
            /** End unconfigured output readers. */
            readOutput: async () => {
                return null;
            },
            /** Simulate task.list for renderer tests without backend access. */
            list: async () => {
                return [];
            },
            /** Simulate task.get for renderer tests without backend access. */
            get: async () => {
                return undefined;
            },
            /** Simulate task.create for renderer tests without backend access. */
            create: async () => {
                throw new Error('task.create not mocked');
            },
            /** Simulate task.createPlan for renderer tests without backend access. */
            createPlan: async () => {
                throw new Error('Plan not mocked');
            },
            /** Simulate task.confirmReview for renderer tests without backend access. */
            confirmReview: async () => {
                throw new Error('No review');
            },
            /** Simulate task.update for renderer tests without backend access. */
            update: async () => {
                throw new Error('task.update not mocked');
            },
            /** Simulate task.close for renderer tests without backend access. */
            close: async () => {
                throw new Error('task.close not mocked');
            },
            /** Simulate task.overrideStatus for renderer tests without backend access. */
            overrideStatus: async () => {
                throw new Error('task.overrideStatus not mocked');
            },
            /** Simulate task.link for renderer tests without backend access. */
            link: async () => {
                return undefined;
            },
            /** Simulate task.unlink for renderer tests without backend access. */
            unlink: async () => {
                return undefined;
            },
            /** Simulate task.execute for renderer tests without backend access. */
            execute: async () => {
                throw new Error('task.execute not mocked');
            },
            /** Simulate task.cancel for renderer tests without backend access. */
            cancel: async () => {
                return undefined;
            },
            /** Simulate task.listComments for renderer tests without backend access. */
            listComments: async () => {
                return [];
            },
            /** Simulate task.createComment for renderer tests without backend access. */
            createComment: async () => {
                throw new Error('task.createComment not mocked');
            },
            ...overrides.task,
        },
        workspace: {
            /** Simulate workspace.list for renderer tests without backend access. */
            list: async () => {
                return [];
            },
            /** Simulate workspace.get for renderer tests without backend access. */
            get: async () => {
                return undefined;
            },
            /** Simulate workspace.create for renderer tests without backend access. */
            create: async () => {
                throw new Error('workspace.create not mocked');
            },
            /** Simulate workspace.update for renderer tests without backend access. */
            update: async () => {
                throw new Error('workspace.update not mocked');
            },
            /** Simulate workspace.delete for renderer tests without backend access. */
            delete: async () => {
                return false;
            },
            /** Simulate workspace.pickFolder for renderer tests without backend access. */
            pickFolder: async () => {
                return null;
            },
            /** Simulate workspace.checkReachability for renderer tests without backend access. */
            checkReachability: async () => {
                return { reachable: true };
            },
            /** Simulate workspace.checkAllReachability for renderer tests without backend access. */
            checkAllReachability: async () => {
                return {};
            },
            ...overrides.workspace,
        },
        user: {
            /** Simulate user.evaluateExperimentalFlags for renderer tests without backend access. */
            evaluateExperimentalFlags: async () => {
                return { tasks: true, workflow: true };
            },
            /** Simulate user.saveExperimentalFlag for renderer tests without backend access. */
            saveExperimentalFlag: async () => {
                return undefined;
            },
            /** Simulate user.getProfile for renderer tests without backend access. */
            getProfile: async () => {
                return {
                    name: 'Gaurav',
                    initials: 'GA',
                    photo: null,
                    isConfigured: true,
                };
            },
            /** Simulate user.saveProfile for renderer tests without backend access. */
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
            /** Simulate notification.inbox for renderer tests without backend access. */
            inbox: async () => {
                return { items: [], unread: 0 };
            },
        },
        powerMode: {
            /** Simulate powerMode.layout for renderer tests without backend access. */
            layout: async () => {
                return { status: 'error' };
            },
            ...overrides.powerMode,
        },
        guardrails: {
            /** Simulate guardrails.getConfig for renderer tests without backend access. */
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
            /** Simulate guardrails.saveConfig for renderer tests without backend access. */
            saveConfig: async (input) => {
                return {
                    id: 'mock-guardrails-id',
                    createdAt: new Date(),
                    updatedAt: new Date(),
                    ...input,
                };
            },
            /** Simulate guardrails.evaluate for renderer tests without backend access. */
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
            /** Simulate streaming.sendMessage for renderer tests without backend access. */
            sendMessage: () => {
                return undefined;
            },
            /** Simulate streaming.abortMessage for renderer tests without backend access. */
            abortMessage: () => {
                return undefined;
            },
            /** Simulate streaming.runStreamStart for renderer tests without backend access. */
            runStreamStart: () => {
                return undefined;
            },
            /** Simulate streaming.runStreamAbort for renderer tests without backend access. */
            runStreamAbort: () => {
                return undefined;
            },
            /** Simulate streaming.onData for renderer tests without backend access. */
            onData: () => {
                return undefined;
            },
            /** Simulate streaming.onEnd for renderer tests without backend access. */
            onEnd: () => {
                return undefined;
            },
            /** Simulate streaming.onError for renderer tests without backend access. */
            onError: () => {
                return undefined;
            },
            /** Simulate streaming.removeListeners for renderer tests without backend access. */
            removeListeners: () => {
                return undefined;
            },
            ...overrides.streaming,
        },
        skill: {
            /** Simulate skill.getAll for renderer tests without backend access. */
            getAll: async () => {
                return [];
            },
            /** Simulate skill.getByName for renderer tests without backend access. */
            getByName: async () => {
                return undefined;
            },
            /** Simulate skill.getContent for renderer tests without backend access. */
            getContent: async () => {
                return undefined;
            },
            /** Simulate skill.upload for renderer tests without backend access. */
            upload: async (input) => {
                return {
                    name: input.name ?? 'uploaded-skill',
                    description: 'Mock uploaded skill',
                    path: `/mock/skills/${input.name ?? 'uploaded-skill'}`,
                    isBuiltIn: false,
                };
            },
            /** Simulate skill.delete for renderer tests without backend access. */
            delete: async () => {
                return true;
            },
            ...overrides.skill,
        },
        workspaceMemory: {
            /** Simulate workspaceMemory.getFeatureState for renderer tests. */
            getFeatureState: async () => {
                return { ok: true, data: { previewEnabled: false, tasksEnabled: false } };
            },
            /** Simulate workspaceMemory.overview for renderer tests. */
            overview: async () => {
                return {
                    ok: true,
                    data: {
                        revision: 0,
                        epoch: '00000000-0000-4000-8000-000000000000',
                        reachable: true,
                        activeBrief: null,
                        latestHandover: null,
                        recentDecisions: [],
                        entryCount: 0,
                        taskAttention: { available: false },
                        previewEnabled: false,
                        supportedActions: ['create', 'edit', 'archive', 'restore', 'delete', 'clear', 'export'],
                    },
                };
            },
            /** Simulate workspaceMemory.list for renderer tests. */
            list: async () => {
                return { ok: true, data: { revision: 0, items: [] } };
            },
            /** Simulate workspaceMemory.detail for renderer tests. */
            detail: async () => {
                return { ok: false, code: 'UNAVAILABLE', message: 'Not mocked', retryable: false };
            },
            /** Simulate workspaceMemory.capture for renderer tests. */
            capture: async () => {
                return { ok: false, code: 'UNAVAILABLE', message: 'Not mocked', retryable: false };
            },
            /** Simulate workspaceMemory.prepareWrite for renderer tests. */
            prepareWrite: async () => {
                return { ok: false, code: 'UNAVAILABLE', message: 'Not mocked', retryable: false };
            },
            /** Simulate workspaceMemory.commit for renderer tests. */
            commit: async () => {
                return { ok: false, code: 'UNAVAILABLE', message: 'Not mocked', retryable: false };
            },
            /** Simulate workspaceMemory.prepareDraft for renderer tests. */
            prepareDraft: async () => {
                return { ok: false, code: 'UNAVAILABLE', message: 'Not mocked', retryable: false };
            },
            /** Simulate workspaceMemory.generateDraft for renderer tests. */
            generateDraft: async () => {
                return { ok: false, code: 'UNAVAILABLE', message: 'Not mocked', retryable: false };
            },
            /** Simulate workspaceMemory.prepareTurn for renderer tests. */
            prepareTurn: async () => {
                return { ok: false, code: 'UNAVAILABLE', message: 'Not mocked', retryable: false };
            },
            /** Simulate workspaceMemory.prepareExport for renderer tests. */
            prepareExport: async () => {
                return { ok: false, code: 'UNAVAILABLE', message: 'Not mocked', retryable: false };
            },
            /** Simulate workspaceMemory.deliverExport for renderer tests. */
            deliverExport: async () => {
                return { ok: false, code: 'UNAVAILABLE', message: 'Not mocked', retryable: false };
            },
            /** Simulate workspaceMemory.cancel for renderer tests. */
            cancel: async () => {
                return { ok: true, data: { status: 'cancelled' } };
            },
            ...overrides.workspaceMemory,
        },
    };
}
