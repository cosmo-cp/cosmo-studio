import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { type BrowserWindow, shell } from 'electron';
import { expect, it, vi } from 'vitest';
import { openSettings, registerNotificationSettings } from './notification-settings';

vi.mock('electron', () => {
    return { app: { isPackaged: true }, shell: { openExternal: vi.fn() } };
});
vi.mock('node:child_process', () => {
    return { spawn: vi.fn() };
});

it('uses fixed platform links', async () => {
    await openSettings('darwin');
    expect(shell.openExternal).toHaveBeenCalledWith(
        'x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=com.cosmocp.cosmostudio',
    );
    await openSettings('win32');
    expect(shell.openExternal).toHaveBeenCalledWith('ms-settings:notifications');
});

it('rejects foreign frames and extra arguments', async () => {
    const handle = vi.fn();
    const senderFrame = { url: 'app://bundle/' };
    registerNotificationSettings(
        { webContents: { mainFrame: senderFrame, ipc: { handle: handle } } } as unknown as BrowserWindow,
        senderFrame.url,
    );
    expect(handle).toHaveBeenCalledWith('desktop:openNotificationSettings', expect.any(Function));
    const invoke = handle.mock.calls[0][1];
    expect(await invoke({ senderFrame: { ...senderFrame } })).toBe(false);
    expect(await invoke({ senderFrame: senderFrame }, 'url')).toBe(false);
    senderFrame.url = 'https://example.org/';
    expect(await invoke({ senderFrame: senderFrame })).toBe(false);
});

it.each([
    ['ubuntu:GNOME', 'gnome-control-center', 'notifications'],
    ['KDE', 'systemsettings', 'kcm_notifications'],
    ['X-Cinnamon', 'cinnamon-settings', 'notifications'],
])('opens %s without a shell', async (desktop, command, panel) => {
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    vi.mocked(spawn).mockReturnValueOnce(child as unknown as ReturnType<typeof spawn>);
    const result = openSettings('linux', desktop);
    child.emit('exit', 0);
    child.emit('close');
    expect(await result).toBe(true);
    expect(spawn).toHaveBeenCalledWith(command, [panel], { stdio: 'ignore' });
});
it('falls back for unknown desktops and missing panels', async () => {
    expect(await openSettings('linux', 'unknown')).toBe(false);
    const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
    vi.mocked(spawn).mockReturnValueOnce(child as unknown as ReturnType<typeof spawn>);
    const result = openSettings('linux', 'GNOME');
    child.emit('error', new Error('missing'));
    child.emit('close');
    expect(await result).toBe(false);
});
