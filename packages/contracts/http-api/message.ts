import type { NewMessage, Message } from 'core/dto';
import type { UIMessage } from 'ai';
import type { MessageApi } from '../contracts/message';
import { callRpc } from './common';

export const messageHttpApi: MessageApi = {
    getByChat: (chatId: string) => {
        return callRpc<UIMessage[]>('message', 'getByChat', [chatId]);
    },
    getFileDiff: (chatId: string, messageId: string, path: string) => {
        return callRpc<string | null>('message', 'getFileDiff', [chatId, messageId, path]);
    },
    save: (newMessage: NewMessage) => {
        return callRpc<Message>('message', 'save', [newMessage]);
    },
    update: (id: string, updates: Partial<NewMessage>) => {
        return callRpc<void>('message', 'update', [id, updates]);
    },
    delete: (id: string) => {
        return callRpc<void>('message', 'delete', [id]);
    },
};
