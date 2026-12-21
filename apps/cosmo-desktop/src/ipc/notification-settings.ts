import { spawn } from 'node:child_process';
import { NOTIFICATION_SETTINGS_CHANNEL } from 'contracts/desktop-api';
import { app, type BrowserWindow, shell } from 'electron';
import { z } from 'zod';
import { isFileRequestSender } from './local-file';

// Linux control panels can remain open until the user closes Settings.
function launchPanel(command: string, panel: string): Promise<boolean> {
    return new Promise((resolve) => {
        const child = spawn(command, [panel], { stdio: 'ignore' });
        child.once('error', () => {
            resolve(false);
        });
        child.once('exit', (code) => {
            resolve(code === 0);
        });
        const timer = setTimeout(() => {
            resolve(true);
        }, 1500);
        child.once('close', () => {
            clearTimeout(timer);
        });
        child.unref();
    });
}

// Select a fixed destination without accepting a URL or command from the renderer.
export async function openSettings(platform: NodeJS.Platform, desktop = ''): Promise<boolean> {
    if (platform === 'linux') {
        const environments = desktop.toLowerCase().split(':');
        if (environments.includes('kde'))
            return (
                (await launchPanel('systemsettings', 'kcm_notifications')) ||
                launchPanel('systemsettings5', 'kcm_notifications')
            );
        if (environments.includes('gnome')) return launchPanel('gnome-control-center', 'notifications');
        if (environments.includes('cinnamon') || environments.includes('x-cinnamon'))
            return launchPanel('cinnamon-settings', 'notifications');
        return false;
    }
    if (platform === 'darwin') {
        const bundle = app.isPackaged ? 'com.cosmocp.cosmostudio' : 'com.github.Electron';
        await shell.openExternal('x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=' + bundle);
    } else if (platform === 'win32') {
        await shell.openExternal('ms-settings:notifications');
    } else return false;
    return true;
}

// Only the owning app frame can request the notification panel.
export function registerNotificationSettings(window: BrowserWindow, rendererUrl: string): void {
    const renderer = new URL(rendererUrl);
    const empty = z.tuple([]);
    window.webContents.ipc.handle(NOTIFICATION_SETTINGS_CHANNEL, async (event, ...args: unknown[]) => {
        if (!isFileRequestSender(window, renderer, event) || !empty.safeParse(args).success) return false;
        try {
            return await openSettings(process.platform, process.env.XDG_CURRENT_DESKTOP);
        } catch {
            return false;
        }
    });
}
