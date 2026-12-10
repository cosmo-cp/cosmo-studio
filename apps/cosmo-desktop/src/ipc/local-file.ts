import { realpath, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { OPEN_LOCAL_FILE_CHANNEL } from 'contracts/desktop-api';
import { type BrowserWindow, dialog, type IpcMainInvokeEvent, shell } from 'electron';
import { z } from 'zod';

const openFileArgs = z.tuple([z.string().regex(/^file:\/\//i)]);
export const networkPath = /^[\\/]{2}/;

// Match both the owning frame and the configured origin for privileged desktop file requests.
export function isFileRequestSender(window: BrowserWindow, renderer: URL, event: IpcMainInvokeEvent): boolean {
    const frame = event.senderFrame;
    const sender = frame === window.webContents.mainFrame && URL.parse(frame.url);
    return Boolean(sender && sender.protocol === renderer.protocol && sender.host === renderer.host);
}

// Convert local file URLs without permitting network paths or embedded NULs.
export function getLocalFilePath(url: string): string | undefined {
    const parsed = new URL(url);
    const filePath = fileURLToPath(parsed);
    if (parsed.hostname || networkPath.test(filePath) || filePath.includes('\0')) return;
    return filePath;
}

// Keep local file launches scoped to the app window and confirm the resolved OS path.
export function registerLocalFileHandler(window: BrowserWindow, rendererUrl: string): void {
    const renderer = new URL(rendererUrl);
    const { webContents } = window;
    webContents.ipc.handle(OPEN_LOCAL_FILE_CHANNEL, async (event, ...args: unknown[]) => {
        if (!isFileRequestSender(window, renderer, event)) return false;

        const parsed = openFileArgs.safeParse(args);
        if (!parsed.success) return false;

        try {
            const filePath = getLocalFilePath(parsed.data[0]);
            if (!filePath) return false;

            const resolvedPath = await realpath(filePath);
            if (networkPath.test(resolvedPath) || !(await stat(resolvedPath)).isFile()) return false;

            const { response } = await dialog.showMessageBox(window, {
                type: 'question',
                message: 'Open this local file?',
                detail: resolvedPath,
                buttons: ['Cancel', 'Open'],
                defaultId: 0,
                cancelId: 0,
            });
            return response !== 1 || (await shell.openPath(resolvedPath)) === '';
        } catch {
            return false;
        }
    });
}
