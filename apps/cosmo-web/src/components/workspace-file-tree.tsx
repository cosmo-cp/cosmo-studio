import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Spinner } from '@/components/ui/spinner';
import { useWorkspaceDirectory } from '@/features/chat/workspace-tree-api';
import { ChevronRight, File, Folder, RefreshCw } from 'lucide-react';
import { useState } from 'react';

const entryPageSize = 200;

interface DirectoryProps {
    chatId: string;
    workspaceId: string | null;
    messageId?: string;
    selectedPath?: string[];
    selectedUrl?: string;
    onSelect: (url: string) => void;
}

// Resolve saved diff links against the root URL returned by the desktop tree.
function pathFromFileUrl(rootUrl: string | undefined, fileUrl: string | undefined): string[] | undefined {
    if (!rootUrl || !fileUrl) return;
    const file = fileUrl.split('#')[0];
    if (!file.startsWith(rootUrl)) return;
    try {
        return file.slice(rootUrl.length).split('/').map(decodeURIComponent);
    } catch {
        return undefined;
    }
}

// Build the shadcn file tree one expanded directory at a time.
function DirectoryContents({ directory, ...props }: DirectoryProps & { directory: string[] }) {
    const { data, error, isFetching, refetch } = useWorkspaceDirectory(
        props.chatId,
        props.workspaceId,
        directory,
        props.messageId,
    );
    const [visibleCount, setVisibleCount] = useState(entryPageSize);

    if (isFetching && !data) return <Spinner className="m-2 size-4" aria-label="Loading workspace files" />;
    if (data?.status === 'unavailable') {
        return <p className="p-2 text-sm text-muted-foreground">Link a workspace to browse its files.</p>;
    }
    if (error || data?.status === 'error') {
        return (
            <div className="p-2 text-sm text-muted-foreground">
                <p>Could not read this folder.</p>
                <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                        return void refetch();
                    }}
                >
                    Try again
                </Button>
            </div>
        );
    }
    if (data?.status !== 'listed') return null;

    const selectedPath = props.selectedPath ?? pathFromFileUrl(data.rootUrl, props.selectedUrl);
    const selectedName = directory.every((name, index) => {
        return name === selectedPath?.[index];
    })
        ? selectedPath?.[directory.length]
        : undefined;
    const visibleEntries = data.entries.slice(0, visibleCount);
    const selectedEntry = data.entries.find((entry) => {
        return entry.name === selectedName;
    });
    if (selectedEntry && !visibleEntries.includes(selectedEntry)) visibleEntries.push(selectedEntry);

    return (
        <>
            {!directory.length && (
                <div className="flex min-w-0 items-center justify-between gap-1 px-2 pb-1">
                    <p className="truncate text-xs font-medium text-muted-foreground" title={data.name}>
                        {data.name}
                    </p>
                    <Button
                        aria-label="Refresh workspace files"
                        title="Refresh workspace files"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => {
                            return void refetch();
                        }}
                    >
                        <RefreshCw aria-hidden="true" />
                    </Button>
                </div>
            )}
            {!data.entries.length && <p className="p-2 text-xs text-muted-foreground">Empty folder</p>}
            <ul className="min-w-0 space-y-0.5">
                {visibleEntries.map((item) => {
                    return (
                        <li key={item.name} className="min-w-0">
                            {item.kind === 'directory' ? (
                                <WorkspaceFolder
                                    name={item.name}
                                    directory={[...directory, item.name]}
                                    {...props}
                                    selectedPath={selectedPath}
                                />
                            ) : (
                                <Button
                                    type="button"
                                    aria-current={
                                        item.name === selectedName && selectedPath?.length === directory.length + 1
                                            ? 'true'
                                            : undefined
                                    }
                                    variant="ghost"
                                    size="sm"
                                    className="w-full min-w-0 justify-start gap-2 pl-6 font-normal aria-[current=true]:bg-accent"
                                    title={item.name}
                                    onClick={() => {
                                        return props.onSelect(item.url);
                                    }}
                                >
                                    <File aria-hidden="true" />
                                    <span className="truncate">{item.name}</span>
                                </Button>
                            )}
                        </li>
                    );
                })}
            </ul>
            {visibleCount < data.entries.length && (
                <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                        return setVisibleCount(visibleCount + entryPageSize);
                    }}
                >
                    Show more
                </Button>
            )}
        </>
    );
}

// Keep each folder independently expandable and defer loading until it is opened.
function WorkspaceFolder({ name, ...props }: DirectoryProps & { name: string; directory: string[] }) {
    const { directory, selectedPath } = props;
    const onSelectedPath = Boolean(
        selectedPath &&
            selectedPath.length > directory.length &&
            directory.every((part, index) => {
                return part === selectedPath[index];
            }),
    );
    const selection = selectedPath ? JSON.stringify(selectedPath) : undefined;
    const [folder, setFolder] = useState({ selection: selection, open: onSelectedPath });
    if (folder.selection !== selection) {
        setFolder({ selection: selection, open: folder.open || onSelectedPath });
    }
    return (
        <Collapsible
            className="group/folder"
            open={folder.open}
            onOpenChange={(open) => {
                return setFolder({ selection: selection, open: open });
            }}
        >
            <CollapsibleTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    title={name}
                    className="w-full min-w-0 justify-start gap-1.5 px-1.5 font-normal"
                >
                    <ChevronRight
                        aria-hidden="true"
                        className="transition-transform group-data-[state=open]/folder:rotate-90"
                    />
                    <Folder aria-hidden="true" />
                    <span className="truncate">{name}</span>
                </Button>
            </CollapsibleTrigger>
            <CollapsibleContent className="ml-2 border-l pl-1">
                <DirectoryContents {...props} />
            </CollapsibleContent>
        </Collapsible>
    );
}

// Keep file navigation in the left sidebar as the full-screen preview changes.
export function WorkspaceFileTree(props: DirectoryProps) {
    return (
        <nav aria-label="Workspace files" className="h-full min-h-0 min-w-0 overflow-auto border-r bg-muted/20 p-2">
            <h2 className="mb-1 px-2 text-sm font-medium">Workspace</h2>
            <DirectoryContents directory={[]} {...props} />
        </nav>
    );
}
