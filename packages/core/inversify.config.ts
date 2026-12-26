import 'reflect-metadata';
import { Container } from 'inversify';
import { DatabaseManager } from './database/DatabaseManager';
import { SingleUserAuthContext, type AuthContext } from './platform/AuthContext';
import type { ComputeRuntimeDriver } from './platform/ComputeRuntimeDriver';
import { HostProcessComputeDriver } from './platform/HostProcessComputeDriver';
import { CommunityLicenseService, type LicenseService } from './platform/LicenseService';
import { Base64SecretStore, type SecretStore } from './platform/SecretStore';
import { NoOpTelemetryEmitter, type TelemetryEmitter } from './platform/TelemetryEmitter';
import { AcpAgentRepository } from './repositories/AcpAgentRepository';
import { ChatRepository } from './repositories/ChatRepository';
import { CommandRepository } from './repositories/CommandRepository';
import { GuardrailsConfigRepository } from './repositories/GuardrailsConfigRepository';
import { McpServerRepository } from './repositories/McpServerRepository';
import { MessageRepository } from './repositories/MessageRepository';
import { ModelProviderRepository } from './repositories/ModelProviderRepository';
import { PersonaRepository } from './repositories/PersonaRepository';
import { NotificationRepository } from './repositories/NotificationRepository';
import { PowerModeLayoutRepository } from './repositories/PowerModeLayoutRepository';
import { TaskCommentRepository } from './repositories/TaskCommentRepository';
import { TaskRepository } from './repositories/TaskRepository';
import { UserProfileRepository } from './repositories/UserProfileRepository';
import { WebSearchConfigRepository } from './repositories/WebSearchConfigRepository';
import { WorkflowRepository } from './repositories/WorkflowRepository';
import { WorkflowRunRepository } from './repositories/WorkflowRunRepository';
import { WorkspaceMemoryRepository } from './repositories/WorkspaceMemoryRepository';
import { WorkspaceRepository } from './repositories/WorkspaceRepository';
import { AcpAgentService } from './services/AcpAgentService';
import { AcpRegistryService } from './services/AcpRegistryService';
import { ChatService } from './services/ChatService';
import { CommandService } from './services/CommandService';
import { GuardrailsService } from './services/GuardrailsService';
import { McpClientManager } from './services/McpClientManager';
import { McpOAuthService } from './services/McpOAuthService';
import { McpServerService } from './services/McpServerService';
import { MessageService } from './services/MessageService';
import { ModelProviderService } from './services/ModelProviderService';
import { PersonaService } from './services/PersonaService';
import { SkillService } from './services/SkillService';
import { TaskCommentService } from './services/TaskCommentService';
import { TaskService } from './services/TaskService';
import { UserProfileService } from './services/UserProfileService';
import { WebSearchConfigService } from './services/WebSearchConfigService';
import { WorkflowRunService } from './services/WorkflowRunService';
import { WorkflowService } from './services/WorkflowService';
import { WorkspaceMemoryService } from './services/WorkspaceMemoryService';
import { WorkspaceService } from './services/WorkspaceService';
import { CORETYPES } from './types/types';

const coreContainer = new Container();

// Database & Platform SPIs
coreContainer.bind<DatabaseManager>(CORETYPES.DatabaseManager).to(DatabaseManager).inSingletonScope();
coreContainer.bind<SecretStore>(CORETYPES.SecretStore).to(Base64SecretStore).inSingletonScope();
coreContainer
    .bind<ComputeRuntimeDriver>(CORETYPES.ComputeRuntimeDriver)
    .to(HostProcessComputeDriver)
    .inSingletonScope();
coreContainer.bind<LicenseService>(CORETYPES.LicenseService).to(CommunityLicenseService).inSingletonScope();
coreContainer.bind<TelemetryEmitter>(CORETYPES.TelemetryEmitter).to(NoOpTelemetryEmitter).inSingletonScope();
coreContainer.bind<AuthContext>(CORETYPES.AuthContext).to(SingleUserAuthContext).inSingletonScope();

// Repositories
coreContainer
    .bind<NotificationRepository>(CORETYPES.NotificationRepository)
    .to(NotificationRepository)
    .inSingletonScope();
coreContainer
    .bind<PowerModeLayoutRepository>(CORETYPES.PowerModeLayoutRepository)
    .to(PowerModeLayoutRepository)
    .inSingletonScope();
coreContainer.bind<ChatRepository>(CORETYPES.ChatRepository).to(ChatRepository).inSingletonScope();
coreContainer.bind<MessageRepository>(CORETYPES.MessageRepository).to(MessageRepository).inSingletonScope();
coreContainer
    .bind<ModelProviderRepository>(CORETYPES.ModelProviderRepository)
    .to(ModelProviderRepository)
    .inSingletonScope();
