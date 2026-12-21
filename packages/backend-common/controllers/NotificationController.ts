import type { NotificationRepository } from 'core/repositories/NotificationRepository';
import { inboxSchema, type InboxRequest, type InboxResult } from 'core/types/notifications';
import { CORETYPES } from 'core/types/types';
import { inject, injectable } from 'inversify';
import { z } from 'zod';
import { IpcController, IpcHandler } from '../ipc/Decorators';
import type { Controller } from './Controller';

@injectable()
@IpcController('notification')
export class NotificationController implements Controller {
    // Only backend producers can create events.
    constructor(@inject(CORETYPES.NotificationRepository) private readonly repository: NotificationRepository) {}
    // Share strict validation between HTTP and IPC.
    @IpcHandler('inbox', z.tuple([inboxSchema]))
    public async inbox(request: InboxRequest): Promise<InboxResult> {
        return this.repository.inbox(request);
    }
}
