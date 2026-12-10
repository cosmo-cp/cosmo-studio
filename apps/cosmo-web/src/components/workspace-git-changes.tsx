import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useWorkspaceGitChanges } from '@/features/chat/workspace-tree-api';
import { FileText, RefreshCw } from 'lucide-react';

// Show the worktree's current status independently of the selected chat message.
export function WorkspaceGitChanges({
    chatId,
    workspaceId,
    messageId,
    selectedPath,
    onSelect,
}: {
    chatId: string;
    workspaceId: string | null;
    messageId?: string;
    selectedPath?: string;
    onSelect: (path: string, workspacePath?: string[]) => void;
}) {
    const { data, error, isFetching, refetch } = useWorkspaceGitChanges(chatId, workspaceId, messageId);
    const files = data?.status === 'listed' ? data.files : undefined;

    return (
        <div className="space-y-1 px-2">
            <div className="flex items-center justify-between gap-1">
                <h2 className="text-sm font-medium">Git changes{files?.length ? ` (${files.length})` : ''}</h2>
                <Button
                    type="button"
                    title="Refresh Git changes"
                    aria-label="Refresh Git changes"
                    size="icon-xs"
                    variant="ghost"
                    onClick={() => {
                        return void refetch();
                    }}
                >
                    <RefreshCw aria-hidden="true" />
                </Button>
            </div>
            {!data && isFetching && <Spinner className="m-2 size-4" aria-label="Loading Git changes" />}
            {(data?.status === 'error' || error) && (
                <p role="alert" className="text-sm text-muted-foreground">
                    Could not read Git changes.
                </p>
            )}
            {data?.status === 'noWorkspace' && (
                <p className="text-sm text-muted-foreground">Link a workspace to view Git changes.</p>
            )}
            {data?.status === 'notGit' && (
                <p className="text-sm text-muted-foreground">This workspace is outside a Git repository.</p>
            )}
            {files &&
                (files.length ? (
                    <ul className="min-w-0 space-y-0.5">
                        {files.map((file) => {
                            return (
                                <li key={file.path} className="min-w-0">
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        aria-label={file.path}
                                        aria-current={file.path === selectedPath ? 'true' : undefined}
                                        title={file.path}
                                        className="w-full min-w-0 justify-start gap-1.5 px-1.5 font-normal aria-[current=true]:bg-accent"
                                        onClick={() => {
                                            return onSelect(file.path, file.workspacePath);
                                        }}
                                    >
                                        <FileText aria-hidden="true" />
                                        <span className="flex-1 truncate text-left">{file.path}</span>
                                        {Boolean(file.additions) && (
                                            <span className="shrink-0 text-xs tabular-nums text-diff-addition">
                                                +{file.additions}
                                            </span>
                                        )}
                                        {Boolean(file.deletions) && (
                                            <span className="shrink-0 text-xs tabular-nums text-destructive">
                                                −{file.deletions}
                                            </span>
                                        )}
                                        <span className="shrink-0 font-mono text-xs text-muted-foreground">
                                            {file.code.trim()}
                                        </span>
                                    </Button>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <p className="text-sm text-muted-foreground">Working tree clean.</p>
                ))}
        </div>
    );
}
