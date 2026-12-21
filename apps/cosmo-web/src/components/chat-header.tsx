'use client';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useUpdateChatMutation } from '@/features/chat/chat-api';
import { cn } from '@/lib/utils';
import type { Chat } from 'core/dto';
import { Check, ChevronDown, ChevronUp, MoreVertical, Pin, PinOff, Search, SquarePen, Trash, X } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

export function ChatHeader({
    titleAction,
    panelActions,
    enableFindShortcut = true,
    chat,
    onDeleteChat,
    onPinChat,
    onSearch,
    currentMatch,
    totalMatches,
    onNextMatch,
    onPrevMatch,
    onClearSearch,
}: {
    titleAction?: ReactNode;
    panelActions?: ReactNode;
    enableFindShortcut?: boolean;
    chat: Chat;
    onDeleteChat: (chat: Chat) => void;
    onPinChat: (chat: Chat) => void;
    onSearch: (query: string) => void;
    currentMatch: number;
    totalMatches: number;
    onNextMatch: () => void;
    onPrevMatch: () => void;
    onClearSearch: () => void;
}) {
    const [isDeleteOpen, setIsDeleteOpen] = useState(false);
    const [isSearchOpen, setIsSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [isEditingTitle, setIsEditingTitle] = useState(false);
    const [titleInput, setTitleInput] = useState(chat.title);
    const [updateChat] = useUpdateChatMutation();
    const inputRef = useRef<HTMLInputElement>(null);
    const titleInputRef = useRef<HTMLInputElement>(null);

    const handleStartEditing = () => {
        setTitleInput(chat.title);
        setIsEditingTitle(true);
    };

    useEffect(() => {
        if (isEditingTitle) {
            titleInputRef.current?.focus();
            titleInputRef.current?.select();
        }
    }, [isEditingTitle]);

    // Ctrl+F / Cmd+F to open search
    useEffect(() => {
        if (!enableFindShortcut) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
                e.preventDefault();
                setIsSearchOpen(true);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            return window.removeEventListener('keydown', handleKeyDown);
        };
    }, [enableFindShortcut]);

    useEffect(() => {
        if (!isSearchOpen) {
            return;
        }

        const timeoutId = window.setTimeout(() => {
            inputRef.current?.focus();
        }, 0);

        return () => {
            window.clearTimeout(timeoutId);
        };
    }, [isSearchOpen]);

    const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const query = e.target.value;
        setSearchQuery(query);
    };

    useEffect(() => {
        const timeoutId = setTimeout(() => {
            if (isSearchOpen) {
                onSearch(searchQuery);
            }
        }, 300);
        return () => {
            return clearTimeout(timeoutId);
        };
    }, [searchQuery, isSearchOpen, onSearch]);

    const handleCloseSearch = () => {
        setSearchQuery('');
        onClearSearch();
        setIsSearchOpen(false);
    };

    const handleDeleteClick = () => {
        setIsDeleteOpen(true);
    };

    const handleConfirmDelete = () => {
        onDeleteChat(chat);
        setIsDeleteOpen(false);
    };

    const handlePinChat = () => {
        onPinChat(chat);
    };

    const handleSaveTitle = async () => {
        const trimmed = titleInput.trim();
        if (trimmed && trimmed !== chat.title) {
            await updateChat({ chatId: chat.id, updates: { title: trimmed } });
        }
        setIsEditingTitle(false);
    };

    const handleCancelTitle = () => {
        setTitleInput(chat.title);
        setIsEditingTitle(false);
    };

    return (
        <div
            className={cn(
                'flex h-full w-full items-center justify-between',
                panelActions ? 'flex-wrap gap-x-2 gap-y-1' : 'gap-4',
            )}
        >
            {/* Left side: Chat title & edit */}
            <div className={cn('flex min-w-0 items-center gap-2', panelActions ? 'flex-1' : 'max-w-[60%]')}>
                {isEditingTitle ? (
                    <div className="flex min-w-0 items-center gap-1.5">
                        <Input
                            ref={titleInputRef}
                            aria-label="Conversation title"
                            value={titleInput}
                            onChange={(e) => {
                                return setTitleInput(e.target.value);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveTitle();
                                if (e.key === 'Escape') handleCancelTitle();
                            }}
                            className="h-8 min-w-0 text-sm font-semibold max-w-xs"
                        />
                        <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-emerald-600 hover:text-emerald-700"
                            onClick={handleSaveTitle}
                            aria-label="Save title"
                        >
                            <Check className="h-4 w-4" />
                        </Button>
                        <Button
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            onClick={handleCancelTitle}
                            aria-label="Cancel editing"
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    </div>
                ) : (
                    <div className="flex items-center gap-1.5 min-w-0">
                        {titleAction ?? (
                            <h1 className="text-base font-semibold truncate text-foreground">{chat.title}</h1>
                        )}
                        <TooltipProvider>
                            <Tooltip>
                                <TooltipTrigger asChild>
                                    <Button
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                                        onClick={handleStartEditing}
                                        aria-label="Rename conversation"
                                    >
                                        <SquarePen className="h-3.5 w-3.5" />
                                    </Button>
                                </TooltipTrigger>
                                <TooltipContent>
                                    <p>Rename conversation</p>
                                </TooltipContent>
                            </Tooltip>
                        </TooltipProvider>
                    </div>
                )}
            </div>

            {!isSearchOpen && (
                <div className="flex items-center gap-1 ml-auto">
                    <TooltipProvider>
                        {/* More menu */}
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-8 w-8 text-muted-foreground hover:text-foreground cursor-pointer"
                                    aria-label="More options"
                                >
                                    <MoreVertical className="h-4 w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                    onClick={() => {
                                        return setIsSearchOpen(true);
                                    }}
                                >
                                    <Search className="mr-2 h-4 w-4" />
                                    <span>Search</span>
                                    <span className="ml-auto text-xs text-muted-foreground">⌘F</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={handlePinChat}>
                                    {chat.pinned ? (
                                        <>
                                            <PinOff className="mr-2 h-4 w-4" />
                                            <span>Unpin</span>
                                        </>
                                    ) : (
                                        <>
                                            <Pin className="mr-2 h-4 w-4" />
                                            <span>Pin</span>
                                        </>
                                    )}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={handleDeleteClick}
                                    className="text-destructive focus:text-destructive"
                                >
                                    <Trash className="mr-2 h-4 w-4" />
                                    <span>Delete</span>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </TooltipProvider>
                </div>
            )}
            {panelActions}
            {isSearchOpen && (
                <div
                    className={cn(
                        'flex min-w-0 items-center gap-2 animate-in fade-in duration-200',
                        panelActions ? 'basis-full' : 'ml-auto max-w-md flex-1 slide-in-from-right-5',
                    )}
                >
                    <div className="relative flex min-w-0 flex-1 items-center gap-2">
                        <Input
                            ref={inputRef}
                            placeholder="Search in conversation..."
                            value={searchQuery}
                            onChange={handleSearchChange}
                            className="h-8 pr-20"
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    if (e.shiftKey) {
                                        onPrevMatch();
                                    } else {
                                        onNextMatch();
                                    }
                                } else if (e.key === 'Escape') {
                                    handleCloseSearch();
                                }
                            }}
                        />
                        <div className="absolute right-2 flex items-center gap-1 text-xs text-muted-foreground">
                            {totalMatches > 0 && (
                                <span>
                                    {currentMatch} of {totalMatches}
                                </span>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-1">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={onPrevMatch}
                            aria-label="Previous match"
                            disabled={totalMatches === 0}
                        >
                            <ChevronUp className="h-4 w-4" />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={onNextMatch}
                            aria-label="Next match"
                            disabled={totalMatches === 0}
                        >
                            <ChevronDown className="h-4 w-4" />
                        </Button>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            onClick={handleCloseSearch}
                            aria-label="Close search"
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    </div>
                </div>
            )}
            <ConfirmDialog
                open={isDeleteOpen}
                onOpenChange={setIsDeleteOpen}
                title="Delete Chat"
                description="Are you sure you want to delete this chat? This action cannot be undone."
                confirmText="Delete"
                variant="destructive"
                onConfirm={handleConfirmDelete}
            />
        </div>
    );
}
