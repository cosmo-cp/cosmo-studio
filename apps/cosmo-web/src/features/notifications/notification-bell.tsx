'use client';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useExperimentalFlags } from '@/features/experimental/flags';
import { useBackendMutation, useBackendQuery } from '@/lib/store/backend-hooks';
import { useAppStore } from '@/lib/store/hooks';
import { labels, type Notice, type InboxRequest } from 'core/types/notifications';
import { Bell } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { claim, delivery, foregroundExists, trackFocus } from './delivery';

interface PowerTarget {
    active: string | null;
    select: (id: string) => boolean;
}

// Use rendered content instead of the sidebar's last selected conversation.
function attending(item: Notice, power?: PowerTarget) {
    if (item.chatId)
        return power
            ? power.active === item.chatId
            : document.querySelector('[data-current-chat]')?.getAttribute('data-current-chat') === item.chatId;
    if (item.taskId)
        return document.querySelector('[data-current-task]')?.getAttribute('data-current-task') === item.taskId;
    return document.querySelector('[data-current-run]')?.getAttribute('data-current-run') === item.runId;
}

// A live host follows the visible shell, including the independent Power Mode layout.
export function NotificationBell({ power }: { power?: PowerTarget }) {
    const { data } = useExperimentalFlags();
    return data?.notifications ? <ActiveInbox power={power} /> : null;
}

