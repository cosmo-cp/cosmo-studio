import type { UIMessage } from 'ai';
import type { Message, NewMessage } from 'core/dto';
import { MessageService } from 'core/services/MessageService';
import { CORETYPES } from 'core/types/types';
import { inject, injectable } from 'inversify';
import { z } from 'zod';
import { IpcController, IpcHandler } from '../ipc/Decorators';

// Workspace snapshots come from the backend that runs the turn.
function hasNoWorkspaceSnapshot(value: unknown): boolean {
    return typeof value === 'object' && value !== null && !('workspaceSnapshot' in value);
}

const newMessageSchema = z.custom<NewMessage>(hasNoWorkspaceSnapshot);
const messageUpdateSchema = z.custom<Partial<NewMessage>>(hasNoWorkspaceSnapshot);

@injectable()
@IpcController('message')
export class MessageController {
    constructor(@inject(CORETYPES.MessageService) private messageService: MessageService) {}

    @IpcHandler('getByChat', z.tuple([z.string().min(1)]))
    public async getByChat(chatId: string): Promise<UIMessage[]> {
        return this.messageService.getMessagesByChatId(chatId);
    }

    // Serve a captured turn diff without accessing the current working tree.
    @IpcHandler('getFileDiff', z.tuple([z.uuid(), z.uuid(), z.string().min(1).max(4096)]))
    public async getFileDiff(chatId: string, messageId: string, path: string): Promise<string | null> {
        return this.messageService.getFileDiff(chatId, messageId, path);
    }

    @IpcHandler('save', z.tuple([newMessageSchema]))
    public async save(newMessage: NewMessage): Promise<Message> {
        return this.messageService.createMessage(newMessage);
    }

    @IpcHandler('update', z.tuple([z.string().min(1), messageUpdateSchema]))
    public async update(id: string, updates: Partial<NewMessage>) {
        return this.messageService.updateMessage(id, updates);
    }

    @IpcHandler('delete', z.tuple([z.string().min(1)]))
    public async delete(id: string) {
        return this.messageService.deleteMessage(id);
    }
}
