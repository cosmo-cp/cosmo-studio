import type {
    McpConnectionStatus,
    McpServer,
    McpServerCreateInput,
    McpServerUpdateInput,
    McpToolDefinition,
} from 'core/dto';
import { McpClientManager } from 'core/services/McpClientManager';
import { McpServerService } from 'core/services/McpServerService';
import { CORETYPES } from 'core/types/types';
import { inject, injectable, optional } from 'inversify';
import { z } from 'zod';
import { IpcController, IpcHandler } from '../ipc/Decorators';
import { TYPES } from '../types';
import { Controller } from './Controller';

const mcpServerCreateSchema = z.custom<McpServerCreateInput>();
const mcpServerUpdateSchema = z.custom<McpServerUpdateInput>();

export type OpenMcpOAuthPage = (url: string) => Promise<void>;

@injectable()
@IpcController('mcpServer')
export class McpServerController implements Controller {
    constructor(
        @inject(CORETYPES.McpServerService) private mcpServerService: McpServerService,
        @inject(CORETYPES.McpClientManager) private mcpClientManager: McpClientManager,
        @inject(TYPES.OpenMcpOAuthPage) @optional() private readonly openOAuthPage?: OpenMcpOAuthPage,
    ) {}

    @IpcHandler('getAll', z.tuple([]))
    public async getAll(): Promise<McpServer[]> {
        return this.mcpServerService.getAll();
    }

    @IpcHandler('getAllEnabled', z.tuple([]))
    public async getAllEnabled(): Promise<McpServer[]> {
        return this.mcpServerService.getAllEnabled();
    }

    @IpcHandler('getById', z.tuple([z.string().min(1)]))
    public async getById(id: string): Promise<McpServer | undefined> {
        return this.mcpServerService.getById(id);
    }

    @IpcHandler('getByName', z.tuple([z.string().min(1)]))
    public async getByName(name: string): Promise<McpServer | undefined> {
        return this.mcpServerService.getByName(name);
    }

    @IpcHandler('create', z.tuple([mcpServerCreateSchema]))
    public async create(data: McpServerCreateInput): Promise<McpServer> {
        const server = await this.mcpServerService.create(data);
        // Initialize the client if it's enabled
        if (server.enabled) {
            try {
                await this.mcpClientManager.createClient(server.id);
            } catch (error) {
                console.error(`Failed to initialize MCP client for server ${server.name}:`, error);
            }
        }
        return server;
    }

    @IpcHandler('update', z.tuple([z.string().min(1), mcpServerUpdateSchema]))
    public async update(id: string, updates: McpServerUpdateInput): Promise<McpServer> {
        const server = await this.mcpServerService.update(id, updates);
        // Refresh the client if it exists
        try {
            await this.mcpClientManager.refreshClient(id);
        } catch (error) {
            console.error(`Failed to refresh MCP client for server ${server.name}:`, error);
        }
        return server;
    }

    @IpcHandler('delete', z.tuple([z.string().min(1)]))
    public async delete(id: string): Promise<void> {
        await this.mcpClientManager.removeClient(id);
        return this.mcpServerService.delete(id);
    }

    @IpcHandler('enable', z.tuple([z.string().min(1)]))
    public async enable(id: string): Promise<McpServer> {
        const server = await this.mcpServerService.enable(id);
        // Initialize the client
        try {
            await this.mcpClientManager.createClient(id);
        } catch (error) {
            console.error(`Failed to initialize MCP client for server ${server.name}:`, error);
        }
        return server;
    }

    @IpcHandler('disable', z.tuple([z.string().min(1)]))
    public async disable(id: string): Promise<McpServer> {
        await this.mcpClientManager.removeClient(id);
        return this.mcpServerService.disable(id);
    }

    // Keep a pending browser sign-in alive when refreshing connections from settings.
    @IpcHandler('refreshClient', z.tuple([z.string().min(1)]))
    public async refreshClient(id: string): Promise<void> {
        if (this.mcpClientManager.getConnectionStatus(id).state === 'signing-in') return;
        try {
            await this.mcpClientManager.refreshClient(id);
        } catch (error) {
            if (this.mcpClientManager.getConnectionStatus(id).state !== 'sign-in-required') throw error;
        }
    }

    @IpcHandler('getClientCount', z.tuple([]))
    public async getClientCount(): Promise<number> {
        return this.mcpClientManager.getClientCount();
    }

    @IpcHandler('getServerTools', z.tuple([z.string().min(1)]))
    public async getServerTools(id: string): Promise<McpToolDefinition[]> {
        return this.mcpClientManager.getToolsForServer(id);
    }

    // Give settings a safe summary independent of the tool list.
    @IpcHandler('getConnectionStatus', z.tuple([z.uuid()]))
    public async getConnectionStatus(id: string): Promise<McpConnectionStatus> {
        return this.mcpClientManager.getConnectionStatus(id);
    }

    // Launch desktop consent in the system browser and let HTTP clients navigate their own tab.
    @IpcHandler('startOAuth', z.tuple([z.uuid()]))
    public async startOAuth(id: string): Promise<string | null> {
        const authorizationUrl = await this.mcpClientManager.startOAuth(id);
        if (!this.openOAuthPage) return authorizationUrl;
        try {
            await this.openOAuthPage(authorizationUrl);
            return null;
        } catch {
            this.mcpClientManager.cancelOAuth(id);
            throw new Error('Could not open the browser for MCP sign-in.');
        }
    }

    // Release the callback listener when the user abandons browser consent.
    @IpcHandler('cancelOAuth', z.tuple([z.uuid()]))
    public async cancelOAuth(id: string): Promise<void> {
        this.mcpClientManager.cancelOAuth(id);
    }

    // Remove backend-held tokens without exposing them to the renderer.
    @IpcHandler('signOutOAuth', z.tuple([z.uuid()]))
    public async signOutOAuth(id: string): Promise<void> {
        await this.mcpClientManager.signOutOAuth(id);
    }

    @IpcHandler('updateToolApproval', z.tuple([z.string().min(1), z.string().min(1), z.boolean()]))
    public async updateToolApproval(serverId: string, toolName: string, needsApproval: boolean): Promise<McpServer> {
        const server = await this.mcpServerService.getById(serverId);
        if (!server) {
            throw new Error(`MCP server with ID ${serverId} not found.`);
        }

        const currentApprovals = (server.toolApprovals as Record<string, boolean>) ?? {};
        const updatedApprovals = { ...currentApprovals, [toolName]: needsApproval };

        const updated = await this.mcpServerService.update(serverId, { toolApprovals: updatedApprovals });

        // Refresh the cached client to pick up updated tool approvals
        try {
            await this.mcpClientManager.refreshClient(serverId);
        } catch (error) {
            console.error(`Failed to refresh MCP client for server ${server.name}:`, error);
        }

        return updated;
    }
}
