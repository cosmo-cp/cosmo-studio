import path from 'path';
import { DatabaseManager } from 'core/database/DatabaseManager';
import { app, BrowserWindow, net, protocol, safeStorage } from 'electron';
import { IpcHandlerRegistry } from './ipc';
import 'reflect-metadata';
import { pathToFileURL } from 'node:url';
import { TaskExecutionService } from 'backend-common/services/TaskExecutionService';
import { TaskSchedulerService } from 'backend-common/services/TaskSchedulerService';
import { TYPES } from 'backend-common/types';
import { setCoreLogger } from 'core/platform/CoreLogger';
import type { ChatRepository } from 'core/repositories/ChatRepository';
import type { MessageRepository } from 'core/repositories/MessageRepository';
import { McpClientManager } from 'core/services/McpClientManager';
import type { WorkspaceService } from 'core/services/WorkspaceService';
import { CORETYPES } from 'core/types/types';
import { config } from 'dotenv';
import { updateElectronApp, UpdateSourceType } from 'update-electron-app';
import { registerExternalWindowHandler } from './external-window-handler';
import container from './inversify.config';
import { registerFilePreviewHandler } from './ipc/file-preview';
import { registerNotificationSettings } from './ipc/notification-settings';
import { registerLocalFileHandler } from './ipc/local-file';
import { registerWorkspaceTreeHandler } from './ipc/workspace-tree';
import { registerWorkspaceGitHandler } from './ipc/workspace-git';
import { logger } from './logger';

setCoreLogger(logger);

export class Main {
    private mainWindow: BrowserWindow | null = null;
    private readonly isDev = !app.isPackaged;
    private readonly MAIN_WINDOW_VITE_DEV_SERVER_URL = this.isDev ? 'http://localhost:3000/splash' : undefined;

    constructor() {
        config();
        protocol.registerSchemesAsPrivileged([
            {
                scheme: 'app',
                privileges: {
                    standard: true,
                    secure: true,
                    supportFetchAPI: true,
                },
            },
        ]);
        app.whenReady().then(async () => {
            if (!safeStorage.isEncryptionAvailable()) {
                logger.warn("safeStorage encryption unavailable. API keys won't be encrypted.");
            }
            this.protocolInitialization();
            await this.initializeDatabase();
            await this.initializeMcpClients();
            const taskExecutionService = container.get<TaskExecutionService>(TYPES.TaskExecutionService);
            await taskExecutionService.reconcileInterruptedTasks();
            const taskSchedulerService = container.get<TaskSchedulerService>(TYPES.TaskSchedulerService);
            taskSchedulerService.start();
            const ipcHandlerRegistry = container.get<IpcHandlerRegistry>(TYPES.IpcHandlerRegistry);
            ipcHandlerRegistry.registerIpcHandlers();
            await this.createWindow();
            this.registerAppEvents();
            // updateElectronApp should be called after 10 seconds in windows
            // read this doc: https://www.electronjs.org/docs/latest/api/auto-updater#windows
            setTimeout(() => {
                updateElectronApp({
                    updateSource: {
                        type: UpdateSourceType.ElectronPublicUpdateService,
                        repo: 'cosmo-cp/cosmo-studio',
                    },
                    updateInterval: '1 hour',
                });
            }, 60000);
        });
    }

    private async initializeDatabase(): Promise<void> {
        const dbFolderName = this.isDev ? process.env.DATABASE_NAME : 'database';
        if (!dbFolderName) {
            logger.error('FATAL ERROR: DATABASE_NAME environment variable is not set. Cannot initialize database.');
            app.quit();
            return;
        }

        try {
            const userDataPath = app.getPath('userData');
            const absoluteDbPath = path.join(userDataPath, dbFolderName);
            logger.info('Database Dir:' + absoluteDbPath);
            await DatabaseManager.initialize(absoluteDbPath);
        } catch (error) {
            logger.error('FATAL ERROR: Failed to initialize database connection.', error);
            app.quit(); // Stop execution if we cannot connect
        }
    }

