import { DiffPreviewIndex, type PreviewDiff } from '@/features/chat/file-preview-diff';
import { appendPreviewText, emptyPreviewText, type PreviewText } from '@/features/chat/file-preview-text';
import { useAppDataSource } from '@/lib/store/hooks';
import type { FilePreviewResult } from 'contracts/desktop-api';
import { createContext, useCallback, useEffect, useRef, useState } from 'react';

export const FilePreviewContext = createContext<
    ((url: string, trigger: HTMLButtonElement, messageId?: string) => void) | null
>(null);
export const FilePreviewMessageContext = createContext<string | undefined>(undefined);
export const FileDiffPreviewContext = createContext<
    ((messageId: string, path: string, trigger: HTMLButtonElement, fileUrl?: string) => void) | null
>(null);

const errors: Record<Extract<FilePreviewResult, { status: 'error' }>['reason'], string> = {
    invalid: 'This link does not point to a supported local file.',
    missing: 'This file could not be found.',
    tooLarge: 'File previews support files up to 50 MB.',
    unsupported: 'This preview supports UTF-8 text and common image files.',
    unreadable: 'This file could not be read.',
};

type PreviewRequest = {
    id: string;
    chatId: string;
    workspaceMessageId?: string;
} & ({ url: string; diff?: never } | { diff: { messageId?: string; path: string }; url?: never });

export interface FilePreviewState {
    id: string;
    name: string;
    loading: boolean;
    size?: number;
    bytesRead: number;
    text: PreviewText;
    image?: Blob;
    diff?: PreviewDiff;
    preferRaw?: boolean;
    error?: string;
    workspacePath?: string[];
    fileUrl?: string;
    workspaceDiffPath?: string;
}

