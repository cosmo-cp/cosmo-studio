import { constants } from 'node:fs';
import { type FileHandle, open, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { FILE_PREVIEW_CHANNEL, FILE_PREVIEW_MAX_BYTES, type FilePreviewResult } from 'contracts/desktop-api';
import { type BrowserWindow, dialog } from 'electron';
import { z } from 'zod';
import { getLocalFilePath, isFileRequestSender, networkPath } from './local-file';

const requestId = z.uuid();
const requestSchema = z.tuple([
    z.discriminatedUnion('action', [
        z.strictObject({
            action: z.literal('open'),
            id: requestId,
            url: z.string().regex(/^file:\/\//i),
            chatId: z.uuid(),
            messageId: z.string().min(1).max(128).optional(),
        }),
        z.strictObject({ action: z.literal(['read', 'close']), id: requestId }),
    ]),
]);
const imageTypes = new Map([
    ['.png', 'image/png'],
    ['.apng', 'image/apng'],
    ['.jpg', 'image/jpeg'],
    ['.jpeg', 'image/jpeg'],
    ['.webp', 'image/webp'],
    ['.gif', 'image/gif'],
    ['.avif', 'image/avif'],
    ['.bmp', 'image/bmp'],
    ['.ico', 'image/x-icon'],
    ['.svg', 'image/svg+xml'],
]);

const chunkSize = 256 * 1024;
const closed = { status: 'closed' } as const;
type PreviewError = Extract<FilePreviewResult, { status: 'error' }>['reason'];

interface PreviewSession {
    id: string;
    controller: AbortController;
    mime?: string;
    decoder: TextDecoder;
    file?: FileHandle;
    size: number;
    offset: number;
    reading: boolean;
}

// Keep filesystem details out of errors sent to the renderer.
function previewError(reason: PreviewError): FilePreviewResult {
    return { status: 'error', reason: reason };
}

// Resolve workspace membership using canonical paths, including symlink destinations.
function isInsideWorkspace(file: string, root: string): boolean {
    const relative = path.relative(root, file);
    return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`);
}

// Keep a single pull-based reader per window so switching files releases the old handle.
export function registerFilePreviewHandler(
    window: BrowserWindow,
    rendererUrl: string,
    workspaceForPreview: (chatId: string, messageId?: string) => Promise<string | undefined>,
): void {
    const renderer = new URL(rendererUrl);
    const { webContents } = window;
    let current: PreviewSession | undefined;

    // Cancel any pending confirmation and release the descriptor when the request ends.
    function closePreview(session = current): void {
        if (!session) return;
        if (current === session) current = undefined;
        session.controller.abort();
        const file = session.file;
        session.file = undefined;
        void file?.close().catch((): void => {
            return;
        });
    }

    webContents.once('destroyed', () => {
        return closePreview();
    });
    webContents.on('did-start-navigation', (details) => {
        if (details.isMainFrame && !details.isSameDocument) closePreview();
    });

    webContents.ipc.handle(FILE_PREVIEW_CHANNEL, async (event, ...args: unknown[]): Promise<FilePreviewResult> => {
        if (!isFileRequestSender(window, renderer, event)) return previewError('invalid');
        const parsed = requestSchema.safeParse(args);
        if (!parsed.success) return previewError('invalid');
        const [request] = parsed.data;

        if (request.action !== 'open') {
            const session = current;
            if (!session || session.id !== request.id) return closed;
            if (request.action === 'close') {
                closePreview(session);
                return closed;
            }
            if (!session.file || session.reading) return previewError('invalid');
            session.reading = true;
            try {
                const buffer = Buffer.allocUnsafe(Math.min(chunkSize, session.size - session.offset));
                const { bytesRead } = await session.file.read(buffer, 0, buffer.length, session.offset);
                if (current !== session) return closed;
                session.offset += bytesRead;
                const done = bytesRead === 0 || session.offset === session.size;
                if (session.mime) {
                    if (done) closePreview(session);
                    // Copy only initialized bytes, including on a short read.
                    return {
                        status: 'image',
                        mime: session.mime,
                        data: Uint8Array.from(buffer.subarray(0, bytesRead)).buffer,
                        bytesRead: session.offset,
                        done: done,
                    };
                }
                let text: string;
                try {
                    text = session.decoder.decode(buffer.subarray(0, bytesRead), { stream: !done });
                    if (text.includes('\0')) throw new Error('Binary file');
                } catch {
                    closePreview(session);
                    return previewError('unsupported');
                }
                if (done) closePreview(session);
                return { status: 'chunk', text: text, bytesRead: session.offset, done: done };
            } catch {
                closePreview(session);
                return previewError('unreadable');
            } finally {
                session.reading = false;
            }
        }

        closePreview();
        const session: PreviewSession = {
            id: request.id,
            controller: new AbortController(),
            decoder: new TextDecoder('utf-8', { fatal: true }),
            size: 0,
            offset: 0,
            reading: false,
        };
        current = session;
        let pendingFile: FileHandle | undefined;
        try {
            const filePath = getLocalFilePath(request.url);
            if (!filePath) return previewError('invalid');
            const resolved = await realpath(filePath);
            if (networkPath.test(resolved)) return previewError('invalid');
            const info = await stat(resolved);
            if (!info.isFile()) return previewError('unsupported');
            if (info.size > FILE_PREVIEW_MAX_BYTES) return previewError('tooLarge');

            const workspace = await workspaceForPreview(request.chatId, request.messageId);
            if (current !== session) return closed;
            const workspacePath =
                workspace && isInsideWorkspace(resolved, workspace)
                    ? path.relative(workspace, resolved).split(path.sep)
                    : undefined;
            if (!workspacePath) {
                const { response } = await dialog.showMessageBox(window, {
                    type: 'question',
                    message: 'Preview this local file?',
                    detail: resolved,
                    buttons: ['Cancel', 'Preview'],
                    defaultId: 0,
                    cancelId: 0,
                    signal: session.controller.signal,
                });
                if (response !== 1 || current !== session) return closed;
            }

            pendingFile = await open(resolved, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
            const opened = await pendingFile.stat();
            if (current !== session) return closed;
            if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino)
                return previewError('unreadable');
            if (opened.size > FILE_PREVIEW_MAX_BYTES) return previewError('tooLarge');
            session.mime = imageTypes.get(path.extname(resolved).toLowerCase());
            session.size = opened.size;
            session.file = pendingFile;
            pendingFile = undefined;
            return {
                status: 'opened',
                name: path.basename(resolved),
                size: session.size,
                ...(workspacePath && { workspacePath: workspacePath }),
            };
        } catch (error) {
            if (current !== session) return closed;
            return previewError(
                error instanceof Error && 'code' in error && error.code === 'ENOENT' ? 'missing' : 'unreadable',
            );
        } finally {
            void pendingFile?.close().catch((): void => {
                return;
            });
            if (!session.file || current !== session) closePreview(session);
        }
    });
}
