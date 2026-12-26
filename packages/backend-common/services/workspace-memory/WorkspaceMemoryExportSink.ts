export type WorkspaceMemoryExportDeliveryResult =
    | {
          mode: 'desktop';
          status: 'saved' | 'cancelled';
          bytesWritten?: number;
      }
    | {
          mode: 'http';
          status: 'ready';
          downloadToken: string;
          filename: string;
          expiresAt: string;
      };

export interface WorkspaceMemoryExportSinkInput {
    exportId: string;
    proposedFilename: string;
    callerId: string;
    signal: AbortSignal;
    writeChunks: (write: (chunk: string) => Promise<void>, signal: AbortSignal) => Promise<number>;
}

/**
 * Host-specific sink for bounded, cancellable Markdown memory exports.
 */
export interface WorkspaceMemoryExportSink {
    deliver(input: WorkspaceMemoryExportSinkInput): Promise<WorkspaceMemoryExportDeliveryResult>;
}
