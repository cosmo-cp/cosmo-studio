import type { UIMessage } from 'ai';
import type { Message, NewMessage } from 'core/dto';
import type { MessageService } from 'core/services/MessageService';
import { describe, expect, it, vi } from 'vitest';
import { IPC_ARGS_SCHEMA_METADATA_KEY, type IpcArgsSchema } from '../ipc/Decorators';
import { MessageController } from './MessageController';

describe('MessageController', () => {
    it('rejects client-supplied workspace snapshots on save and update', () => {
        const schemas = Reflect.getMetadata(IPC_ARGS_SCHEMA_METADATA_KEY, MessageController) as Record<
            'save' | 'update',
            IpcArgsSchema
        >;
        const input = { chatId: 'c', role: 'user', text: 'hi' };
        const workspaceSnapshot = { path: '/other-workspace' };

        expect(schemas.save.safeParse([input]).success).toBe(true);
        expect(schemas.save.safeParse([{ ...input, workspaceSnapshot: workspaceSnapshot }]).success).toBe(false);
        expect(schemas.update.safeParse(['m', { text: 'updated' }]).success).toBe(true);
        expect(schemas.update.safeParse(['m', { workspaceSnapshot: workspaceSnapshot }]).success).toBe(false);
    });

    it('delegates message operations to the service', async () => {
        const uiMessages: UIMessage[] = [{ id: 'm', role: 'user', parts: [] } as UIMessage];
        const created = { id: 'm' } as Message;
        const updated = { id: 'm' } as Message;

        const service = {
            getMessagesByChatId: vi.fn().mockResolvedValue(uiMessages),
            getFileDiff: vi.fn().mockResolvedValue('saved patch'),
            createMessage: vi.fn().mockResolvedValue(created),
            updateMessage: vi.fn().mockResolvedValue(updated),
            deleteMessage: vi.fn().mockResolvedValue(undefined),
        } as unknown as MessageService;

        const controller = new MessageController(service);

        await expect(controller.getByChat('c')).resolves.toEqual(uiMessages);
        expect(service.getMessagesByChatId).toHaveBeenCalledWith('c');
        await expect(controller.getFileDiff('c', 'm', 'README.md')).resolves.toBe('saved patch');
        expect(service.getFileDiff).toHaveBeenCalledWith('c', 'm', 'README.md');

        const newMessage: NewMessage = {
            chatId: 'c',
            role: 'user',
            text: 'hi',
            reasoning: null,
        } as unknown as NewMessage;
        await expect(controller.save(newMessage)).resolves.toEqual(created);
        expect(service.createMessage).toHaveBeenCalledWith(newMessage);

        await expect(controller.update('m', { text: 'updated' } as Partial<NewMessage>)).resolves.toEqual(updated);
        expect(service.updateMessage).toHaveBeenCalledWith('m', { text: 'updated' });

        await controller.delete('m');
        expect(service.deleteMessage).toHaveBeenCalledWith('m');
    });
});
