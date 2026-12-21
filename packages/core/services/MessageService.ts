import { UIMessage } from 'ai';
import { inject, injectable } from 'inversify';
import { Message, NewMessage } from '../dto';
import { MessageRepository } from '../repositories/MessageRepository';
import { CORETYPES } from '../types/types';
import { toUiMessages } from '../uiMessageMapper';

@injectable()
export class MessageService {
    constructor(@inject(CORETYPES.MessageRepository) private messageRepository: MessageRepository) {}

    public async getMessagesByChatId(chatId: string): Promise<UIMessage[]> {
        const messages = await this.messageRepository.getMessagesByChatId(chatId);
        return toUiMessages(messages);
    }

    // Load a saved diff only when the user opens its preview.
    public async getFileDiff(chatId: string, messageId: string, path: string): Promise<string | null> {
        return this.messageRepository.getFileDiff(chatId, messageId, path);
    }

    // Accept workspace context only from internal turn orchestration.
    public async createMessage(
        newMessage: NewMessage,
        workspaceSnapshot?: Message['workspaceSnapshot'],
    ): Promise<Message> {
        return this.messageRepository.create(newMessage, workspaceSnapshot);
    }

    public async updateMessage(id: string, updates: Partial<NewMessage>): Promise<Message> {
        return this.messageRepository.update(id, updates);
    }

    public async deleteMessage(id: string): Promise<void> {
        return this.messageRepository.delete(id);
    }
}
