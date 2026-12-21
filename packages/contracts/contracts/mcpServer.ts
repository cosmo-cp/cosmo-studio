import type {
    McpServer,
    McpServerCreateInput,
    McpServerUpdateInput,
    McpToolDefinition,
    McpConnectionStatus,
} from 'core/dto';

export interface McpServerApi {
    getAll(): Promise<McpServer[]>;
    getAllEnabled(): Promise<McpServer[]>;
    getById(id: string): Promise<McpServer | undefined>;
    getByName(name: string): Promise<McpServer | undefined>;
    create(data: McpServerCreateInput): Promise<McpServer>;
    update(id: string, updates: McpServerUpdateInput): Promise<McpServer>;
    delete(id: string): Promise<void>;
    enable(id: string): Promise<McpServer>;
    disable(id: string): Promise<McpServer>;
    refreshClient(id: string): Promise<void>;
    getClientCount(): Promise<number>;
    getServerTools(id: string): Promise<McpToolDefinition[]>;
    getConnectionStatus(id: string): Promise<McpConnectionStatus>;
    startOAuth(id: string): Promise<string | null>;
    cancelOAuth(id: string): Promise<void>;
    signOutOAuth(id: string): Promise<void>;
    updateToolApproval(serverId: string, toolName: string, needsApproval: boolean): Promise<McpServer>;
}
