'use client';

import { Button } from '@/components/ui/button';
import { KeyboardShortcutsDialog } from '@/components/keyboard-shortcuts-dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useGetChatsQuery, useSelectChatMutation } from '@/features/chat/chat-api';
import { useChatSessions } from '@/features/chat/chat-session-provider';
import { useAppStore } from '@/lib/store/hooks';
import { cn } from '@/lib/utils';
import {
    ChevronDown,
    Columns2,
    Grid2X2,
    Keyboard,
    Maximize,
    Minimize,
    MoveLeft,
    Plus,
    Rows2,
    X,
    Zap,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Cell, Grid, Gridline } from 'react-resizable-panels';
import { ConversationSelector } from './conversation-selector';
import { PowerConversation } from './power-conversation';
import { getTracks, newPanel, PANEL_HEIGHT, PANEL_LIMIT, PANEL_WIDTH, PRESETS, type Preset } from './power-layout';
import { usePowerLayout } from './use-power-layout';

const PRESET_CONTROLS = [
    { preset: 'horizontal', label: 'Side by side', icon: Columns2 },
    { preset: 'vertical', label: 'Stacked', icon: Rows2 },
    { preset: 'grid', label: 'Grid', icon: Grid2X2 },
] as const;
const SHORTCUTS = [
    ['Add chat panel', 'Mod + Shift + Enter'],
    ['Focus next or previous panel', 'Mod + Shift + ] or ['],
    ['Close active panel', 'Mod + Shift + Backspace'],
    ['Maximize or restore', 'Mod + Shift + M'],
    ['Change layout', 'Mod + Shift + L'],
    ['Find a conversation', 'Mod + Shift + K'],
    ['Show shortcuts', 'Mod + /'],
] as const;

// Share accessible names and tooltips across the compact controls.
function IconButton({
    label,
    children,
    onClick,
    pressed,
    disabled,
}: {
    label: string;
    children: ReactNode;
    onClick: () => void;
    pressed?: boolean;
    disabled?: boolean;
}) {
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <span className="inline-flex">
                    <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label={label}
                        aria-pressed={pressed}
                        disabled={disabled}
                        onClick={onClick}
                    >
                        {children}
                    </Button>
                </span>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
        </Tooltip>
    );
}

