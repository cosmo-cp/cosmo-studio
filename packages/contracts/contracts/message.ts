import type { NewMessage, Message } from 'core/dto';
import type { UIMessage } from 'ai';

export interface MessageApi {
    getByChat(chatId: string): Promise<UIMessage[]>;
    getFileDiff(chatId: string, messageId: string, path: string): Promise<string | null>;
    save(newMessage: NewMessage): Promise<Message>;
    update(id: string, updates: Partial<NewMessage>): Promise<void>;
    delete(id: string): Promise<void>;
}
