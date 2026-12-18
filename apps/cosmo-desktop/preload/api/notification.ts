import { ipcRenderer } from 'electron';
import type { InboxRequest } from 'core/types/notifications';
import type { NotificationApi } from 'contracts/contracts/notification';

export const notificationApi: NotificationApi = {
    inbox: (request: InboxRequest) => {
        return ipcRenderer.invoke('notification:inbox', request);
    },
};
