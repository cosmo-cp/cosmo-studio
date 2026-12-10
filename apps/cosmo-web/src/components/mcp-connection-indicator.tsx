'use client';

import { useMcpConnectionQuery } from '@/features/mcp-servers/mcp-servers-api';
import { cn } from '@/lib/utils';

const indicators = {
    connected: { label: 'Connected', dot: 'bg-emerald-500' },
    disconnected: { label: 'Disconnected', dot: 'bg-destructive' },
    'sign-in-required': { label: 'Disconnected', dot: 'bg-destructive' },
    'signing-in': { label: 'Signing in…', dot: 'bg-muted-foreground/40' },
    error: { label: 'Connection error', dot: 'bg-destructive' },
    disabled: { label: 'Disabled', dot: 'bg-destructive' },
    checking: { label: 'Checking…', dot: 'bg-muted-foreground/40' },
    unavailable: { label: 'Status unavailable', dot: 'bg-destructive' },
};

// Use Cosmo's last observed connection state so a successful empty tool list still shows as connected.
export function McpConnectionIndicator({ serverId, enabled }: { serverId: string; enabled: boolean }) {
    const { data, error } = useMcpConnectionQuery(serverId, { skip: !enabled, poll: false });
    const state = enabled ? (error ? 'unavailable' : (data?.state ?? 'checking')) : 'disabled';
    const { label, dot } = indicators[state];

    return (
        <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', dot)} />
            <span className="text-[11px]">{label}</span>
        </span>
    );
}
