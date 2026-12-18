import type { InboxRequest, InboxResult } from 'core/types/notifications';
import type { NotificationApi } from '../contracts/notification';
import { callRpc } from './common';

export const notificationHttpApi: NotificationApi = {
    inbox: (request: InboxRequest) => {
        return callRpc<InboxResult>('notification', 'inbox', [request]);
    },
};
