import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type {
    WorkspaceMemoryExportDeliveryResult,
    WorkspaceMemoryExportSink,
    WorkspaceMemoryExportSinkInput,
} from 'backend-common/services/workspace-memory/WorkspaceMemoryExportSink';
import { WorkspaceMemoryError } from 'core/types/workspace-memory';
import { BrowserWindow, dialog, webContents } from 'electron';
import { injectable } from 'inversify';

/**
 * Desktop Markdown export sink using a window-bound save dialog, temporary file write,
 * and atomic rename so cancelled or interrupted exports never leave partial files or touch memory records.
 */
@injectable()
export class ElectronWorkspaceMemoryExportSink implements WorkspaceMemoryExportSink {
    public async deliver(input: WorkspaceMemoryExportSinkInput): Promise<WorkspaceMemoryExportDeliveryResult> {
        const ownerWindow = this.resolveOwnerWindow(input.callerId);
        const dialogOptions = {
            title: 'Export Workspace Memory',
            defaultPath: input.proposedFilename,
            filters: [{ name: 'Markdown', extensions: ['md'] }],
        };
        const result = ownerWindow
            ? await dialog.showSaveDialog(ownerWindow, dialogOptions)
            : await dialog.showSaveDialog(dialogOptions);

        if (result.canceled || !result.filePath) {
            return { mode: 'desktop', status: 'cancelled' };
        }

        const targetPath = path.resolve(result.filePath);
        const tempPath = path.join(
            path.dirname(targetPath),
            `.${path.basename(targetPath)}.${randomBytes(8).toString('hex')}.tmp`,
        );

        let handle: fs.FileHandle | undefined;
        try {
            handle = await fs.open(tempPath, 'w', 0o600);
            const bytesWritten = await input.writeChunks(async (chunk) => {
                await handle?.write(chunk, undefined, 'utf8');
            }, input.signal);
            await handle.sync();
            await handle.close();
            handle = undefined;

            if (input.signal.aborted) {
                throw new WorkspaceMemoryError('CANCELLED', 'Export was cancelled.');
            }

            await fs.rename(tempPath, targetPath);
            return { mode: 'desktop', status: 'saved', bytesWritten: bytesWritten };
        } catch (error) {
            if (handle) {
                await handle.close().catch((): void => {
                    return undefined;
                });
            }
            await fs.unlink(tempPath).catch((): void => {
                return undefined;
            });
            if (error instanceof WorkspaceMemoryError) {
                throw error;
            }
            throw new WorkspaceMemoryError(
                'EXPORT_INTERRUPTED',
                'Export could not be completed. Saved data is intact.',
                {
                    cause: error,
                },
            );
        }
    }

    private resolveOwnerWindow(callerId: string): BrowserWindow | undefined {
        const match = /^electron-wc-(\d+)$/.exec(callerId);
        if (!match) {
            return BrowserWindow.getFocusedWindow() ?? undefined;
        }
        const wcId = Number.parseInt(match[1], 10);
        const wc = webContents.fromId(wcId);
        if (!wc || wc.isDestroyed()) {
            return undefined;
        }
        return BrowserWindow.fromWebContents(wc) ?? undefined;
    }
}
