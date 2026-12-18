import { mkdir, mkdtemp, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
    FILE_PREVIEW_CHANNEL,
    FILE_PREVIEW_MAX_BYTES,
    type FilePreviewRequest,
    type FilePreviewResult,
} from 'contracts/desktop-api';
import type { BrowserWindow } from 'electron';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerFilePreviewHandler } from './file-preview';

const { showMessageBox } = vi.hoisted(() => {
    return { showMessageBox: vi.fn() };
});
vi.mock('electron', () => {
    return { dialog: { showMessageBox: showMessageBox } };
});

const chatId = '3642f7b1-334b-46a3-8edc-71873a37811f';
const id = '936dcc76-0697-4006-acbf-0feb92d31821';
const rendererUrl = 'app://bundle/chat/';
let root: string;

// Dispatch requests through the registered Electron handler with the real filesystem.
function createPreview(
    workspace?: string,
    workspaceForPreview = async (_chatId: string, _messageId?: string) => {
        return workspace;
    },
) {
    const frame = { url: rendererUrl };
    const handle = vi.fn();
    const on = vi.fn();
    const window = { webContents: { mainFrame: frame, ipc: { handle: handle }, once: on, on: on } };
    registerFilePreviewHandler(window as unknown as BrowserWindow, rendererUrl, workspaceForPreview);
    expect(handle).toHaveBeenCalledExactlyOnceWith(FILE_PREVIEW_CHANNEL, expect.any(Function));
    const invoke = handle.mock.calls[0][1];
    return {
        request: (request: FilePreviewRequest, trusted = true): Promise<FilePreviewResult> => {
            return invoke({ senderFrame: trusted ? frame : { url: rendererUrl } }, request);
        },
        destroy: () => {
            on.mock.calls.find(([event]) => {
                return event === 'destroyed';
            })?.[1]();
        },
    };
}

