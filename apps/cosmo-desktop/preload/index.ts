import type { CosmoApi } from 'contracts/api';
import {
    type DesktopApi,
    FILE_PREVIEW_CHANNEL,
    OPEN_LOCAL_FILE_CHANNEL,
    POWER_MODE_LAYOUT_CHANNEL,
    WORKSPACE_TREE_CHANNEL,
    WORKSPACE_GIT_CHANNEL,
} from 'contracts/desktop-api';
import { contextBridge, ipcRenderer } from 'electron';
import log from 'electron-log/renderer';
import { rpcApi } from './rpc-api';

const logger = log.scope('preload');

const api: CosmoApi & DesktopApi = {
    ...rpcApi,
    // Keep desktop layout reads and writes on the owning window.
    powerModeLayout: (request) => {
        return ipcRenderer.invoke(POWER_MODE_LAYOUT_CHANNEL, request);
    },
    // Send only a file URL for approval by the main process.
    openLocalFile: (url) => {
        return ipcRenderer.invoke(OPEN_LOCAL_FILE_CHANNEL, url);
    },
    // Pull one bounded file segment at a time through the window-scoped IPC handler.
    filePreview: (request) => {
        return ipcRenderer.invoke(FILE_PREVIEW_CHANNEL, request);
    },
    // Resolve folder names against the chat's linked workspace in the main process.
    listWorkspaceFiles: (chatId, directory, messageId) => {
        return ipcRenderer.invoke(WORKSPACE_TREE_CHANNEL, chatId, directory, ...(messageId ? [messageId] : []));
    },
    // Fetch live Git metadata and load a patch only when selected.
    listWorkspaceGitChanges: (chatId, messageId) => {
        return ipcRenderer.invoke(WORKSPACE_GIT_CHANNEL, 'list', chatId, ...(messageId ? [messageId] : []));
    },
    getWorkspaceGitDiff: (chatId, path, messageId) => {
        return ipcRenderer.invoke(WORKSPACE_GIT_CHANNEL, 'diff', chatId, path, ...(messageId ? [messageId] : []));
    },
};

contextBridge.exposeInMainWorld('api', api);

logger.info('Preload script loaded and API exposed!');