    private async initializeMcpClients(): Promise<void> {
        try {
            const mcpClientManager = container.get<McpClientManager>(CORETYPES.McpClientManager);
            await mcpClientManager.initializeClients();
            const clientCount = mcpClientManager.getClientCount();
            logger.info(`Initialized ${clientCount} MCP client(s)`);
        } catch (error) {
            logger.error('Failed to initialize MCP clients:', error);
            // Don't quit the app, just log the error - MCP clients are optional
        }
    }

    private async createWindow(): Promise<void> {
        this.mainWindow = new BrowserWindow({
            height: 600,
            width: 800,
            icon: path.join(__dirname, '../../icons/favicon.ico'),
            webPreferences: {
                contextIsolation: true,
                nodeIntegration: false,
                preload: path.join(__dirname, '../preload/index.cjs'),
            },
        });
        registerExternalWindowHandler(this.mainWindow.webContents);
        const rendererUrl = this.MAIN_WINDOW_VITE_DEV_SERVER_URL ?? 'app://bundle/splash/';
        registerNotificationSettings(this.mainWindow, rendererUrl);
        registerLocalFileHandler(this.mainWindow, rendererUrl);
        const workspaceForChat = async (chatId: string) => {
            const workspaceId = await container.get<ChatRepository>(CORETYPES.ChatRepository).getWorkspaceId(chatId);
            if (!workspaceId) return undefined;
            const workspace = await container.get<WorkspaceService>(CORETYPES.WorkspaceService).get(workspaceId);
            return workspace?.canonicalPath;
        };
        // Resolve the same authorized workspace for the file and both preview sidebars.
        const workspaceForPreview = async (chatId: string, messageId?: string) => {
            if (!messageId) return workspaceForChat(chatId);
            const messages = container.get<MessageRepository>(CORETYPES.MessageRepository);
            const snapshot = await messages.getWorkspaceSnapshot(chatId, messageId);
            if (snapshot === null) return workspaceForChat(chatId);
            if (!snapshot?.path) return undefined;
            // A removed or relocated workspace no longer authorizes the old directory.
            const workspaces = container.get<WorkspaceService>(CORETYPES.WorkspaceService);
            return (await workspaces.getByCanonicalPath(snapshot.path))?.canonicalPath;
        };
        registerFilePreviewHandler(this.mainWindow, rendererUrl, workspaceForPreview);
        registerWorkspaceTreeHandler(this.mainWindow, rendererUrl, workspaceForPreview);
        registerWorkspaceGitHandler(this.mainWindow, rendererUrl, workspaceForPreview);
        this.mainWindow.webContents.reloadIgnoringCache();
        this.mainWindow.webContents.on('did-navigate', (event, url) => {
            console.log('Renderer navigated to:', url);
        });

        this.mainWindow.setMenuBarVisibility(false);

        await this.mainWindow.loadURL(rendererUrl);
        if (this.isDev) {
            this.mainWindow.webContents.openDevTools();
            this.mainWindow.maximize();
        }
    }

    private registerAppEvents(): void {
        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) {
                this.createWindow();
            }
        });

        app.on('window-all-closed', () => {
            if (process.platform !== 'darwin') {
                app.quit();
            }
        });

        app.on('will-quit', () => {
            container.get<TaskSchedulerService>(TYPES.TaskSchedulerService).stop();
        });
    }

    private protocolInitialization() {
        const rendererRoot = path.join(app.getAppPath(), '.vite', 'renderer', 'main_window');

        protocol.handle('app', (request) => {
            const url = new URL(request.url);

            if (url.hostname !== 'bundle') {
                return new Response('Not found', { status: 404 });
            }

            let pathname: string;

            try {
                pathname = decodeURIComponent(url.pathname);
            } catch {
                return new Response('Invalid path', { status: 400 });
            }

            if (pathname.includes('\\') || pathname.includes('\0')) {
                return new Response('Invalid path', { status: 400 });
            }

            let relativePath = pathname.replace(/^\/+/, '');

            if (!relativePath || relativePath.endsWith('/')) {
                relativePath += 'index.html';
            } else if (!path.posix.extname(relativePath)) {
                relativePath += '/index.html';
            }

            const filePath = path.resolve(rendererRoot, relativePath);
            const relative = path.relative(rendererRoot, filePath);

            if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
                return new Response('Forbidden', { status: 403 });
            }

            return net.fetch(pathToFileURL(filePath).toString());
        });
    }
}

new Main();
