export interface AgentFileChange {
    path: string;
    url?: string;
    additions?: number;
    deletions?: number;
    hasDiff?: boolean;
}

export interface StoredAgentFileChange extends AgentFileChange {
    patch?: string;
}

// Keep patch contents out of the message stream and chat history payloads.
export function summarizeAgentFileChanges(files: StoredAgentFileChange[]): AgentFileChange[] {
    return files.map(({ patch, ...file }) => {
        return patch ? { ...file, hasDiff: true } : file;
    });
}