// Keep one transient preview per chat and cancel its reader when the pane closes or switches files.
export function useFilePreview(chatId: string | undefined) {
    const { filePreview, message, getWorkspaceGitDiff } = useAppDataSource();
    const [request, setRequest] = useState<PreviewRequest>();
    const [preview, setPreview] = useState<FilePreviewState>();
    const triggerRef = useRef<HTMLButtonElement>(null);
    const active = request?.chatId === chatId ? request : undefined;

    const close = useCallback(() => {
        setRequest(undefined);
        setPreview(undefined);
        triggerRef.current?.focus();
    }, []);

    const open = useCallback(
        (url: string, trigger?: HTMLButtonElement, messageId?: string) => {
            if (!chatId) return;
            const id = crypto.randomUUID();
            if (trigger) triggerRef.current = trigger;
            setRequest({ id: id, url: url, chatId: chatId, workspaceMessageId: messageId });
            setPreview({
                id: id,
                name: 'Local file',
                loading: true,
                bytesRead: 0,
                text: emptyPreviewText,
            });
        },
        [chatId],
    );

    const openDiff = useCallback(
        (
            messageId: string | undefined,
            path: string,
            trigger?: HTMLButtonElement,
            file?: { url?: string; workspacePath?: string[] },
            workspaceMessageId = messageId,
        ) => {
            if (!chatId) return;
            const id = crypto.randomUUID();
            if (trigger) triggerRef.current = trigger;
            setRequest({
                id: id,
                chatId: chatId,
                workspaceMessageId: workspaceMessageId,
                diff: { messageId: messageId, path: path },
            });
            setPreview({
                id: id,
                name: path,
                loading: true,
                bytesRead: 0,
                text: emptyPreviewText,
                workspaceDiffPath: messageId ? undefined : path,
                workspacePath: file?.workspacePath,
                fileUrl: file?.url,
            });
        },
        [chatId],
    );

    const openMessageDiff = useCallback(
        (messageId: string, path: string, trigger?: HTMLButtonElement, fileUrl?: string) => {
            openDiff(messageId, path, trigger, { url: fileUrl });
        },
        [openDiff],
    );

    const workspaceMessageId = active?.workspaceMessageId;
    const openWorkspaceDiff = useCallback(
        (path: string, workspacePath?: string[]) => {
            openDiff(undefined, path, undefined, { workspacePath: workspacePath }, workspaceMessageId);
        },
        [openDiff, workspaceMessageId],
    );

    useEffect(() => {
        if (request && !active) {
            setRequest(undefined);
            setPreview(undefined);
        }
    }, [active, request]);

    useEffect(() => {
        if (!active) return;
        const { id, url, diff, chatId: requestChatId, workspaceMessageId } = active;
        const match = url ? /#L(\d+)(?:-L\d+)?$/i.exec(url) : null;
        const targetLine = match ? Number(match[1]) : undefined;
        let canceled = false;
        const updatePreview = (changes: Partial<FilePreviewState>) => {
            setPreview((previous) => {
                return previous?.id === id ? { ...previous, ...changes } : previous;
            });
        };

        const read = async () => {
            if (diff) {
                const patch = diff.messageId
                    ? await message.getFileDiff(requestChatId, diff.messageId, diff.path)
                    : await getWorkspaceGitDiff?.(
                          requestChatId,
                          diff.path,
                          ...(workspaceMessageId ? [workspaceMessageId] : []),
                      );
                if (canceled) return;
                if (!patch) {
                    updatePreview({
                        loading: false,
                        error: diff.messageId
                            ? 'The saved diff for this file is unavailable.'
                            : 'No current Git diff is available for this file.',
                    });
                    return;
                }
                const diffIndex = new DiffPreviewIndex();
                const text = appendPreviewText(
                    emptyPreviewText,
                    patch,
                    true,
                    undefined,
                    diffIndex.addRow.bind(diffIndex),
                );
                updatePreview({ text: text, diff: diffIndex.snapshot(true), loading: false });
                return;
            }
            if (!filePreview || !url) return;
            const opened = await filePreview({
                action: 'open',
                id: id,
                url: url,
                chatId: requestChatId,
                ...(workspaceMessageId && { messageId: workspaceMessageId }),
            });
            if (canceled) return;
            if (opened.status === 'closed') {
                close();
                return;
            }
            if (opened.status !== 'opened') {
                updatePreview({
                    loading: false,
                    error: errors[opened.status === 'error' ? opened.reason : 'unreadable'],
                });
                return;
            }
            updatePreview({
                name: opened.name,
                size: opened.size,
                preferRaw: targetLine !== undefined,
                workspacePath: opened.workspacePath,
            });

            const parts: ArrayBuffer[] = [];
            let text = emptyPreviewText;
            const diffIndex = new DiffPreviewIndex();
            const indexRow = diffIndex.addRow.bind(diffIndex);
            while (!canceled) {
                const result = await filePreview({ action: 'read', id: id });
                if (canceled) return;
                if (result.status === 'image') {
                    parts.push(result.data);
                    updatePreview({
                        bytesRead: result.bytesRead,
                        loading: !result.done,
                        image: result.done ? new Blob(parts, { type: result.mime }) : undefined,
                    });
                    if (result.done) return;
                    continue;
                }
                if (result.status !== 'chunk') {
                    updatePreview({
                        loading: false,
                        text: emptyPreviewText,
                        diff: undefined,
                        error: errors[result.status === 'error' ? result.reason : 'unreadable'],
                    });
                    return;
                }
                text = appendPreviewText(text, result.text, result.done, targetLine, indexRow);
                updatePreview({
                    text: text,
                    diff: diffIndex.snapshot(result.done),
                    loading: !result.done,
                    bytesRead: result.bytesRead,
                });
                if (result.done) return;
            }
        };
        void read().catch(() => {
            if (!canceled)
                updatePreview({ loading: false, text: emptyPreviewText, diff: undefined, error: errors.unreadable });
        });
        return () => {
            canceled = true;
            if (url && filePreview) {
                void filePreview({ action: 'close', id: id }).catch((): void => {
                    return;
                });
            }
        };
    }, [active, close, filePreview, getWorkspaceGitDiff, message]);

    return {
        preview: active && preview?.id === active.id ? preview : undefined,
        workspaceMessageId: workspaceMessageId,
        open: filePreview ? open : null,
        openDiff: filePreview ? openMessageDiff : null,
        openWorkspaceDiff: getWorkspaceGitDiff ? openWorkspaceDiff : null,
        close: close,
    };
}
