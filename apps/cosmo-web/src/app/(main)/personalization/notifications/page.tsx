'use client';
import { useExperimentalFlag } from '@/features/experimental/flags';
import { resolveAppDataSource } from '@/lib/store/app-data-source';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { channels, configure, enabled, groups } from '@/features/notifications/delivery';
import { useEffect, useRef, useState } from 'react';

// Request OS access exclusively from an explicit gesture.
export default function NotificationsPage() {
    const active = useExperimentalFlag('notifications');
    const [opener, setOpener] = useState<{ open: () => Promise<boolean> }>();
    const [failed, setFailed] = useState(false);
    const [opening, setOpening] = useState(false);

    // Keep manual recovery available when the native panel cannot launch.
    async function openPanel() {
        if (!opener) return;
        setOpening(true);
        try {
            setFailed(!(await opener.open()));
        } catch {
            setFailed(true);
        } finally {
            setOpening(false);
        }
    }
    const [permission, setPermission] = useState<string>();
    const [error, setError] = useState(false);
    const [, refresh] = useState(0);
    const [status, setStatus] = useState('');
    const [sending, setSending] = useState(false);
    const cleanup = useRef<() => void>(undefined);

    // A successful constructor alone cannot confirm system delivery.
    function sendTest() {
        setError(false);
        setPermission(Notification.permission);
        if (Notification.permission !== 'granted') {
            setStatus('');
            return;
        }
        const guidance = 'Check Focus or Do Not Disturb.';
        const failure = 'Could not send the test notification. ' + guidance;
        try {
            const test = new Notification('Cosmo', { body: 'This is a test notification.' });
            setSending(true);
            setStatus('Sending test notification…');
            // Detach the previous attempt before allowing a retry.
            function finish(message: string) {
                cleanup.current?.();
                setSending(false);
                setStatus(message);
            }
            const timer = window.setTimeout(() => {
                finish('Delivery could not be confirmed. ' + guidance);
            }, 5000);
            cleanup.current = () => {
                window.clearTimeout(timer);
                test.onshow = null;
                test.onerror = null;
                cleanup.current = undefined;
            };
            test.onshow = () => {
                finish('Test notification sent. No banner? ' + guidance);
            };
            test.onerror = () => {
                finish(failure);
            };
        } catch {
            setStatus(failure);
        }
    }

    useEffect(() => {
        const open = resolveAppDataSource()?.openNotificationSettings;
        if (open) setOpener({ open: open });
        // Recheck site permission after returning from settings.
        function syncPermission() {
            setPermission('Notification' in window ? Notification.permission : 'unsupported');
        }
        syncPermission();
        window.addEventListener('focus', syncPermission);
        return () => {
            window.removeEventListener('focus', syncPermission);
            cleanup.current?.();
        };
    }, []);
    if (!active)
        return (
            <p className="p-4">
                Enable Notifications in{' '}
                <Link className="underline" href="/experimental/">
                    Experimental
                </Link>{' '}
                to use the inbox.
            </p>
        );
    return (
        <section className="max-w-xl space-y-4 overflow-auto p-4">
            <h1 className="text-lg font-medium">Notifications</h1>
            <p className="text-sm text-muted-foreground">
                Choose interruptions on this device. Your inbox keeps all activity. Both the feature and event type must
                be enabled.
            </p>
            <p className="text-sm">App or browser permission · {permission}</p>
            {(permission === 'default' ||
                (permission === 'granted' &&
                    !groups.some((group) => {
                        return enabled('system', group);
                    }))) && (
                <Button
                    onClick={async () => {
                        try {
                            const next = permission === 'granted' ? permission : await Notification.requestPermission();
                            setPermission(next);
                            if (next === 'granted') for (const group of groups) configure('system', group, true);
                            refresh((n) => {
                                return n + 1;
                            });
                        } catch {
                            setError(true);
                        }
                    }}
                >
                    Enable system notifications
                </Button>
            )}
            {permission && permission !== 'unsupported' && (
                <div className="space-y-2 text-sm">
                    <p>
                        {opener
                            ? 'Allow notifications for Cosmo Studio in system settings under Notifications, then send a test.'
                            : 'Allow notifications for this site in your browser’s site settings and for your browser in system settings, then send a test.'}
                    </p>
                    {opener && (
                        <Button variant="outline" disabled={opening} onClick={openPanel}>
                            Open notification settings
                        </Button>
                    )}
                    {failed && (
                        <p role="alert">Could not open settings. Open your system’s Notifications panel manually.</p>
                    )}
                </div>
            )}
            {permission === 'granted' && (
                <Button variant="outline" disabled={sending} onClick={sendTest}>
                    Send test notification
                </Button>
            )}
            {status && (
                <p role="status" className="text-sm">
                    {status}
                </p>
            )}
            {error && <p role="alert">Could not update or send notifications on this device.</p>}
            {permission && (
                <table className="w-full text-sm">
                    <thead>
                        <tr>
                            <th scope="col" className="text-left">
                                Activity
                            </th>
                            <th>In app</th>
                            <th>System</th>
                        </tr>
                    </thead>
                    <tbody>
                        {groups.map((group) => {
                            return (
                                <tr key={group} className="border-t">
                                    <th className="py-3 text-left font-normal" scope="row">
                                        {group}
                                    </th>
                                    {channels.map((channel) => {
                                        return (
                                            <td key={channel} className="text-center">
                                                <Switch
                                                    aria-label={group + ' ' + channel}
                                                    disabled={channel === 'system' && permission !== 'granted'}
                                                    checked={enabled(channel, group)}
                                                    onCheckedChange={(value) => {
                                                        try {
                                                            configure(channel, group, value);
                                                            refresh((n) => {
                                                                return n + 1;
                                                            });
                                                        } catch {
                                                            setError(true);
                                                        }
                                                    }}
                                                />
                                            </td>
                                        );
                                    })}
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            )}
        </section>
    );
}