// Poll only after the local user enables this experimental feature.
function ActiveInbox({ power }: { power?: PowerTarget }) {
    const router = useRouter();
    const select = useAppStore((s) => {
        return s.setSelectedChatId;
    });
    const toast = useAppStore((s) => {
        return s.enqueueToast;
    });
    const { data: flags } = useExperimentalFlags();
    const [shown, show] = useState(false);
    const [unread, filter] = useState(false);
    const [runId, setRun] = useState<string>();
    const [pages, setPages] = useState<number[]>([]);
    const before = pages.at(-1);
    const inbox = useBackendQuery(
        'inbox',
        (api) => {
            return api.notification.inbox({ action: 'list' });
        },
        {
            refreshInterval: 1000,
            refreshWhenHidden: true,
            refreshWhenOffline: true,
            dedupingInterval: 500,
            revalidateOnFocus: true,
        },
    );
    const older = useBackendQuery(before ? ['inbox', before] : null, (api) => {
        return api.notification.inbox({ action: 'list', before: before });
    });
    const page = before ? older : inbox;
    const run = useBackendQuery(
        runId && flags?.workflow ? ['notice-run', runId] : null,
        (api) => {
            return api.workflow.runGet({ runId: runId ?? '' });
        },
        { refreshInterval: 2000 },
    );
    const [mark] = useBackendMutation({
        errorMessage: 'Unable to update inbox',
        run: (api, input: InboxRequest) => {
            return api.notification.inbox(input);
        },
        revalidate: async (_, __, cache) => {
            await cache.revalidateMatching((key) => {
                return key === 'inbox' || (Array.isArray(key) && key[0] === 'inbox');
            });
        },
    });
    useEffect(trackFocus, []);
    useEffect(() => {
        const dismiss = (event: Event) => {
            if (event instanceof CustomEvent && typeof event.detail === 'string') {
                void mark({ action: 'dismissReview', attempt: event.detail });
            }
        };
        window.addEventListener('cosmo-dismiss-review', dismiss);
        return () => {
            return window.removeEventListener('cosmo-dismiss-review', dismiss);
        };
    }, [mark]);
    const waiting = useRef(new Map<number, number>());
    const batch = useRef<number[]>([]);
    const opened = useRef<Notice | null>(null);
    const allowed = (item: Notice) => {
        if (item.kind === 'review') return flags?.tasks;
        return item.taskId ? flags?.tasks : item.runId ? flags?.workflow : true;
    };
    // Opening selects a destination without approving or running anything.
    const open = (item: Notice) => {
        window.focus();
        if (!allowed(item)) return;
        opened.current = item;
        show(!!item.runId);
        setRun(item.runId ?? undefined);
        if (item.taskId) {
            window.dispatchEvent(new CustomEvent('cosmo-select-task', { detail: item.taskId }));
            router.push('/tasks/?task=' + encodeURIComponent(item.taskId));
        }
        if (item.chatId && !power?.select(item.chatId)) {
            select(item.chatId);
            router.push('/chat/');
        }
    };
    useEffect(() => {
        const items = inbox.data?.items;
        if (!items || inbox.error) return;
        for (const id of waiting.current.keys()) {
            if (
                !items.some((item) => {
                    return item.id === id && item.pending;
                })
            )
                waiting.current.delete(id);
        }
        const tick = () => {
            const focused = () => {
                return document.visibilityState === 'visible' && document.hasFocus();
            };
            const blocked = () => {
                return !!document.querySelector(
                    '[role="dialog"][aria-modal="true"],[data-state="open"][role="alertdialog"]',
                );
            };
            const target = opened.current;
            if (target && focused() && attending(target, power)) {
                opened.current = null;
                void mark({ action: 'read', id: target.id });
                document.getElementById('message-' + target.attempt + '-part-0')?.scrollIntoView({ block: 'center' });
            }
            for (const item of items) {
                if (!allowed(item) || !Object.hasOwn(labels, item.kind)) continue;
                const pending = waiting.current;
                const channel = () => {
                    return delivery(item, focused(), attending(item, power), blocked());
                };
                if (channel() === 'inline') {
                    if (item.pending) pending.set(item.id, Date.now());
                    if (!item.read) void mark({ action: 'read', id: item.id });
                    continue;
                }
                const last = pending.get(item.id);
                if (last !== undefined && item.pending) {
                    if (Date.now() - last < 2000) continue;
                } else if (item.read || Date.now() - item.created > 10000) continue;
                if (channel() === 'inbox' || (!focused() && foregroundExists())) continue;
                // Give an active tab priority over a background presenter.
                void claim(item.id, () => {
                    const mode = channel();
                    if (mode === 'inline' || mode === 'inbox') return;
                    const now = Date.now();
                    batch.current = batch.current.filter((time) => {
                        return now - time < 10000;
                    });
                    if (!item.pending) batch.current.push(now);
                    if (!item.pending && batch.current.length > 4) return;
                    const summary = !item.pending && batch.current.length === 4;
                    const description = summary ? 'More results in your inbox' : labels[item.kind];
                    const action = () => {
                        if (summary) {
                            window.focus();
                            show(true);
                        } else open(item);
                    };
                    if (mode === 'toast') toast({ type: 'notice', description: description, action: action });
                    else if ('Notification' in window && Notification.permission === 'granted') {
                        const alert = new Notification('Cosmo · ' + description, { tag: 'cosmo-' + item.id });
                        alert.onclick = () => {
                            alert.close();
                            action();
                        };
                    }
                }).catch(() => {
                    /* The durable inbox remains available when browser storage or OS delivery fails. */
                });
            }
        };
        const interval = setInterval(tick, 1000);
        const first = setTimeout(tick, document.hasFocus() ? 0 : 350);
        return () => {
            clearInterval(interval);
            clearTimeout(first);
        };
    });
    const rows = (page.data?.items ?? [])
        .filter((item) => {
            return allowed(item) && Object.hasOwn(labels, item.kind) && (!unread || !item.read);
        })
        .sort((a, b) => {
            return Number(b.pending) - Number(a.pending);
        });
    const nextPage = page.data?.items[49]?.id;
    const newest = inbox.data?.items[0];
    return (
        <Popover
            open={shown}
            onOpenChange={(value) => {
                show(value);
                setRun(undefined);
                setPages([]);
            }}
        >
            <PopoverTrigger asChild>
                <Button
                    title="Notifications"
                    aria-label={'Notifications, ' + (inbox.data?.unread ?? 0) + ' unread'}
                    variant="ghost"
                    size="sm"
                >
                    <Bell />
                    {!!inbox.data?.unread && <span className="text-xs">{inbox.data.unread}</span>}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="max-h-[70vh] w-96 max-w-[95vw] space-y-2 overflow-y-auto">
                <div className="flex items-center justify-between">
                    <strong>Notifications</strong>
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                            show(false);
                            return router.push('/personalization/notifications/');
                        }}
                    >
                        Settings
                    </Button>
                </div>
                {runId ? (
                    <div data-current-run={run.data?.id}>
                        <Button
                            variant="ghost"
                            onClick={() => {
                                return setRun(undefined);
                            }}
                        >
                            Back
                        </Button>
                        <p>{run.isLoading ? 'Loading…' : (run.data?.status ?? 'Run unavailable')}</p>
                        {run.data?.events.map((event) => {
                            return (
                                <p key={event.id} className="break-words text-sm">
                                    {event.message ?? event.eventType}
                                </p>
                            );
                        })}
                    </div>
                ) : (
                    <>
                        <div className="flex justify-between">
                            <Button
                                size="sm"
                                variant="outline"
                                aria-pressed={unread}
                                onClick={() => {
                                    return filter(!unread);
                                }}
                            >
                                Unread only
                            </Button>
                            {newest && (
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                        return void mark({ action: 'through', id: newest.id });
                                    }}
                                >
                                    Mark all read
                                </Button>
                            )}
                        </div>
                        {page.error ? (
                            <Button
                                onClick={() => {
                                    return void page.refetch();
                                }}
                            >
                                Inbox unavailable · Retry
                            </Button>
                        ) : page.isLoading ? (
                            <p>Loading…</p>
                        ) : (
                            !rows.length && <p>No notifications on this page</p>
                        )}
                        {rows.map((item) => {
                            return (
                                <div
                                    key={item.id}
                                    className="flex items-center justify-between gap-1 border-t py-2 text-sm"
                                >
                                    <button
                                        type="button"
                                        className="flex-1 text-left hover:underline"
                                        onClick={() => {
                                            return open(item);
                                        }}
                                    >
                                        {!item.read && '● '}
                                        {labels[item.kind]}
                                        <span className="block text-xs text-muted-foreground">
                                            {item.pending ? 'Pending · ' : ''}
                                            {new Date(item.created).toLocaleString()}
                                        </span>
                                    </button>
                                    {!item.read && (
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            onClick={() => {
                                                return void mark({ action: 'read', id: item.id });
                                            }}
                                        >
                                            Mark read
                                        </Button>
                                    )}
                                </div>
                            );
                        })}
                        {before && (
                            <Button
                                variant="ghost"
                                onClick={() => {
                                    return setPages(pages.slice(0, -1));
                                }}
                            >
                                Newer
                            </Button>
                        )}
                        {nextPage && (
                            <Button
                                variant="ghost"
                                onClick={() => {
                                    return setPages([...pages, nextPage]);
                                }}
                            >
                                Older
                            </Button>
                        )}
                    </>
                )}
            </PopoverContent>
        </Popover>
    );
}
