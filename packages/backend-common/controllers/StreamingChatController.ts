import type { ChatAbortArgs, ChatSendMessageArgs } from 'core/dto';
import { getCoreLogger } from 'core/platform/CoreLogger';
import type { IpcMainEvent, WebContents } from 'electron';
import { inject, injectable } from 'inversify';
import { z } from 'zod';
import { IpcController, IpcOn, IpcRendererOn } from '../ipc/Decorators';
import { ChatStreamingService } from '../services/ChatStreamingService';
import { runWithWorkspaceMemoryCaller } from '../services/workspace-memory/callerContext';
import { TYPES } from '../types';
import { Controller } from './Controller';

const chatSendMessageArgsSchema = z.strictObject({
    chatId: z.string().min(1),
    messages: z.array(z.custom<ChatSendMessageArgs['messages'][number]>()),
    streamChannel: z.string().min(1),
    modelIdentifier: z.string().optional(),
    reasoningEffort: z.enum(['low', 'medium', 'high']).nullable().optional(),
    agentThoughtLevel: z.strictObject({ id: z.string().min(1), value: z.string().min(1) }).optional(),
    agentModel: z.strictObject({ id: z.string().min(1), value: z.string().min(1) }).optional(),
    mcpTools: z.array(z.strictObject({ serverId: z.string(), name: z.string() })).optional(),
    personaId: z.string().optional(),
    personaName: z.string().optional(),
    runtime: z.enum(['model', 'agent']).optional(),
    agentId: z.string().nullable().optional(),
    agentCwd: z.string().nullable().optional(),
    workspaceId: z.string().nullable().optional(),
    memoryReviewId: z.string().min(1).max(128).optional(),
});
const chatAbortArgsSchema = z.custom<ChatAbortArgs>();

@injectable()
@IpcController('streamingChat')
export class StreamingChatController implements Controller {
    private readonly activeStreams = new Map<string, AbortController>();
    private readonly streamOwners = new Map<string, WebContents>();

    constructor(
        @inject(TYPES.ChatStreamingService)
        private readonly chatStreamingService: ChatStreamingService,
    ) {}

    @IpcOn('sendMessage', z.tuple([chatSendMessageArgsSchema]))
    public async sendMessage(args: ChatSendMessageArgs, event: IpcMainEvent) {
        const webContents = event.sender as WebContents;
        if (this.activeStreams.has(args.streamChannel)) {
            getCoreLogger().warn('Rejected duplicate stream channel');
            return;
        }
        const controller = this.chatStreamingService.runs.start(args.chatId);
        if (!controller) {
            if (!webContents.isDestroyed())
                webContents.send(`${args.streamChannel}-error`, {
                    message: 'A response is already running for this chat',
                });
            return;
        }
        this.activeStreams.set(args.streamChannel, controller);
        this.streamOwners.set(args.streamChannel, webContents);

        try {
            const callerId = typeof webContents.id === 'number' ? `electron-wc-${webContents.id}` : 'local-default';
            const stream = await runWithWorkspaceMemoryCaller({ callerId: callerId, transport: 'electron' }, () => {
                return this.chatStreamingService.createMessageStream(args, controller.signal);
            });
            for await (const chunk of stream) {
                if (webContents.isDestroyed()) {
                    getCoreLogger().info('WebContents destroyed, stopping stream.');
                    controller.abort();
                    break;
                }
                webContents.send(`${args.streamChannel}-data`, chunk);
            }
            this.chatStreamingService.runs.finish(args.chatId, controller);
            if (!webContents.isDestroyed()) {
                webContents.send(`${args.streamChannel}-end`);
            }
        } catch (error) {
            getCoreLogger().error('Failed to start streamText:', error);
            controller.abort();
            this.chatStreamingService.runs.finish(args.chatId, controller);
            if (!webContents.isDestroyed()) {
                webContents.send(`${args.streamChannel}-error`, error);
            }
        } finally {
            if (this.activeStreams.get(args.streamChannel) === controller) {
                this.activeStreams.delete(args.streamChannel);
                this.streamOwners.delete(args.streamChannel);
            }
            this.chatStreamingService.runs.finish(args.chatId, controller);
        }
    }

    @IpcOn('abortMessage', z.tuple([chatAbortArgsSchema]))
    public abortMessage(args: ChatAbortArgs, event: IpcMainEvent) {
        const controller = this.activeStreams.get(args.streamChannel);
        if (controller && !controller.signal.aborted && this.streamOwners.get(args.streamChannel) === event.sender) {
            controller.abort();
            getCoreLogger().info(`Aborted stream for channel: ${args.streamChannel}`);
        }
    }

    @IpcRendererOn('data')
    public onData(channel: string, listener: (data: unknown) => void): () => void {
        // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
        return () => {};
    }

    @IpcRendererOn('end')
    public onEnd(channel: string, listener: () => void): () => void {
        // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
        return () => {};
    }

    @IpcRendererOn('error')
    public onError(channel: string, listener: (error: unknown) => void): () => void {
        // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
        return () => {};
    }
}
