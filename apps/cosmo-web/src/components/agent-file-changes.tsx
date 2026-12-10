import { LocalFileReference } from '@/components/chat-markdown';
import { FileDiffPreviewContext } from '@/features/chat/use-file-preview';
import type { AgentFileChange } from 'core/types/AgentFileChange';
import { FileText } from 'lucide-react';
import { useContext } from 'react';

// Display filesystem changes once per turn, using the same preview action as chat file links.
export function AgentFileChanges({ messageId, files }: { messageId: string; files: AgentFileChange[] }) {
    const openDiff = useContext(FileDiffPreviewContext);
    return (
        <section aria-label="Files changed this turn" className="w-full max-w-3xl rounded-lg border p-3 text-sm">
            <h3 className="font-medium">
                {files.length} {files.length === 1 ? 'file changed' : 'files changed'}
            </h3>
            <ul className="mt-1.5 flex flex-col gap-1">
                {files.map((file) => {
                    return (
                        <li key={file.path} className="flex min-w-0 items-start gap-2">
                            <FileText aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                            <div className="min-w-0 wrap-anywhere text-muted-foreground">
                                {file.hasDiff && openDiff ? (
                                    <button
                                        type="button"
                                        className="wrap-anywhere rounded-sm text-left font-medium text-blue-700 underline focus-visible:ring-2 focus-visible:ring-ring dark:text-blue-300"
                                        title="View changes from this turn"
                                        onClick={(event) => {
                                            return openDiff(messageId, file.path, event.currentTarget, file.url);
                                        }}
                                    >
                                        {file.path}
                                    </button>
                                ) : file.url ? (
                                    <LocalFileReference url={file.url}>{file.path}</LocalFileReference>
                                ) : (
                                    file.path
                                )}
                            </div>
                            {Boolean(file.additions) && (
                                <span
                                    aria-label={`${file.additions} additions`}
                                    className="shrink-0 tabular-nums text-diff-addition"
                                >
                                    +{file.additions}
                                </span>
                            )}
                            {Boolean(file.deletions) && (
                                <span
                                    aria-label={`${file.deletions} deletions`}
                                    className="shrink-0 tabular-nums text-destructive"
                                >
                                    −{file.deletions}
                                </span>
                            )}
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
