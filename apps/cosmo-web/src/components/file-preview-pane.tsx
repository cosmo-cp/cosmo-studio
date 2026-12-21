import { Button } from '@/components/ui/button';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { getPreviewRows } from '@/features/chat/file-preview-text';
import { getDiffPreviewRows, type PreviewDiff } from '@/features/chat/file-preview-diff';
import type { FilePreviewState } from '@/features/chat/use-file-preview';
import { cn } from '@/lib/utils';
import { Maximize, Minimize, Minus, Plus, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

const rowsPerPage = 500_000;
const zoomStep = 10;
const overscan = 8;

// Keep local bytes scoped to this mounted image, including SVG in image-only context.
function ImagePreview({ image, name, zoom }: { image: Blob; name: string; zoom: number }) {
    const [failed, setFailed] = useState(false);
    const ref = useRef<HTMLImageElement>(null);
    useEffect(() => {
        const url = URL.createObjectURL(image);
        if (ref.current) ref.current.src = url;
        return () => {
            URL.revokeObjectURL(url);
        };
    }, [image]);
    if (failed)
        return (
            <p role="alert" className="p-4 text-sm text-muted-foreground">
                This image could not be displayed.
            </p>
        );
    return (
        <div className="min-h-0 flex-1 overflow-auto p-4">
            {/* biome-ignore lint/performance/noImgElement: Local blob URLs are only available inside this renderer. */}
            <img
                ref={ref}
                alt={name}
                className="mx-auto max-w-none object-contain"
                style={{ width: zoom + '%', height: zoom + '%' }}
                onError={() => {
                    setFailed(true);
                }}
            />
        </div>
    );
}

// Keep scrolling and zoom responsive by rendering only the visible part of the current page.
function PreviewViewport({
    preview,
    zoom,
    diff,
    targetRow,
}: {
    preview: FilePreviewState;
    zoom: number;
    diff?: PreviewDiff;
    targetRow?: number;
}) {
    const viewport = useRef<HTMLDivElement>(null);
    const [height, setHeight] = useState(384);
    const [scrollTop, setScrollTop] = useState(0);
    const [page, setPage] = useState(0);
    const hasScrolledToLine = useRef(false);
    const rowHeight = Math.ceil((20 * zoom) / 100);
    const previousRowHeight = useRef(rowHeight);
    const { blocks, rowCount } = preview.text;
    const pageStart = page * rowsPerPage;
    const pageRows = Math.min(rowsPerPage, Math.max(0, rowCount - pageStart));
    const firstRow = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
    const lastRow = Math.min(pageRows, Math.ceil((scrollTop + height) / rowHeight) + overscan);
    const from = pageStart + firstRow;
    const to = pageStart + lastRow;
    const rows = diff
        ? getDiffPreviewRows(diff, blocks, from, to)
        : getPreviewRows(blocks, from, to).map((row) => {
              return { text: row.text, oldLine: row.line, newLine: undefined, kind: undefined };
          });
    const gutterWidth = `calc(${diff?.lineWidth ?? Math.max(3, String(preview.text.line).length)}ch + 1rem + 1px)`;
    const lineNumberClass = 'shrink-0 border-r px-2 text-right';
    const fontSize = `${(0.875 * zoom) / 100}rem`;

    useEffect(() => {
        const element = viewport.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => {
            setHeight(entry.contentRect.height);
        });
        observer.observe(element);
        return () => {
            return observer.disconnect();
        };
    }, []);

    useEffect(() => {
        const element = viewport.current;
        if (!element) return;
        if (targetRow !== undefined && !hasScrolledToLine.current) {
            const targetPage = Math.floor(targetRow / rowsPerPage);
            if (targetPage !== page) {
                setPage(targetPage);
                return;
            }
            hasScrolledToLine.current = true;
            element.scrollTop = (targetRow % rowsPerPage) * rowHeight;
        } else if (rowHeight !== previousRowHeight.current) {
            element.scrollTop *= rowHeight / previousRowHeight.current;
        }
        previousRowHeight.current = rowHeight;
        setScrollTop(element.scrollTop);
    }, [page, rowHeight, targetRow]);

    // Reset the viewport when crossing the browser's practical height limit for long files.
    function changePage(next: number) {
        if (viewport.current) viewport.current.scrollTop = 0;
        setScrollTop(0);
        setPage(next);
    }

    return (
        <>
            {diff && (
                <div
                    className="flex shrink-0 select-none border-b bg-muted font-mono text-muted-foreground"
                    style={{ fontSize: fontSize }}
                >
                    <span className={lineNumberClass} style={{ width: gutterWidth }}>
                        Old
                    </span>
                    <span className={lineNumberClass} style={{ width: gutterWidth }}>
                        New
                    </span>
                </div>
            )}
            <div
                ref={viewport}
                role="region"
                aria-label="Read-only file contents"
                tabIndex={0}
                className="min-h-0 flex-1 overflow-auto bg-muted/30 focus-visible:outline-ring"
                onScroll={(event) => {
                    setScrollTop(event.currentTarget.scrollTop);
                }}
            >
                <div className="relative" style={{ height: pageRows * rowHeight }}>
                    <div
                        className="absolute left-0 w-max min-w-full font-mono"
                        style={{
                            top: firstRow * rowHeight,
                            fontSize: fontSize,
                            lineHeight: `${rowHeight}px`,
                        }}
                    >
                        {rows.map((row, index) => {
                            const rowIndex = pageStart + firstRow + index;
                            return (
                                <div
                                    key={rowIndex}
                                    className={cn(
                                        'flex whitespace-pre',
                                        row.kind === 'addition' && 'bg-diff-addition/15',
                                        row.kind === 'deletion' && 'bg-destructive/15',
                                        (row.kind === 'file' || row.kind === 'hunk' || rowIndex === targetRow) &&
                                            'bg-accent',
                                        row.kind === 'metadata' && 'text-muted-foreground',
                                    )}
                                    data-change={row.kind}
                                    style={{ height: rowHeight }}
                                >
                                    <span className="sticky left-0 flex shrink-0 select-none bg-muted text-muted-foreground tabular-nums">
                                        <span
                                            className={lineNumberClass}
                                            style={{ width: gutterWidth }}
                                            title={diff ? 'Old line' : undefined}
                                        >
                                            {row.oldLine}
                                        </span>
                                        {diff && (
                                            <span
                                                className={lineNumberClass}
                                                style={{ width: gutterWidth }}
                                                title="New line"
                                            >
                                                {row.newLine}
                                            </span>
                                        )}
                                    </span>
                                    <span className="px-3">{row.text}</span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
            {rowCount > rowsPerPage && (
                <div className="flex flex-wrap items-center justify-center gap-1 border-t px-2 py-1">
                    <Button
                        size="sm"
                        variant="ghost"
                        disabled={page === 0}
                        onClick={() => {
                            return changePage(page - 1);
                        }}
                    >
                        Previous
                    </Button>
                    <span className="text-xs text-muted-foreground">
                        Page {page + 1} of {Math.ceil(rowCount / rowsPerPage)}
                    </span>
                    <Button
                        size="sm"
                        variant="ghost"
                        disabled={pageStart + pageRows >= rowCount}
                        onClick={() => {
                            return changePage(page + 1);
                        }}
                    >
                        Next
                    </Button>
                </div>
            )}
        </>
    );
}

const filesPerPickerPage = 200;

// Bound the number of options even for patches that touch thousands of files.
function DiffFilePicker({ files, onJump }: { files: PreviewDiff['files']; onJump: (row: number) => void }) {
    const [page, setPage] = useState(0);
    const pageCount = Math.ceil(files.length / filesPerPickerPage);
    const start = page * filesPerPickerPage;
    return (
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b px-2 py-1">
            <NativeSelect
                className="min-w-0 flex-1"
                size="sm"
                aria-label="Jump to changed file"
                value=""
                onChange={(event) => {
                    if (event.currentTarget.value) onJump(Number(event.currentTarget.value));
                }}
            >
                <NativeSelectOption value="" disabled>
                    Jump to changed file
                </NativeSelectOption>
                {files.slice(start, start + filesPerPickerPage).map((file) => {
                    return (
                        <NativeSelectOption key={file.row} value={file.row}>
                            {file.name}
                        </NativeSelectOption>
                    );
                })}
            </NativeSelect>
            {pageCount > 1 && (
                <>
                    <Button
                        size="sm"
                        variant="ghost"
                        disabled={!page}
                        onClick={() => {
                            return setPage(page - 1);
                        }}
                    >
                        Previous files
                    </Button>
                    <span className="text-xs text-muted-foreground">
                        {page + 1} / {pageCount}
                    </span>
                    <Button
                        size="sm"
                        variant="ghost"
                        disabled={page + 1 >= pageCount}
                        onClick={() => {
                            return setPage(page + 1);
                        }}
                    >
                        Next files
                    </Button>
                </>
            )}
        </div>
    );
}

// Label compact toolbar controls for pointer and keyboard users.
function PreviewAction({
    label,
    children,
    onClick,
    disabled,
}: {
    label: string;
    children: ReactNode;
    onClick: () => void;
    disabled?: boolean;
}) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label={label} onClick={onClick} disabled={disabled}>
                    {children}
                </Button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}

// Dock the preview beside chat and preserve its reader when expanding to the full app window.
export function FilePreviewPane({
    preview,
    onClose,
    workspaceTree,
    changedFiles,
}: {
    preview: FilePreviewState;
    onClose: () => void;
    workspaceTree?: ReactNode;
    changedFiles?: ReactNode;
}) {
    const [zoom, setZoom] = useState(100);
    const [fullScreen, setFullScreen] = useState(false);
    const [rawOverride, setRawOverride] = useState<{ id: string; value: boolean }>();
    const [jump, setJump] = useState<{ id: string; row: number; sequence: number }>();
    const currentJump = jump?.id === preview.id ? jump : undefined;
    const raw = (rawOverride?.id === preview.id ? rawOverride.value : preview.preferRaw) ?? false;
    const diff = raw ? undefined : preview.diff;
    const title = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        title.current?.focus();
    }, []);

    return (
        <aside
            aria-label="Local file preview"
            role={fullScreen ? 'dialog' : undefined}
            aria-modal={fullScreen || undefined}
            className={cn(
                'flex min-h-0 min-w-0 flex-col overflow-hidden bg-background',
                fullScreen ? 'fixed inset-0 z-50' : 'basis-1/2 border-l',
            )}
            onKeyDown={(event) => {
                if (fullScreen && event.key === 'Tab') {
                    const controls = event.currentTarget.querySelectorAll<HTMLElement>(
                        'button:not(:disabled), select:not(:disabled), [tabindex="0"]',
                    );
                    const first = controls[0];
                    const last = controls[controls.length - 1];
                    const edge = event.shiftKey ? first : last;
                    if (event.target === edge) {
                        event.preventDefault();
                        (event.shiftKey ? last : first)?.focus();
                    }
                }
                if (event.key !== 'Escape') return;
                event.stopPropagation();
                if (fullScreen) {
                    setFullScreen(false);
                    title.current?.focus();
                } else onClose();
            }}
        >
            <TooltipProvider>
                <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 border-b px-2 py-2">
                    <h2
                        ref={title}
                        tabIndex={-1}
                        className="min-w-0 flex-1 truncate text-sm font-medium"
                        title={preview.name}
                    >
                        {preview.name}
                    </h2>
                    <div className="flex items-center gap-0.5">
                        {preview.diff && (
                            <Button
                                size="sm"
                                variant="ghost"
                                aria-pressed={raw}
                                onClick={() => {
                                    return setRawOverride({ id: preview.id, value: !raw });
                                }}
                            >
                                Raw
                            </Button>
                        )}
                        <PreviewAction
                            label="Zoom out"
                            disabled={zoom <= 60}
                            onClick={() => {
                                return setZoom(zoom - zoomStep);
                            }}
                        >
                            <Minus />
                        </PreviewAction>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label="Reset zoom"
                            title="Reset zoom"
                            onClick={() => {
                                return setZoom(100);
                            }}
                        >
                            {zoom}%
                        </Button>
                        <PreviewAction
                            label="Zoom in"
                            disabled={zoom >= 200}
                            onClick={() => {
                                return setZoom(zoom + zoomStep);
                            }}
                        >
                            <Plus />
                        </PreviewAction>
                        <PreviewAction
                            label={fullScreen ? 'Exit full screen' : 'Full screen'}
                            onClick={() => {
                                return setFullScreen(!fullScreen);
                            }}
                        >
                            {fullScreen ? <Minimize /> : <Maximize />}
                        </PreviewAction>
                        <PreviewAction label="Close preview" onClick={onClose}>
                            <X />
                        </PreviewAction>
                    </div>
                </header>
            </TooltipProvider>
            <div
                className={cn(
                    'min-h-0 flex-1',
                    fullScreen
                        ? 'grid grid-cols-2 grid-rows-[minmax(0,1fr)_minmax(0,10rem)] sm:grid-cols-[minmax(9rem,18%)_minmax(0,1fr)_minmax(9rem,20%)] sm:grid-rows-1'
                        : 'flex flex-col',
                )}
            >
                {fullScreen && (
                    <div className="col-start-1 row-start-2 min-h-0 min-w-0 border-t sm:row-start-1 sm:border-t-0">
                        {workspaceTree}
                    </div>
                )}
                <div
                    className={cn(
                        'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
                        fullScreen && 'col-span-2 col-start-1 row-start-1 sm:col-span-1 sm:col-start-2',
                    )}
                >
                    {diff && (
                        <DiffFilePicker
                            key={preview.id}
                            files={diff.files}
                            onJump={(row) => {
                                setJump((previous) => {
                                    return { id: preview.id, row: row, sequence: (previous?.sequence ?? 0) + 1 };
                                });
                            }}
                        />
                    )}
                    {preview.loading && (
                        <div
                            role="status"
                            className={cn(
                                'flex shrink-0 items-center justify-center gap-2 p-3 text-sm text-muted-foreground',
                                !preview.text.rowCount && 'flex-1',
                            )}
                        >
                            <Spinner aria-hidden="true" />
                            {preview.size
                                ? `Loading file… ${Math.floor((preview.bytesRead / preview.size) * 100)}%`
                                : 'Loading file…'}
                        </div>
                    )}
                    {preview.error ? (
                        <p role="alert" className="p-4 text-sm text-muted-foreground">
                            {preview.error}
                        </p>
                    ) : preview.size === 0 && !preview.loading ? (
                        <p className="p-4 text-sm text-muted-foreground">This file is empty.</p>
                    ) : preview.image ? (
                        <ImagePreview key={preview.id} image={preview.image} name={preview.name} zoom={zoom} />
                    ) : preview.text.rowCount > 0 ? (
                        <PreviewViewport
                            key={`${preview.id}:${diff ? `diff-${currentJump?.sequence ?? 0}` : 'raw'}`}
                            preview={preview}
                            zoom={zoom}
                            diff={diff}
                            targetRow={diff ? currentJump?.row : preview.text.targetRow}
                        />
                    ) : null}
                </div>
                {fullScreen && (
                    <aside
                        aria-label="Git changes"
                        className="col-start-2 row-start-2 min-h-0 min-w-0 overflow-auto border-t border-l bg-muted/20 p-2 sm:col-start-3 sm:row-start-1 sm:border-t-0"
                    >
                        {changedFiles}
                    </aside>
                )}
            </div>
        </aside>
    );
}
