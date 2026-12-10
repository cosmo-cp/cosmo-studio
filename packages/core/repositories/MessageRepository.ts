import { and, asc, eq } from 'drizzle-orm';
import { inject, injectable } from 'inversify';
import { DatabaseManager } from '../database/DatabaseManager';
import { chat, message } from '../database/schema/chatSchema';
import { Message, NewMessage } from '../dto';
import { CORETYPES } from '../types/types';
import { isValidUuid } from '../utils/uuid';

@injectable()
export class MessageRepository {
    private db;

    constructor(@inject(CORETYPES.DatabaseManager) databaseManager: DatabaseManager) {
        this.db = databaseManager.getInstance();
    }

    public async getMessagesByChatId(chatId: string): Promise<Message[]> {
        return this.db.select().from(message).where(eq(message.chatId, chatId)).orderBy(asc(message.createdAt));
    }

    // Retrieve only the patch belonging to the selected assistant response and file.
    public async getFileDiff(chatId: string, messageId: string, path: string): Promise<string | null> {
        const row = await this.db.query.message.findFirst({
            columns: { changedFiles: true },
            where: and(eq(message.id, messageId), eq(message.chatId, chatId), eq(message.role, 'assistant')),
        });
        return (
            row?.changedFiles?.find((file) => {
                return file.path === path;
            })?.patch ?? null
        );
    }

    // Distinguish legacy messages from turns that explicitly had no workspace.
    public async getWorkspaceSnapshot(
        chatId: string,
        messageId: string,
    ): Promise<Message['workspaceSnapshot'] | undefined> {
        if (!isValidUuid(messageId)) return undefined;
        const row = await this.db.query.message.findFirst({
            columns: { workspaceSnapshot: true },
            where: and(eq(message.id, messageId), eq(message.chatId, chatId)),
        });
        return row?.workspaceSnapshot;
    }

    // Persist the backend's workspace snapshot with the message and chat summary.
    public async create(newMessage: NewMessage, workspaceSnapshot?: Message['workspaceSnapshot']): Promise<Message> {
        return this.db.transaction(async (tx) => {
            const existingMessages = await tx
                .select()
                .from(message)
                .where(eq(message.chatId, newMessage.chatId))
                .limit(1);

            const now = new Date();
            const [createdMessage] = await tx
                .insert(message)
                .values({
                    id: newMessage.id,
                    chatId: newMessage.chatId,
                    role: newMessage.role,
                    text: newMessage.text,
                    reasoning: newMessage.reasoning,
                    modelIdentifier: newMessage.modelIdentifier,
                    personaName: newMessage.personaName,
                    workspaceSnapshot: workspaceSnapshot,
                    changedFiles: newMessage.changedFiles,
                    createdAt: now,
                })
                .onConflictDoNothing({ target: message.id })
                .returning();

            // A repeated send can reuse only its own user message, without rewriting its snapshot or chat summary.
            if (!createdMessage) {
                if (newMessage.id && newMessage.role === 'user') {
                    const saved = await tx.query.message.findFirst({
                        where: and(
                            eq(message.id, newMessage.id),
                            eq(message.chatId, newMessage.chatId),
                            eq(message.role, 'user'),
                        ),
                    });
                    if (saved) return saved;
                }
                throw new Error('Message ID already belongs to another message');
            }

            const chatUpdate: Partial<typeof chat.$inferInsert> = {
                lastMessageAt: now,
            };

            if (newMessage.text) {
                chatUpdate.lastMessage = newMessage.text.slice(0, 200);
            }

            if (existingMessages.length === 0 && newMessage.text) {
                chatUpdate.title = newMessage.text.slice(0, 50);
            }

            await tx.update(chat).set(chatUpdate).where(eq(chat.id, newMessage.chatId));

            return createdMessage;
        });
    }

    public async update(id: string, updates: Partial<NewMessage>): Promise<Message> {
        const result = await this.db
            .update(message)
            .set({ ...updates, workspaceSnapshot: undefined })
            .where(eq(message.id, id))
            .returning();
        return result[0];
    }

    public async delete(id: string): Promise<void> {
        await this.db.delete(message).where(eq(message.id, id));
    }
}
