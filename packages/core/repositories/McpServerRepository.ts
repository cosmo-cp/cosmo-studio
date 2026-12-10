import { and, asc, eq } from 'drizzle-orm';
import { inject, injectable } from 'inversify';
import { DatabaseManager } from '../database/DatabaseManager';
import { mcpOAuthGrant, mcpServer } from '../database/schema/schema';
import { McpServer, McpServerInsert, McpServerUpdateInput } from '../dto';
import { CORETYPES } from '../types/types';

@injectable()
export class McpServerRepository {
    private db;

    constructor(@inject(CORETYPES.DatabaseManager) databaseManager: DatabaseManager) {
        this.db = databaseManager.getInstance();
    }

    public async getAll(): Promise<McpServer[]> {
        return this.db.select().from(mcpServer).orderBy(asc(mcpServer.name));
    }

    public async getAllEnabled(): Promise<McpServer[]> {
        return this.db.select().from(mcpServer).where(eq(mcpServer.enabled, true)).orderBy(asc(mcpServer.name));
    }

    public async getById(id: string): Promise<McpServer | undefined> {
        const result = await this.db.select().from(mcpServer).where(eq(mcpServer.id, id)).limit(1);
        return result[0];
    }

    public async getByName(name: string): Promise<McpServer | undefined> {
        const result = await this.db.select().from(mcpServer).where(eq(mcpServer.name, name)).limit(1);
        return result[0];
    }

    public async create(data: McpServerInsert): Promise<McpServer> {
        const now = new Date();
        const [createdServer] = await this.db
            .insert(mcpServer)
            .values({
                ...data,
                createdAt: data.createdAt ?? now,
                updatedAt: data.updatedAt ?? now,
            })
            .returning();
        return createdServer;
    }

    public async update(id: string, updates: McpServerUpdateInput): Promise<McpServer> {
        const [updatedServer] = await this.db
            .update(mcpServer)
            .set({
                ...updates,
                updatedAt: new Date(),
            })
            .where(eq(mcpServer.id, id))
            .returning();
        return updatedServer;
    }

    public async delete(id: string): Promise<void> {
        await this.db.delete(mcpServer).where(eq(mcpServer.id, id));
    }

    // Match the grant to the endpoint and OAuth client configuration that created it.
    public async getOAuthGrant(id: string) {
        const [grant] = await this.db.select().from(mcpOAuthGrant).where(eq(mcpOAuthGrant.serverId, id));
        return grant;
    }

    // Keep token rotation atomic and isolated from user-editable configuration.
    public async saveOAuthGrant(id: string, binding: string, encryptedGrant: string): Promise<void> {
        await this.db
            .insert(mcpOAuthGrant)
            .values({ serverId: id, binding: binding, encryptedGrant: encryptedGrant })
            .onConflictDoUpdate({
                target: mcpOAuthGrant.serverId,
                set: { binding: binding, encryptedGrant: encryptedGrant },
            });
    }

    // A stale client must not clear a grant renewed by a different connection.
    public async deleteOAuthGrant(id: string, encryptedGrant?: string): Promise<void> {
        await this.db
            .delete(mcpOAuthGrant)
            .where(
                and(
                    eq(mcpOAuthGrant.serverId, id),
                    encryptedGrant === undefined ? undefined : eq(mcpOAuthGrant.encryptedGrant, encryptedGrant),
                ),
            );
    }
}
