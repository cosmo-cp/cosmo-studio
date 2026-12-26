import type { CosmoApi } from 'contracts/api';
import { chatApi as chatRpcApi } from './api/chat';
import { modelProviderApi as modelProviderRpcApi } from './api/modelProvider';
import { messageApi as messageRpcApi } from './api/message';
import { personaApi as personaRpcApi } from './api/persona';
import { skillApi as skillRpcApi } from './api/skill';
import { commandApi as commandRpcApi } from './api/command';
import { mcpServerApi as mcpServerRpcApi } from './api/mcpServer';
import { webSearchApi as webSearchRpcApi } from './api/webSearch';
import { workflowApi as workflowRpcApi } from './api/workflow';
import { acpAgentApi as acpAgentRpcApi } from './api/acpAgent';
import { taskApi as taskRpcApi } from './api/task';
import { workspaceApi as workspaceRpcApi } from './api/workspace';
import { workspaceMemoryApi as workspaceMemoryRpcApi } from './api/workspaceMemory';
import { userApi as userRpcApi } from './api/user';
import { guardrailsApi as guardrailsRpcApi } from './api/guardrails';
import { notificationApi as notificationRpcApi } from './api/notification';
import { powerModeApi as powerModeRpcApi } from './api/powerMode';
import { streamingApi } from './api/streaming';

export const rpcApi: CosmoApi = {
    chat: chatRpcApi,
    modelProvider: modelProviderRpcApi,
    message: messageRpcApi,
    persona: personaRpcApi,
    skill: skillRpcApi,
    command: commandRpcApi,
    mcpServer: mcpServerRpcApi,
    webSearch: webSearchRpcApi,
    workflow: workflowRpcApi,
    acpAgent: acpAgentRpcApi,
    task: taskRpcApi,
    workspace: workspaceRpcApi,
    workspaceMemory: workspaceMemoryRpcApi,
    user: userRpcApi,
    guardrails: guardrailsRpcApi,
    notification: notificationRpcApi,
    powerMode: powerModeRpcApi,
    streaming: streamingApi,
};
