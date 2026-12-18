'use client';
import { useExperimentalFlag } from '@/features/experimental/flags';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { channels, configure, enabled, groups } from '@/features/notifications/delivery';
import { useEffect, useState } from 'react';

// Request OS access exclusively from an explicit gesture.
export default function NotificationsPage() {
    const active = useExperimentalFlag('notifications');
    const [permission, setPermission] = useState<string>();
    const [error, setError] = useState(false);
    const [, refresh] = useState(0);
    useEffect(() => {
        setPermission('Notification' in window ? Notification.permission : 'unsupported');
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
            <p className="text-sm">System permission · {permission}</p>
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
            {permission === 'denied' && <p>Allow notifications in browser or system settings and reload Cosmo.</p>}
            {permission === 'granted' && (
                <Button
                    variant="outline"
                    onClick={() => {
                        try {
                            new Notification('Cosmo · Test notification');
                        } catch {
                            setError(true);
                        }
                    }}
                >
                    Send test notification
                </Button>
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