coreContainer.bind<PersonaRepository>(CORETYPES.PersonaRepository).to(PersonaRepository).inSingletonScope();
coreContainer.bind<CommandRepository>(CORETYPES.CommandRepository).to(CommandRepository).inSingletonScope();
coreContainer.bind<McpServerRepository>(CORETYPES.McpServerRepository).to(McpServerRepository).inSingletonScope();
coreContainer.bind<AcpAgentRepository>(CORETYPES.AcpAgentRepository).to(AcpAgentRepository).inSingletonScope();
coreContainer
    .bind<WebSearchConfigRepository>(CORETYPES.WebSearchConfigRepository)
    .to(WebSearchConfigRepository)
    .inSingletonScope();
coreContainer.bind<WorkflowRepository>(CORETYPES.WorkflowRepository).to(WorkflowRepository).inSingletonScope();
coreContainer.bind<WorkflowRunRepository>(CORETYPES.WorkflowRunRepository).to(WorkflowRunRepository).inSingletonScope();
coreContainer.bind<TaskRepository>(CORETYPES.TaskRepository).to(TaskRepository).inSingletonScope();
coreContainer.bind<TaskCommentRepository>(CORETYPES.TaskCommentRepository).to(TaskCommentRepository).inSingletonScope();
coreContainer.bind<WorkspaceRepository>(CORETYPES.WorkspaceRepository).to(WorkspaceRepository).inSingletonScope();
coreContainer
    .bind<WorkspaceMemoryRepository>(CORETYPES.WorkspaceMemoryRepository)
    .to(WorkspaceMemoryRepository)
    .inSingletonScope();
coreContainer.bind<UserProfileRepository>(CORETYPES.UserProfileRepository).to(UserProfileRepository).inSingletonScope();
coreContainer
    .bind<GuardrailsConfigRepository>(CORETYPES.GuardrailsConfigRepository)
    .to(GuardrailsConfigRepository)
    .inSingletonScope();

// Services
coreContainer.bind<ChatService>(CORETYPES.ChatService).to(ChatService).inSingletonScope();
coreContainer.bind<MessageService>(CORETYPES.MessageService).to(MessageService).inSingletonScope();
coreContainer.bind<ModelProviderService>(CORETYPES.ModelProviderService).to(ModelProviderService).inSingletonScope();
coreContainer.bind<PersonaService>(CORETYPES.PersonaService).to(PersonaService).inSingletonScope();
coreContainer.bind<CommandService>(CORETYPES.CommandService).to(CommandService).inSingletonScope();
coreContainer.bind<McpServerService>(CORETYPES.McpServerService).to(McpServerService).inSingletonScope();
coreContainer.bind<McpClientManager>(CORETYPES.McpClientManager).to(McpClientManager).inSingletonScope();
coreContainer.bind<McpOAuthService>(CORETYPES.McpOAuthService).to(McpOAuthService).inSingletonScope();
coreContainer.bind<AcpAgentService>(CORETYPES.AcpAgentService).to(AcpAgentService).inSingletonScope();
coreContainer.bind<AcpRegistryService>(CORETYPES.AcpRegistryService).to(AcpRegistryService).inSingletonScope();
coreContainer
    .bind<WebSearchConfigService>(CORETYPES.WebSearchConfigService)
    .to(WebSearchConfigService)
    .inSingletonScope();
coreContainer.bind<WorkflowService>(CORETYPES.WorkflowService).to(WorkflowService).inSingletonScope();
coreContainer.bind<WorkflowRunService>(CORETYPES.WorkflowRunService).to(WorkflowRunService).inSingletonScope();
coreContainer.bind<TaskService>(CORETYPES.TaskService).to(TaskService).inSingletonScope();
coreContainer.bind<TaskCommentService>(CORETYPES.TaskCommentService).to(TaskCommentService).inSingletonScope();
coreContainer.bind<WorkspaceService>(CORETYPES.WorkspaceService).to(WorkspaceService).inSingletonScope();
coreContainer
    .bind<WorkspaceMemoryService>(CORETYPES.WorkspaceMemoryService)
    .to(WorkspaceMemoryService)
    .inSingletonScope();
coreContainer.bind<UserProfileService>(CORETYPES.UserProfileService).to(UserProfileService).inSingletonScope();
coreContainer.bind<GuardrailsService>(CORETYPES.GuardrailsService).to(GuardrailsService).inSingletonScope();
coreContainer.bind<SkillService>(CORETYPES.SkillService).to(SkillService).inSingletonScope();

export { coreContainer };
