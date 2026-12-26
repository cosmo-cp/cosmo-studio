import { UIMessage } from 'ai';
import { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import {
    acpAgent,
    acpRegistryCache,
    chat,
    command,
    guardrailsConfig,
    mcpServer,
    message,
    model,
    modelProvider,
    persona,
    task,
    taskComment,
    userProfile,
    webSearchConfig,
    workflow,
    workflowRun,
    workflowRunEvent,
    workflowVersion,
    workspace,
} from './database/schema/schema';

type Optional<T, K extends keyof T> = Omit<T, K> & Pick<Partial<T>, K>;
type TenantAuditFields = 'organizationId' | 'userId';

//full entity based dto
export type Message = InferSelectModel<typeof message>;
export type Chat = InferSelectModel<typeof chat>;

// DTOs for new database entry
export type NewChat = Omit<InferInsertModel<typeof chat>, TenantAuditFields>;
export type NewMessage = Omit<InferInsertModel<typeof message>, TenantAuditFields | 'workspaceSnapshot'>;

// The full model, retrieved from the database with a decrypted apiKey.
export type ModelProvider = InferSelectModel<typeof modelProvider>;
// The raw type used for inserting a record into the database.
export type ModelProviderInsert = InferInsertModel<typeof modelProvider>;

// New type for user input, omitting DB-managed fields.
export type ModelProviderCreateInput = Omit<ModelProviderInsert, 'id' | 'createdAt' | 'updatedAt' | TenantAuditFields>;

// The safe model for sending to the renderer process (no API key).
export type ModelProviderLite = Optional<ModelProvider, 'apiKey' | 'config'>;
export type ModelIdentifier = Pick<Chat, 'selectedProvider' | 'selectedModelId'>;
export type PersonaIdentifier = Pick<Chat, 'selectedPersonaId'>;
export type ChatRuntime = 'model' | 'agent';
export type AgentIdentifier = Pick<Chat, 'selectedAgentId' | 'selectedRuntime'>;

// Simple Model interface (kept here for full context)
export type Model = InferSelectModel<typeof model>;
export type ModelInsert = InferInsertModel<typeof model>;

export type NewModel = Omit<Model, 'id' | 'createdAt' | 'updatedAt' | 'providerId' | TenantAuditFields>;
export type ModelLite = Omit<Model, 'providerId'>;

export type Persona = InferSelectModel<typeof persona>;
export type NewPersona = InferInsertModel<typeof persona>;
export type PersonaCreateInput = Omit<NewPersona, 'id' | 'createdAt' | 'updatedAt' | TenantAuditFields>;
export type PersonaUpdateInput = Partial<PersonaCreateInput>;

export interface SkillManifest {
    name: string;
    description: string;
    path: string;
    license?: string;
    disableModelInvocation?: boolean;
    metadata?: Record<string, unknown>;
    content?: string;
    isBuiltIn: boolean;
}

export interface SkillUploadInput {
    name?: string;
    content?: string;
    archiveBase64?: string;
}

export type Command = InferSelectModel<typeof command>;
export type NewCommand = InferInsertModel<typeof command>;
export type CommandCreateInput = Omit<NewCommand, 'id' | 'createdAt' | 'updatedAt' | TenantAuditFields>;
export type CommandUpdateInput = Partial<CommandCreateInput>;

export interface CommandDefinition {
    id?: string;
    name: string;
    description: string;
    template: string;
    argumentLabel?: string | null;
    builtIn: boolean;
}

export interface CommandExecution {
    name: string;
    argument?: string;
    resolvedText: string;
}

export interface McpToolDefinition {
    name: string;
    title?: string;
    description?: string;
}

export type ProviderWithModels = ModelProviderLite & {
    models: ModelLite[];
};

export type WebSearchConfig = InferSelectModel<typeof webSearchConfig>;
export type WebSearchConfigInsert = InferInsertModel<typeof webSearchConfig>;
export type WebSearchConfigCreateInput = Omit<
    WebSearchConfigInsert,
    'id' | 'createdAt' | 'updatedAt' | TenantAuditFields
>;
export interface WebSearchConfigView {
    id: string;
    createdAt: Date;
    updatedAt: Date | null;
    type: WebSearchConfig['type'];
    enabled: boolean;
    hasApiKey: boolean;
}
export interface WebSearchConfigSaveInput {
    type: WebSearchConfig['type'];
    enabled: boolean;
    apiKey?: string | null;
}

export type ChatWithMessages = Chat & {
    messages: UIMessage[];
    workspace?: Workspace | null;
};

export interface McpToolSelection {
    serverId: string;
    name: string;
}

export interface AcpOptionSelection {
    id: string;
    value: string;
}

export interface AcpAgentOptionsQuery {
    agentId: string;
    workspaceId: string | null;
    cwd: string | null;
    agentModel?: AcpOptionSelection;
}

export interface AcpThoughtQuery {
    chatId: string;
    agentId: string;
    workspaceId: string | null;
    cwd: string | null;
    personaId: string | null;
    mcpTools?: McpToolSelection[];
    agentModel?: AcpOptionSelection;
}

export interface AcpThoughtOption {
    id: string;
    currentValue: string;
    options: { value: string; name: string }[];
}

export interface AcpSessionOptions {
    models: AcpThoughtOption[];
    thoughts: AcpThoughtOption[];
}

export interface ChatSendMessageArgs {
    chatId: string;
    messages: UIMessage[];
    streamChannel: string;
    mcpTools?: McpToolSelection[];
    modelIdentifier?: string;
    reasoningEffort?: 'low' | 'medium' | 'high' | null;
    agentThoughtLevel?: AcpOptionSelection;
    agentModel?: AcpOptionSelection;
    personaId?: string;
    personaName?: string;
    runtime?: ChatRuntime;
    agentId?: string | null;
    agentCwd?: string | null;
    workspaceId?: string | null;
    memoryReviewId?: string;
}

export interface ChatAbortArgs {
    streamChannel: string;
}

// MCP Server Transport Configurations
export interface SseTransportConfig {
    url: string;
    headers?: Record<string, string>;
}

export interface HttpTransportConfig {
    url: string;
    headers?: Record<string, string>;
    oauth?: { clientId: string };
}

export interface McpConnectionStatus {
    state: 'disconnected' | 'connected' | 'sign-in-required' | 'signing-in' | 'error';
    signedIn: boolean;
    message?: string;
}

export interface StdioTransportConfig {
    command: string;
    args?: string[];
    env?: Record<string, string>;
    cwd?: string;
}

export type McpTransportConfig = SseTransportConfig | HttpTransportConfig | StdioTransportConfig;

// MCP Server DTOs
export type McpServer = InferSelectModel<typeof mcpServer>;
export type McpServerInsert = InferInsertModel<typeof mcpServer>;
export type McpServerCreateInput = Omit<McpServerInsert, 'id' | 'createdAt' | 'updatedAt' | TenantAuditFields>;
export type McpServerUpdateInput = Partial<Omit<McpServerInsert, 'id' | 'createdAt' | 'updatedAt' | TenantAuditFields>>;

export type AcpAgent = InferSelectModel<typeof acpAgent>;
export type AcpAgentInsert = InferInsertModel<typeof acpAgent>;
export type AcpRegistryCache = InferSelectModel<typeof acpRegistryCache>;
export type AcpRegistryCacheInsert = InferInsertModel<typeof acpRegistryCache>;
export type AcpAgentCreateInput = Omit<AcpAgentInsert, 'id' | 'createdAt' | 'updatedAt' | TenantAuditFields>;
export type AcpAgentUpdateInput = Partial<AcpAgentCreateInput>;

export interface AcpAgentView extends Omit<AcpAgent, 'env'> {
    envKeys: string[];
}

export interface AcpAgentRuntimeConfig extends AcpAgent {
    env: Record<string, string>;
}

export interface AcpRegistryAgent {
    id: string;
    name: string;
    version: string;
    description?: string;
    repository?: string;
    website?: string;
    authors?: string[];
    license?: string;
    icon?: string;
    distribution: Record<string, unknown>;
}

export interface AcpRegistryView {
    version: string;
    fetchedAt: Date | null;
    agents: AcpRegistryAgent[];
    error?: string;
}

export interface AcpRegistryInstallInput {
    registryId: string;
    defaultCwd?: string | null;
    defaultWorkspaceId?: string | null;
    authMethodId?: string | null;
    enabled?: boolean;
    mcpServerIds?: string[];
}

export interface AcpAgentTestResult {
    ok: boolean;
    message: string;
    authMethods?: string[];
}

export interface WorkflowGraph {
    nodes: Record<string, unknown>[];
    edges: Record<string, unknown>[];
    config?: Record<string, unknown>;
}

export type Workflow = InferSelectModel<typeof workflow>;
export type WorkflowInsert = InferInsertModel<typeof workflow>;
export type WorkflowCreateInput = Omit<
    WorkflowInsert,
    'id' | 'createdAt' | 'updatedAt' | 'latestVersion' | 'status' | TenantAuditFields
>;

export type WorkflowVersion = InferSelectModel<typeof workflowVersion>;
export type WorkflowVersionInsert = InferInsertModel<typeof workflowVersion>;

export type WorkflowRun = InferSelectModel<typeof workflowRun>;
export type WorkflowRunInsert = Omit<InferInsertModel<typeof workflowRun>, TenantAuditFields>;

export type WorkflowRunEvent = InferSelectModel<typeof workflowRunEvent>;
export type WorkflowRunEventInsert = InferInsertModel<typeof workflowRunEvent>;
export type WorkflowRunStatus = WorkflowRun & { events: WorkflowRunEvent[] };

export type WorkflowRunStreamEventType =
    | 'step.started'
    | 'step.completed'
    | 'tool.call'
    | 'approval.required'
    | 'error'
    | 'finished';

export interface WorkflowRunStreamEventEnvelope {
    runId: string;
    type: WorkflowRunStreamEventType;
    timestamp: string;
    sequence: number;
    payload?: Record<string, unknown>;
    message?: string;
}

export interface WorkflowRunStreamStartArgs {
    runId: string;
    streamChannel: string;
    afterSequence?: number;
}

export interface WorkflowRunStreamAbortArgs {
    streamChannel: string;
}

// Task entity DTOs
export type {
    TaskSchedule,
    TaskScheduleOnceAt,
    TaskScheduleOnceNow,
    TaskScheduleRecurring,
} from './types/taskSchedule';
export type Task = InferSelectModel<typeof task>;
export type TaskInsert = InferInsertModel<typeof task>;
export type TaskCreateInput = Omit<
    TaskInsert,
    'id' | 'createdAt' | 'updatedAt' | 'closedAt' | 'nextTaskId' | 'nextRunAt' | TenantAuditFields
> & { requestId?: string };
export type TaskUpdateInput = Partial<
    Omit<TaskInsert, 'id' | 'createdAt' | 'updatedAt' | 'nextRunAt' | TenantAuditFields>
>;

export interface TaskWithLinks extends Task {
    nextTask?: Task | null;
    previousTask?: Task | null;
    workspace?: Workspace | null;
}

export interface TaskListFilter {
    status?: Task['status'];
    includeClosed?: boolean;
}

// TaskComment entity DTOs
export type TaskComment = InferSelectModel<typeof taskComment>;
export type TaskCommentInsert = InferInsertModel<typeof taskComment>;
export type TaskCommentCreateInput = Omit<TaskCommentInsert, 'id' | 'createdAt' | TenantAuditFields>;
export type TaskCommentInput = Omit<TaskCommentCreateInput, 'taskId'>;

// Workspace entity DTOs
export type Workspace = InferSelectModel<typeof workspace>;
export type WorkspaceInsert = InferInsertModel<typeof workspace>;
export type WorkspaceCreateInput = {
    allowConcurrentSessions?: boolean;
    name?: string;
    path: string;
};
export type WorkspaceUpdateInput = {
    allowConcurrentSessions?: boolean;
    name?: string;
    path?: string;
};
export interface PathValidationResult {
    isValid: boolean;
    canonicalPath?: string;
    error?: string;
}
export interface WorkspaceReachabilityResult {
    reachable: boolean;
    canonicalPath?: string;
    error?: string;
}

export type UserProfileRecord = InferSelectModel<typeof userProfile>;
export type NewUserProfileRecord = InferInsertModel<typeof userProfile>;

export interface UserProfile {
    name: string;
    initials: string;
    photo?: string | null;
    isConfigured: boolean;
}

export interface UserProfileSaveInput {
    name: string;
    photo?: string | null;
}

export interface ExperimentalFlags {
    notifications?: boolean;
    tasks: boolean;
    workflow: boolean;
    workspaceMemory?: boolean;
}

export type GuardrailsConfig = InferSelectModel<typeof guardrailsConfig>;
export type NewGuardrailsConfig = InferInsertModel<typeof guardrailsConfig>;

export interface GuardrailsConfigView {
    id: string;
    createdAt: Date;
    updatedAt?: Date | null;
    enabled: boolean;
    injectionEnabled: boolean;
    injectionMode: 'heuristic' | 'pattern';
    injectionThreshold: number;
    leakageEnabled: boolean;
    leakageMode: 'heuristic' | 'pattern';
    leakageThreshold: number;
    piiEnabled: boolean;
    piiMode: 'redact' | 'block';
    secretEnabled: boolean;
    secretMode: 'block' | 'redact';
}

export interface GuardrailsConfigSaveInput {
    enabled: boolean;
    injectionEnabled: boolean;
    injectionMode: 'heuristic' | 'pattern';
    injectionThreshold: number;
    leakageEnabled: boolean;
    leakageMode: 'heuristic' | 'pattern';
    leakageThreshold: number;
    piiEnabled: boolean;
    piiMode: 'redact' | 'block';
    secretEnabled: boolean;
    secretMode: 'block' | 'redact';
}

export interface GuardrailFinding {
    guardId: string;
    guardName: string;
    passed: boolean;
    reason?: string;
}

export interface GuardrailsEvaluateResult {
    passed: boolean;
    blocked: boolean;
    redacted: boolean;
    violations: GuardrailFinding[];
    sanitizedText?: string;
    originalText: string;
}

// Only reviewable content crosses the chat boundary.
export type ChatTaskChange = { title?: string; description?: string } | { comment: string } | { close: true };
export type ChatTaskResult = {
    requestId: string;
    tasks: Array<Pick<Task, 'id' | 'title' | 'status'> & { description?: string }>;
    change?: ChatTaskChange;
    notice?: string;
};