describe('file previews', () => {
    beforeEach(async () => {
        root = await realpath(await mkdtemp(path.join(tmpdir(), 'cosmo-preview-')));
    });

    afterEach(async () => {
        await rm(root, { force: true, recursive: true });
    });

    it('streams image bytes without decoding text and closes at EOF', async () => {
        const file = path.join(root, 'photo.PNG');
        const data = Buffer.alloc(256 * 1024 + 2, 255);
        await writeFile(file, data);
        const { request } = createPreview(root);
        await request({ action: 'open', id: id, url: pathToFileURL(file).href, chatId: chatId });
        const first = await request({ action: 'read', id: id });
        const last = await request({ action: 'read', id: id });
        expect(first).toMatchObject({ status: 'image', mime: 'image/png', done: false });
        expect(last).toMatchObject({ status: 'image', done: true });
        if (first.status === 'image' && last.status === 'image')
            expect(Buffer.concat([Buffer.from(first.data), Buffer.from(last.data)]).equals(data)).toBe(true);
        await expect(request({ action: 'read', id: id })).resolves.toEqual({ status: 'closed' });
    });

    it('reads a 50 MB workspace file a chunk at a time and closes the reader at EOF', async () => {
        const file = path.join(root, 'large report.txt');
        await writeFile(file, Buffer.alloc(FILE_PREVIEW_MAX_BYTES, 97));
        const { request } = createPreview(root);
        await expect(
            request({ action: 'open', id: id, url: pathToFileURL(file).href, chatId: chatId }),
        ).resolves.toEqual({
            status: 'opened',
            name: 'large report.txt',
            size: FILE_PREVIEW_MAX_BYTES,
            workspacePath: ['large report.txt'],
        });

        let total = 0;
        let done = false;
        while (!done) {
            const result = await request({ action: 'read', id: id });
            if (result.status !== 'chunk') throw new Error(`Unexpected status ${result.status}`);
            expect(result.text.length).toBeLessThanOrEqual(256 * 1024);
            total += result.text.length;
            expect(result.bytesRead).toBe(total);
            done = result.done;
        }
        expect(total).toBe(FILE_PREVIEW_MAX_BYTES);
        expect(showMessageBox).not.toHaveBeenCalled();
        await expect(request({ action: 'read', id: id })).resolves.toEqual({ status: 'closed' });
    });

    it('requires confirmation outside the chat workspace and handles cancellation and replacement', async () => {
        const file = path.join(root, 'report.txt');
        await writeFile(file, 'local text');
        const { request, destroy } = createPreview();
        const openRequest = { action: 'open', id: id, url: pathToFileURL(file).href, chatId: chatId } as const;
        showMessageBox.mockResolvedValueOnce({ response: 0 }).mockResolvedValue({ response: 1 });
        await expect(request(openRequest, false)).resolves.toEqual({ status: 'error', reason: 'invalid' });
        await expect(request(openRequest)).resolves.toEqual({ status: 'closed' });
        expect(showMessageBox).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ detail: file }));
        await expect(request(openRequest)).resolves.toMatchObject({ status: 'opened' });
        const secondId = '00c96d6c-65b0-43b0-ae59-a5cea55dabb7';
        await expect(request({ ...openRequest, id: secondId })).resolves.toMatchObject({ status: 'opened' });
        await expect(request({ action: 'close', id: id })).resolves.toEqual({ status: 'closed' });
        destroy();
        await expect(request({ action: 'read', id: secondId })).resolves.toEqual({ status: 'closed' });
    });

    it('uses the message workspace for an older link and the current workspace for a tree link', async () => {
        const original = path.join(root, 'original');
        const current = path.join(root, 'current');
        const file = path.join(original, 'report.txt');
        const messageId = '00c96d6c-65b0-43b0-ae59-a5cea55dabb7';
        await mkdir(original);
        await mkdir(current);
        await writeFile(file, 'original contents');
        await writeFile(path.join(current, 'report.txt'), 'current contents');
        const resolveWorkspace = vi.fn(async (requestedChatId: string, requestedMessageId?: string) => {
            if (requestedChatId !== chatId) return undefined;
            return requestedMessageId === messageId ? original : current;
        });
        const { request } = createPreview(current, resolveWorkspace);
        const link = { action: 'open', id: id, url: pathToFileURL(file).href, chatId: chatId } as const;
        await expect(request({ ...link, messageId: messageId })).resolves.toMatchObject({ status: 'opened' });
        await expect(request({ action: 'read', id: id })).resolves.toMatchObject({ text: 'original contents' });
        expect(resolveWorkspace).toHaveBeenCalledWith(chatId, messageId);
        expect(showMessageBox).not.toHaveBeenCalled();

        showMessageBox.mockResolvedValueOnce({ response: 0 });
        await expect(request(link)).resolves.toEqual({ status: 'closed' });
        expect(resolveWorkspace).toHaveBeenLastCalledWith(chatId, undefined);
        expect(showMessageBox).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ detail: file }));
    });

    it('rejects unavailable, oversized, network and binary files', async () => {
        const file = path.join(root, 'binary.txt');
        const { request } = createPreview(root);
        const openRequest = { action: 'open', id: id, url: pathToFileURL(file).href, chatId: chatId } as const;
        await expect(request({ ...openRequest, id: 'invalid' })).resolves.toEqual({
            status: 'error',
            reason: 'invalid',
        });
        await expect(request(openRequest)).resolves.toEqual({ status: 'error', reason: 'missing' });
        await expect(request({ ...openRequest, url: 'file://server/share/file.txt' })).resolves.toMatchObject({
            status: 'error',
        });
        await expect(request({ ...openRequest, url: pathToFileURL(root).href })).resolves.toEqual({
            status: 'error',
            reason: 'unsupported',
        });
        await writeFile(file, Buffer.from([0, 1]));
        await expect(request(openRequest)).resolves.toMatchObject({ status: 'opened' });
        await expect(request({ action: 'read', id: id })).resolves.toEqual({ status: 'error', reason: 'unsupported' });
        await truncate(file, FILE_PREVIEW_MAX_BYTES + 1);
        await expect(request(openRequest)).resolves.toEqual({ status: 'error', reason: 'tooLarge' });
    });

    it('confirms the destination of a link escaping the workspace', async () => {
        const workspace = path.join(root, 'workspace');
        const outsideDir = path.join(root, 'outside');
        const outside = path.join(outsideDir, 'report.txt');
        const link = path.join(workspace, 'linked');
        await mkdir(workspace);
        await mkdir(outsideDir);
        await writeFile(outside, 'outside');
        await symlink(outsideDir, link, process.platform === 'win32' ? 'junction' : 'dir');
        const { request } = createPreview(workspace);
        showMessageBox.mockResolvedValueOnce({ response: 0 });

        await expect(
            request({ action: 'open', id: id, url: pathToFileURL(path.join(link, 'report.txt')).href, chatId: chatId }),
        ).resolves.toEqual({ status: 'closed' });
        expect(showMessageBox).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ detail: outside }));
    });

    it('decodes UTF-8 characters spanning transport chunks', async () => {
        const file = path.join(root, 'unicode.txt');
        const prefix = 'a'.repeat(256 * 1024 - 1);
        await writeFile(file, `${prefix}🌟`);
        const { request } = createPreview(root);
        await request({ action: 'open', id: id, url: pathToFileURL(file).href, chatId: chatId });
        await expect(request({ action: 'read', id: id })).resolves.toMatchObject({
            status: 'chunk',
            text: prefix,
            done: false,
        });
        await expect(request({ action: 'read', id: id })).resolves.toMatchObject({
            status: 'chunk',
            text: '🌟',
            done: true,
        });
    });
});
