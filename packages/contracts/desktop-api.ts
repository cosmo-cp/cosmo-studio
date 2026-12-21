export const NOTIFICATION_SETTINGS_CHANNEL = 'desktop:openNotificationSettings';
export const OPEN_LOCAL_FILE_CHANNEL = 'desktop:openLocalFile';
export const FILE_PREVIEW_CHANNEL = 'desktop:filePreview';
export const WORKSPACE_TREE_CHANNEL = 'desktop:workspaceTree';
export const WORKSPACE_GIT_CHANNEL = 'desktop:workspaceGit';
export const FILE_PREVIEW_MAX_BYTES = 50 * 1024 * 1024;

export type FilePreviewRequest =
    | { action: 'open'; id: string; url: string; chatId: string; messageId?: string }
    | { action: 'read' | 'close'; id: string };

export type FilePreviewResult =
    | { status: 'opened'; name: string; size: number; workspacePath?: string[] }
    | { status: 'image'; mime: string; data: ArrayBuffer; bytesRead: number; done: boolean }
    | { status: 'chunk'; text: string; bytesRead: number; done: boolean }
    | { status: 'closed' }
    | { status: 'error'; reason: 'invalid' | 'missing' | 'tooLarge' | 'unsupported' | 'unreadable' };

export type WorkspaceTreeEntry = { name: string } & ({ kind: 'directory' } | { kind: 'file'; url: string });

export type WorkspaceTreeResult =
    | { status: 'listed'; name: string; rootUrl?: string; entries: WorkspaceTreeEntry[] }
    | { status: 'unavailable' | 'error' };

export interface WorkspaceGitFile {
    path: string;
    code: string;
    workspacePath?: string[];
    additions?: number;
    deletions?: number;
}

export type WorkspaceGitResult =
    | { status: 'listed'; files: WorkspaceGitFile[] }
    | { status: 'noWorkspace' | 'notGit' | 'error' };

export interface DesktopApi {
    // Request the native panel without exposing arbitrary URLs.
    openNotificationSettings(): Promise<boolean>;
    // Return false when the path is invalid or the OS cannot open it. Canceling the dialog is a successful request.
    openLocalFile(url: string): Promise<boolean>;
    filePreview(request: FilePreviewRequest): Promise<FilePreviewResult>;
    listWorkspaceFiles(chatId: string, directory: string[], messageId?: string): Promise<WorkspaceTreeResult>;
    listWorkspaceGitChanges(chatId: string, messageId?: string): Promise<WorkspaceGitResult>;
    getWorkspaceGitDiff(chatId: string, path: string, messageId?: string): Promise<string | null>;
}