// Arrange independently managed chat sessions in the desktop view.
export function PowerModeWorkspace() {
    const { layout, update, save, saveStatus, conflict, resolveConflict } = usePowerLayout();
    const { data: history, error: historyError } = useGetChatsQuery(null);
    const [selectChat] = useSelectChatMutation();
    const setSelectedChatId = useAppStore((state) => {
        return state.setSelectedChatId;
    });
    const router = useRouter();
    const [maximized, setMaximized] = useState<string | null>(null);
    const [picker, setPicker] = useState<string | null>(null);
    const [shortcuts, setShortcuts] = useState(false);
    const [width, setWidth] = useState<number | null>(null);
    const surface = useRef<HTMLDivElement>(null);
    const focusTarget = useRef<string | null>(null);

    const isReady = layout !== null;
    useEffect(() => {
        if (!isReady) return;
        const element = surface.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => {
            return setWidth(entry.contentRect.width);
        });
        observer.observe(element);
        return () => {
            return observer.disconnect();
        };
    }, [isReady]);

    // Convert a missing chat back to a selector after history has settled.
    useEffect(() => {
        if (!history || historyError) return;
        const available = new Set(
            history.map((chat) => {
                return chat.id;
            }),
        );
        update((current) => {
            return current.panels.some((panel) => {
                return panel.chatId && !available.has(panel.chatId);
            })
                ? {
                      ...current,
                      panels: current.panels.map((panel) => {
                          return panel.chatId && !available.has(panel.chatId) ? { ...panel, chatId: null } : panel;
                      }),
                  }
                : current;
        });
    }, [history, historyError, update]);

    useEffect(() => {
        if (!focusTarget.current || layout?.activeId !== focusTarget.current) return;
        document.getElementById(`power-title-${focusTarget.current}`)?.focus();
        focusTarget.current = null;
    }, [layout]);

    if (!layout)
        return (
            <div className="p-4" role="status">
                Loading Power Mode…
            </div>
        );
    const { panels, activeId, preset } = layout;
    const { columns, rows } = getTracks(preset, panels.length);
    const openIds = new Set(
        panels.flatMap((panel) => {
            return panel.chatId ? [panel.chatId] : [];
        }),
    );
    const effectiveMax = panels.some((panel) => {
        return panel.id === maximized;
    })
        ? maximized
        : null;
    const limit = panels.length === PANEL_LIMIT;

    const activate = (id: string) => {
        update((current) => {
            return current.activeId === id ? current : { ...current, activeId: id };
        });
    };
    const focusPanel = (id: string) => {
        focusTarget.current = id;
        if (id === activeId) {
            document.getElementById(`power-title-${id}`)?.focus();
            focusTarget.current = null;
        }
        activate(id);
    };
    const choosePreset = (next: Preset) => {
        update((current) => {
            return current.preset === next ? current : { ...current, preset: next, geometry: undefined };
        });
    };
    const canFit = (next: Preset) => {
        return width === null || width >= getTracks(next, panels.length).columns * PANEL_WIDTH;
    };
    const add = () => {
        if (limit) return;
        setMaximized(null);
        const panel = newPanel();
        update((current) => {
            return current.panels.length >= PANEL_LIMIT
                ? current
                : {
                      ...current,
                      activeId: panel.id,
                      panels: [...current.panels, panel],
                      geometry: undefined,
                  };
        });
    };
    const close = (id: string) => {
        if (effectiveMax === id) setMaximized(null);
        if (picker === id) setPicker(null);
        const next = panels.filter((panel) => {
            return panel.id !== id;
        });
        if (!next.length) next.push(newPanel());
        const nextActive =
            activeId === id
                ? next[
                      Math.max(
                          0,
                          panels.findIndex((panel) => {
                              return panel.id === id;
                          }) - 1,
                      )
                  ].id
                : activeId;
        if (
            activeId === id &&
            next.find((panel) => {
                return panel.id === nextActive;
            })?.chatId
        )
            focusTarget.current = nextActive;
        update((current) => {
            return { ...current, activeId: nextActive, panels: next, geometry: undefined };
        });
    };
    const move = (id: string, target: string) => {
        if (id === target) return;
        update((current) => {
            const next = [...current.panels];
            const from = next.findIndex((panel) => {
                return panel.id === id;
            });
            const to = next.findIndex((panel) => {
                return panel.id === target;
            });
            if (from < 0 || to < 0) return current;
            const [panel] = next.splice(from, 1);
            next.splice(to, 0, panel);
            return { ...current, activeId: id, panels: next };
        });
    };
    const bind = (id: string, chatId: string | null) => {
        if (chatId) focusTarget.current = id;
        update((current) => {
            if (
                !current.panels.some((panel) => {
                    return panel.id === id;
                }) ||
                (chatId &&
                    current.panels.some((panel) => {
                        return panel.id !== id && panel.chatId === chatId;
                    }))
            )
                return current;
            return {
                ...current,
                activeId: id,
                panels: current.panels.map((panel) => {
                    return panel.id === id ? { ...panel, chatId: chatId } : panel;
                }),
            };
        });
        setPicker(null);
    };
    const exit = async () => {
        await save();
        const chatId = panels.find((panel) => {
            return panel.id === activeId;
        })?.chatId;
        if (chatId) {
            setSelectedChatId(chatId);
            await selectChat(chatId);
        }
        router.push('/chat/');
    };
    const toggleMaximize = (id: string) => {
        activate(id);
        setMaximized(effectiveMax === id ? null : id);
    };
    const mod = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl';

    return (
        <main
            className="flex h-dvh min-h-0 flex-col gap-3 bg-[radial-gradient(ellipse_at_top_left,#e5cdfa,transparent_55%),radial-gradient(ellipse_at_top_right,#a8bcfb,transparent_70%)] bg-violet-200 p-3 dark:bg-[radial-gradient(ellipse_at_top_left,#382358,transparent_55%),radial-gradient(ellipse_at_top_right,#243758,transparent_70%)] dark:bg-background"
            onKeyDown={(event) => {
                if (
                    shortcuts ||
                    event.defaultPrevented ||
                    event.nativeEvent.isComposing ||
                    (event.target instanceof HTMLElement &&
                        event.target.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]'))
                )
                    return;
                if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
                if (event.key === '/') {
                    event.preventDefault();
                    setShortcuts(true);
                    return;
                }
                if (!event.shiftKey) return;
                const index = panels.findIndex((panel) => {
                    return panel.id === activeId;
                });
                switch (event.code) {
                    case 'Enter':
                        add();
                        break;
                    case 'BracketRight':
                    case 'BracketLeft': {
                        const step = event.code === 'BracketRight' ? 1 : -1;
                        const next = panels[(index + step + panels.length) % panels.length].id;
                        if (effectiveMax) setMaximized(next);
                        focusPanel(next);
                        break;
                    }
                    case 'Backspace':
                        close(activeId);
                        break;
                    case 'KeyM':
                        toggleMaximize(activeId);
                        break;
                    case 'KeyK':
                        setPicker(activeId);
                        break;
                    case 'KeyL': {
                        const index = PRESETS.indexOf(preset);
                        const next = [...PRESETS.slice(index + 1), ...PRESETS.slice(0, index)].find(canFit);
                        if (next) choosePreset(next);
                        break;
                    }
                    default:
                        return;
                }
                event.preventDefault();
            }}
        >
            <header className="flex shrink-0 flex-wrap items-center gap-2">
                <h1 className="flex items-center gap-2 rounded-xl bg-violet-700 px-3 py-2 text-sm font-semibold text-white">
                    <Zap className="size-4" /> Power Mode
                </h1>
                {conflict ? (
                    <div className="flex items-center gap-1" role="status">
                        <span className="rounded-lg bg-background px-2 py-1 text-xs">
                            Layout changed in another window
                        </span>
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                                return resolveConflict(false);
                            }}
                        >
                            Load saved
                        </Button>
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                                return resolveConflict(true);
                            }}
                        >
                            Keep mine
                        </Button>
                    </div>
                ) : saveStatus === 'Not saved' ? (
                    <Button size="sm" variant="secondary" onClick={save}>
                        Not saved — Retry
                    </Button>
                ) : (
                    <span className="rounded-lg bg-background/85 px-3 py-2 text-xs" role="status">
                        {saveStatus}
                    </span>
                )}
                <div className="ml-auto flex flex-wrap items-center gap-1">
                    <div role="group" aria-label="Layout" className="flex rounded-lg bg-background/85 p-1">
                        {PRESET_CONTROLS.map(({ preset: next, label, icon: Icon }) => {
                            return (
                                <IconButton
                                    key={next}
                                    pressed={preset === next}
                                    disabled={!canFit(next)}
                                    label={canFit(next) ? label : `${label} requires a wider window`}
                                    onClick={() => {
                                        return choosePreset(next);
                                    }}
                                >
                                    <Icon />
                                </IconButton>
                            );
                        })}
                    </div>
                    <Button
                        variant="outline"
                        onClick={() => {
                            return setShortcuts(true);
                        }}
                    >
                        <Keyboard /> Shortcuts
                    </Button>
                    <Button
                        variant="outline"
                        onClick={() => {
                            return void exit();
                        }}
                    >
                        <X /> Exit Power Mode
                    </Button>
                </div>
            </header>
            <div className="flex min-h-0 flex-1 gap-2">
                <div className="min-w-0 flex-1 overflow-auto" ref={surface}>
                    <div
                        className="relative h-full"
                        style={{
                            minWidth: (effectiveMax ? 1 : columns) * PANEL_WIDTH,
                            minHeight: (effectiveMax ? 1 : rows) * PANEL_HEIGHT,
                        }}
                    >
                        <Grid
                            className="h-full w-full"
                            columns={Array.from({ length: columns }, () => {
                                return { minSize: `${effectiveMax ? 0 : PANEL_WIDTH}px` };
                            })}
                            rows={Array.from({ length: rows }, () => {
                                return { minSize: `${effectiveMax ? 0 : PANEL_HEIGHT}px` };
                            })}
                            defaultLayout={layout.geometry}
                            onLayoutChanged={(geometry, meta) => {
                                if (effectiveMax || !meta.isUserInteraction) return;
                                update((current) => {
                                    return { ...current, geometry: meta.requestedLayout ?? geometry };
                                });
                            }}
                        >
                            {panels.map((panel, index) => {
                                const chat = history?.find((item) => {
                                    return item.id === panel.chatId;
                                });
                                const isPickerOpen = picker === panel.id || !panel.chatId;
                                const isMax = effectiveMax === panel.id;
                                const titleAction = (
                                    <Button
                                        id={`power-title-${panel.id}`}
                                        variant="ghost"
                                        size="sm"
                                        className="min-w-0 justify-start px-2"
                                        aria-expanded={isPickerOpen}
                                        draggable={panels.length > 1 && !effectiveMax}
                                        onDragStart={(event) => {
                                            return event.dataTransfer.setData('application/x-cosmo-panel', panel.id);
                                        }}
                                        onClick={() => {
                                            return setPicker(isPickerOpen ? null : panel.id);
                                        }}
                                    >
                                        <span className="truncate">{chat?.title ?? 'Select a conversation'}</span>
                                        <ChevronDown />
                                    </Button>
                                );
                                const panelActions = (
                                    <div className="ml-auto flex shrink-0 items-center gap-1">
                                        {chat && <GenerationBadge id={chat.id} />}
                                        <IconButton
                                            label="Move panel earlier"
                                            disabled={index === 0 || !!effectiveMax}
                                            onClick={() => {
                                                return move(panel.id, panels[index - 1].id);
                                            }}
                                        >
                                            <MoveLeft />
                                        </IconButton>
                                        <IconButton
                                            label={isMax ? 'Restore panel' : 'Maximize panel'}
                                            onClick={() => {
                                                return toggleMaximize(panel.id);
                                            }}
                                        >
                                            {isMax ? <Minimize /> : <Maximize />}
                                        </IconButton>
                                        <IconButton
                                            label="Close panel"
                                            onClick={() => {
                                                return close(panel.id);
                                            }}
                                        >
                                            <X />
                                        </IconButton>
                                    </div>
                                );

                                return (
                                    <Cell
                                        key={panel.id}
                                        id={panel.id}
                                        column={index % columns}
                                        row={Math.floor(index / columns)}
                                        className="p-1"
                                        inert={!!effectiveMax && !isMax}
                                    >
                                        <section
                                            aria-label={chat?.title ?? 'New chat panel'}
                                            className={cn(
                                                'flex min-h-0 flex-col overflow-hidden rounded-xl border bg-background shadow-sm',
                                                isMax ? 'absolute inset-1 z-20' : 'h-full',
                                                activeId === panel.id ? 'border-violet-500' : 'border-border',
                                                effectiveMax && !isMax && 'invisible',
                                            )}
                                            onFocus={() => {
                                                return activate(panel.id);
                                            }}
                                            onPointerDown={() => {
                                                return activate(panel.id);
                                            }}
                                            onDragOver={(event) => {
                                                if (event.dataTransfer.types.includes('application/x-cosmo-panel'))
                                                    event.preventDefault();
                                            }}
                                            onDrop={(event) => {
                                                const source = event.dataTransfer.getData('application/x-cosmo-panel');
                                                if (!source) return;
                                                event.preventDefault();
                                                move(source, panel.id);
                                            }}
                                        >
                                            {(isPickerOpen || !chat) && (
                                                <div className="flex shrink-0 items-center gap-1 border-b bg-muted/50 px-2 py-1.5">
                                                    {titleAction}
                                                    {panelActions}
                                                </div>
                                            )}
                                            {isPickerOpen && (
                                                <ConversationSelector
                                                    autoFocus={activeId === panel.id}
                                                    openIds={openIds}
                                                    onSelect={(item) => {
                                                        return bind(panel.id, item.id);
                                                    }}
                                                />
                                            )}
                                            {chat && (
                                                <div
                                                    className={cn(
                                                        'min-h-0 flex-1 flex-col',
                                                        isPickerOpen ? 'hidden' : 'flex',
                                                    )}
                                                >
                                                    <PowerConversation
                                                        key={chat.id}
                                                        chat={chat}
                                                        titleAction={isPickerOpen ? null : titleAction}
                                                        headerActions={panelActions}
                                                        focus={activeId === panel.id && !isPickerOpen}
                                                        onDeleted={() => {
                                                            return bind(panel.id, null);
                                                        }}
                                                    />
                                                </div>
                                            )}
                                            {!isPickerOpen && !chat && (
                                                <p className="p-4 text-sm" role="status">
                                                    {historyError ? 'Could not load this chat.' : 'Loading chat…'}
                                                </p>
                                            )}
                                        </section>
                                    </Cell>
                                );
                            })}
                            {!effectiveMax &&
                                Array.from({ length: columns - 1 }, (_, index) => {
                                    return (
                                        <Gridline
                                            key={`column-${index}`}
                                            type="column"
                                            column={index + 1}
                                            elementRef={(element) => {
                                                return element?.setAttribute('aria-label', 'Resize chat columns');
                                            }}
                                            className="z-10 focus-visible:bg-violet-500 hover:bg-violet-500"
                                        />
                                    );
                                })}
                            {!effectiveMax &&
                                Array.from({ length: rows - 1 }, (_, index) => {
                                    return (
                                        <Gridline
                                            key={`row-${index}`}
                                            type="row"
                                            row={index + 1}
                                            elementRef={(element) => {
                                                return element?.setAttribute('aria-label', 'Resize chat rows');
                                            }}
                                            className="z-10 focus-visible:bg-violet-500 hover:bg-violet-500"
                                        />
                                    );
                                })}
                        </Grid>
                    </div>
                </div>
                <Tooltip>
                    <TooltipTrigger asChild>
                        <span className="flex w-12 shrink-0">
                            <Button
                                className="h-full w-full flex-col rounded-xl bg-violet-700 px-0 text-white hover:bg-violet-800"
                                disabled={limit}
                                onClick={add}
                            >
                                <Plus className="size-5" />
                                <span className="leading-tight">
                                    Add
                                    <br />
                                    Chat
                                </span>
                            </Button>
                        </span>
                    </TooltipTrigger>
                    <TooltipContent side="left">
                        {limit ? 'Four panels are already open' : 'Add chat panel'}
                    </TooltipContent>
                </Tooltip>
            </div>
            <KeyboardShortcutsDialog
                open={shortcuts}
                onOpenChange={setShortcuts}
                description="Panel shortcuts are available when focus is outside a text field."
                sections={[
                    {
                        category: 'Panels and layout',
                        items: SHORTCUTS.map(([label, keys]) => {
                            return {
                                label: label,
                                keys: keys.replace('Mod', mod).split(' + '),
                            };
                        }),
                    },
                ]}
            />
        </main>
    );
}

// Subscribe to execution status without subscribing the layout to message tokens.
function GenerationBadge({ id }: { id: string }) {
    const sessions = useChatSessions();
    useSyncExternalStore(sessions.subscribe, sessions.snapshot, sessions.snapshot);
    return sessions.isRunning(id) ? (
        <span role="status" className="rounded-full bg-violet-500/15 px-2 py-1 text-xs">
            Generating
        </span>
    ) : null;
}
