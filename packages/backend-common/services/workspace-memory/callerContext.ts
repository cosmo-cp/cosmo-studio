import { AsyncLocalStorage } from 'node:async_hooks';

export interface WorkspaceMemoryCallerContext {
    callerId: string;
    transport: 'electron' | 'http' | 'direct';
}

const callerStorage = new AsyncLocalStorage<WorkspaceMemoryCallerContext>();

/**
 * Runs a backend handler inside a trusted caller identity scope so review handles stay bound
 * to the originating Electron window or ephemeral HTTP session without polluting public RPC signatures.
 */
export function runWithWorkspaceMemoryCaller<T>(context: WorkspaceMemoryCallerContext, fn: () => T): T {
    return callerStorage.run(context, fn);
}

/**
 * Resolves the active caller identity, extracting Electron sender ID when provided on IPC events.
 */
export function resolveWorkspaceMemoryCallerId(ipcEvent?: { sender?: { id?: number } }): string {
    if (ipcEvent?.sender && typeof ipcEvent.sender.id === 'number') {
        return `electron-wc-${ipcEvent.sender.id}`;
    }
    const stored = callerStorage.getStore();
    if (stored) {
        return stored.callerId;
    }
    return 'local-default';
}
