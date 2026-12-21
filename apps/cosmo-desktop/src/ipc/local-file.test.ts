import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { OPEN_LOCAL_FILE_CHANNEL } from 'contracts/desktop-api';
import type { BrowserWindow } from 'electron';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { registerLocalFileHandler } from './local-file';

const { realpath, stat, showMessageBox, openPath } = vi.hoisted(() => {
    return { realpath: vi.fn(), stat: vi.fn(), showMessageBox: vi.fn(), openPath: vi.fn() };
});

vi.mock('node:fs/promises', () => {
    return { realpath: realpath, stat: stat };
});

vi.mock('electron', () => {
    return { dialog: { showMessageBox: showMessageBox }, shell: { openPath: openPath } };
});

const filePath = path.resolve('my report.md');
const canonicalPath = path.resolve('report.md');
const fileUrl = `${pathToFileURL(filePath).href}#L10`;

// Capture the handler installed on the owning WebContents, with an app frame as the default sender.
function register(rendererUrl = 'app://bundle/splash/', frameUrl = 'app://bundle/chat/') {
    const handle = vi.fn();
    const mainFrame = { url: frameUrl };
    const window = { webContents: { ipc: { handle: handle }, mainFrame: mainFrame } };
    registerLocalFileHandler(window as unknown as BrowserWindow, rendererUrl);
    expect(handle).toHaveBeenCalledExactlyOnceWith(OPEN_LOCAL_FILE_CHANNEL, expect.any(Function));
    return { window: window, sender: { senderFrame: mainFrame }, request: handle.mock.calls[0][1] };
}

describe('local file handler', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        realpath.mockResolvedValue(canonicalPath);
        stat.mockResolvedValue({ isFile: vi.fn().mockReturnValue(true) });
        showMessageBox.mockResolvedValue({ response: 1 });
        openPath.mockResolvedValue('');
    });

    it('decodes the file URL and opens the resolved file after native confirmation', async () => {
        const { window, sender, request } = register();
        await expect(request(sender, fileUrl)).resolves.toBe(true);

        expect(realpath).toHaveBeenCalledExactlyOnceWith(filePath);
        expect(showMessageBox).toHaveBeenCalledExactlyOnceWith(window, {
            type: 'question',
            message: 'Open this local file?',
            detail: canonicalPath,
            buttons: ['Cancel', 'Open'],
            defaultId: 0,
            cancelId: 0,
        });
        expect(openPath).toHaveBeenCalledExactlyOnceWith(canonicalPath);
    });

    it('allows the configured development origin and treats cancellation as a completed request', async () => {
        const { sender, request } = register('http://localhost:3000/splash', 'http://localhost:3000/chat');
        showMessageBox.mockResolvedValue({ response: 0 });
        await expect(request(sender, fileUrl)).resolves.toBe(true);
        expect(openPath).not.toHaveBeenCalled();
    });

    it('rejects subframes and a main frame which navigates away from the renderer', async () => {
        const { sender, request } = register();
        await expect(request({ senderFrame: { ...sender.senderFrame } }, fileUrl)).resolves.toBe(false);
        sender.senderFrame.url = 'app://other/chat/';
        await expect(request(sender, fileUrl)).resolves.toBe(false);
        sender.senderFrame.url = 'https://bundle/chat/';
        await expect(request(sender, fileUrl)).resolves.toBe(false);
        expect(realpath).not.toHaveBeenCalled();
    });

    it('rejects malformed arguments, unsupported schemes, and network file URLs', async () => {
        const { sender, request } = register();
        const urls = [
            null,
            'https://example.com/report.md',
            'file://server/share/file.md',
            'file:////server/share/file.md',
            `${pathToFileURL(filePath).href}%00`,
            `${pathToFileURL(filePath).href}%ZZ`,
        ];
        for (const url of urls) {
            await expect(request(sender, url)).resolves.toBe(false);
        }
        await expect(request(sender, fileUrl, 'extra argument')).resolves.toBe(false);
        expect(realpath).not.toHaveBeenCalled();
        expect(openPath).not.toHaveBeenCalled();
    });

    it('rejects paths that do not resolve to a regular local file', async () => {
        const { sender, request } = register();
        realpath.mockRejectedValueOnce(new Error('missing file')).mockResolvedValueOnce('\\\\server\\share\\file.md');
        stat.mockResolvedValueOnce({ isFile: vi.fn().mockReturnValue(false) });

        await expect(request(sender, fileUrl)).resolves.toBe(false);
        await expect(request(sender, fileUrl)).resolves.toBe(false);
        await expect(request(sender, fileUrl)).resolves.toBe(false);
        expect(showMessageBox).not.toHaveBeenCalled();
        expect(openPath).not.toHaveBeenCalled();
    });

    it('reports failure when the OS cannot open the file', async () => {
        const { sender, request } = register();
        openPath.mockResolvedValue('no associated application');
        await expect(request(sender, fileUrl)).resolves.toBe(false);
    });
});
