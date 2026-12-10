import { ipcRenderer } from 'electron';
import type { NewMessage } from 'core/dto';
import type { MessageApi } from 'contracts/contracts/message';

export const messageApi: MessageApi = {
    getByChat: (chatId: string) => {
        return ipcRenderer.invoke('message:getByChat', chatId);
    },
    getFileDiff: (chatId: string, messageId: string, path: string) => {
        return ipcRenderer.invoke('message:getFileDiff', chatId, messageId, path);
    },
    save: (newMessage: NewMessage) => {
        return ipcRenderer.invoke('message:save', newMessage);
    },
    update: (id: string, updates: Partial<NewMessage>) => {
        return ipcRenderer.invoke('message:update', id, updates);
    },
    delete: (id: string) => {
        return ipcRenderer.invoke('message:delete', id);
    },
};
