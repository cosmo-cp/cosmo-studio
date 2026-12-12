import type { FileUIPart } from 'ai';
import { useOptionalChatSessions } from './chat-session-provider';
import { nanoid } from 'nanoid';
import { useCallback, useEffect, useRef, useState } from 'react';

export type ChatAttachment = FileUIPart & { id: string };

// Keep attachment URLs alive while composing, and release them on removal or unmount.
export function useChatAttachments(chatId?: string, localDrop = false) {
    const sessions = useOptionalChatSessions();
    const [files, setFiles] = useState<ChatAttachment[]>(() => {
        return chatId ? (sessions?.getDraftAttachments(chatId) ?? []) : [];
    });
    const filesRef = useRef(files);
    const update = useCallback(
        (next: ChatAttachment[]) => {
            filesRef.current = next;
            setFiles(next);
            if (chatId) sessions?.setDraftAttachments(chatId, next);
        },
        [chatId, sessions],
    );
    const add = useCallback(
        (incoming: File[] | FileList) => {
            const added: ChatAttachment[] = Array.from(incoming, (file) => {
                return {
                    id: nanoid(),
                    type: 'file',
                    filename: file.name,
                    mediaType: file.type,
                    url: URL.createObjectURL(file),
                };
            });
            update([...filesRef.current, ...added]);
        },
        [update],
    );
    const remove = useCallback(
        (id: string) => {
            const file = filesRef.current.find((item) => {
                return item.id === id;
            });
            if (file) URL.revokeObjectURL(file.url);
            update(
                filesRef.current.filter((item) => {
                    return item.id !== id;
                }),
            );
        },
        [update],
    );
    const clear = useCallback(() => {
        filesRef.current.forEach((file) => {
            return URL.revokeObjectURL(file.url);
        });
        update([]);
    }, [update]);
    useEffect(() => {
        if (sessions && chatId) return;
        return () => {
            filesRef.current.forEach((file) => {
                return URL.revokeObjectURL(file.url);
            });
        };
    }, [chatId, sessions]);
    useEffect(() => {
        if (localDrop) return;
        const dragOver = (event: DragEvent) => {
            if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
        };
        const drop = (event: DragEvent) => {
            if (!event.dataTransfer?.files.length) return;
            event.preventDefault();
            add(event.dataTransfer.files);
        };
        document.addEventListener('dragover', dragOver);
        document.addEventListener('drop', drop);
        return () => {
            document.removeEventListener('dragover', dragOver);
            document.removeEventListener('drop', drop);
        };
    }, [add, localDrop]);
    return { files: files, add: add, remove: remove, clear: clear };
}

// Persist file contents before their temporary object URLs are revoked.
export async function serializeChatAttachments(files: ChatAttachment[]): Promise<FileUIPart[]> {
    return Promise.all(
        files.map(async ({ id, ...file }) => {
            void id;
            const blob = await fetch(file.url).then((response) => {
                return response.blob();
            });
            const url = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => {
                    return resolve(String(reader.result));
                };
                reader.onerror = () => {
                    return reject(reader.error);
                };
                reader.readAsDataURL(blob);
            });
            return { ...file, url: url };
        }),
    );
}
