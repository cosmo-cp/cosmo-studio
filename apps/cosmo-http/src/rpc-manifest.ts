import { ChatController } from 'backend-common/controllers/ChatController';
import { ModelProviderController } from 'backend-common/controllers/ModelProviderController';
import { MessageController } from 'backend-common/controllers/MessageController';
import { PersonaController } from 'backend-common/controllers/PersonaController';
import { SkillController } from 'backend-common/controllers/SkillController';
import { CommandController } from 'backend-common/controllers/CommandController';
import { McpServerController } from 'backend-common/controllers/McpServerController';
import { WebSearchController } from 'backend-common/controllers/WebSearchController';
import { WorkflowController } from 'backend-common/controllers/WorkflowController';
import { AcpAgentController } from 'backend-common/controllers/AcpAgentController';
import { TaskController } from 'backend-common/controllers/TaskController';
import { WorkspaceController } from 'backend-common/controllers/WorkspaceController';
import { WorkspaceMemoryController } from 'backend-common/controllers/WorkspaceMemoryController';
import { UserController } from 'backend-common/controllers/UserController';
import { GuardrailsController } from 'backend-common/controllers/GuardrailsController';
import { NotificationController } from 'backend-common/controllers/NotificationController';
import { PowerModeController } from 'backend-common/controllers/PowerModeController';

export const rpcControllerConstructors = [
    ChatController,
    ModelProviderController,
    MessageController,
    PersonaController,
    SkillController,
    CommandController,
    McpServerController,
    WebSearchController,
    WorkflowController,
    AcpAgentController,
    TaskController,
    WorkspaceController,
    WorkspaceMemoryController,
    UserController,
    GuardrailsController,
    NotificationController,
    PowerModeController,
] as const;
