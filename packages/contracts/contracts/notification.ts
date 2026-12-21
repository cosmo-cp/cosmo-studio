import type { InboxRequest, InboxResult } from 'core/types/notifications';

export interface NotificationApi {
    inbox(request: InboxRequest): Promise<InboxResult>;
}
