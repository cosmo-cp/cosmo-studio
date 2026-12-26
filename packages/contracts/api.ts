import { chatHttpApi } from './http-api/chat';
import type { ChatApi } from './contracts/chat';
import { modelProviderHttpApi } from './http-api/modelProvider';
import type { ModelProviderApi } from './contracts/modelProvider';
import { messageHttpApi } from './http-api/message';
import type { MessageApi } from './contracts/message';
import { personaHttpApi } from './http-api/persona';
import type { PersonaApi } from './contracts/persona';
import { skillHttpApi } from './http-api/skill';
import type { SkillApi } from './contracts/skill';
import { commandHttpApi } from './http-api/command';
import type { CommandApi } from './contracts/command';
import { mcpServerHttpApi } from './http-api/mcpServer';
import type { McpServerApi } from './contracts/mcpServer';
import { webSearchHttpApi } from './http-api/webSearch';
import type { WebSearchApi } from './contracts/webSearch';
import { workflowHttpApi } from './http-api/workflow';
import type { WorkflowApi } from './contracts/workflow';
import { acpAgentHttpApi } from './http-api/acpAgent';
import type { AcpAgentApi } from './contracts/acpAgent';
import { taskHttpApi } from './http-api/task';
import type { TaskApi } from './contracts/task';
import { workspaceHttpApi } from './http-api/workspace';
import type { WorkspaceApi } from './contracts/workspace';
import { workspaceMemoryHttpApi } from './http-api/workspaceMemory';
import type { WorkspaceMemoryApi } from './contracts/workspaceMemory';
import { userHttpApi } from './http-api/user';
import type { UserApi } from './contracts/user';
import { guardrailsHttpApi } from './http-api/guardrails';
import type { GuardrailsApi } from './contracts/guardrails';
import { notificationHttpApi } from './http-api/notification';
import type { NotificationApi } from './contracts/notification';
import { powerModeHttpApi } from './http-api/powerMode';
import type { PowerModeApi } from './contracts/powerMode';
import { streamingHttpApi } from './http-api/streaming';
import type { StreamingApi } from './contracts/streaming';

export type { ChatApi } from './contracts/chat';
export type { ModelProviderApi } from './contracts/modelProvider';
export type { MessageApi } from './contracts/message';
export type { PersonaApi } from './contracts/persona';
export type { SkillApi } from './contracts/skill';
export type { CommandApi } from './contracts/command';
export type { McpServerApi } from './contracts/mcpServer';
export type { WebSearchApi } from './contracts/webSearch';
export type { WorkflowApi } from './contracts/workflow';
export type { AcpAgentApi } from './contracts/acpAgent';
export type { TaskApi } from './contracts/task';
export type { WorkspaceApi } from './contracts/workspace';
export type { WorkspaceMemoryApi } from './contracts/workspaceMemory';
export type { UserApi } from './contracts/user';
export type { GuardrailsApi } from './contracts/guardrails';
export type { NotificationApi } from './contracts/notification';
export type { PowerModeApi } from './contracts/powerMode';
export type { StreamingApi } from './contracts/streaming';

export interface CosmoApi {
    chat: ChatApi;
    modelProvider: ModelProviderApi;
    message: MessageApi;
    persona: PersonaApi;
    skill: SkillApi;
    command: CommandApi;
    mcpServer: McpServerApi;
    webSearch: WebSearchApi;
    workflow: WorkflowApi;
    acpAgent: AcpAgentApi;
    task: TaskApi;
    workspace: WorkspaceApi;
    workspaceMemory: WorkspaceMemoryApi;
    user: UserApi;
    guardrails: GuardrailsApi;
    notification: NotificationApi;
    powerMode: PowerModeApi;
    streaming: StreamingApi;
}

export const httpApi: CosmoApi = {
    chat: chatHttpApi,
    modelProvider: modelProviderHttpApi,
    message: messageHttpApi,
    persona: personaHttpApi,
    skill: skillHttpApi,
    command: commandHttpApi,
    mcpServer: mcpServerHttpApi,
    webSearch: webSearchHttpApi,
    workflow: workflowHttpApi,
    acpAgent: acpAgentHttpApi,
    task: taskHttpApi,
    workspace: workspaceHttpApi,
    workspaceMemory: workspaceMemoryHttpApi,
    user: userHttpApi,
    guardrails: guardrailsHttpApi,
    notification: notificationHttpApi,
    powerMode: powerModeHttpApi,
    streaming: streamingHttpApi,
};
