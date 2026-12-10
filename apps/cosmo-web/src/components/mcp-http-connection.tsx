'use client';

import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
    useMcpConnectionAction,
    useMcpConnectionQuery,
    useStartMcpOAuthMutation,
} from '@/features/mcp-servers/mcp-servers-api';
import { LogIn, LogOut } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

// Keep the HTTP connection controls alongside the server's row actions.
export function McpHttpConnection({
    serverId,
    onToolsChanged,
    isRefreshing,
    children,
}: {
    serverId: string;
    onToolsChanged(): Promise<void>;
    isRefreshing?: boolean;
    children?: ReactNode;
}) {
    const { data: status, refetch } = useMcpConnectionQuery(serverId);
    const [start, { isLoading: starting }] = useStartMcpOAuthMutation();
    const [change, { isLoading: changing }] = useMcpConnectionAction();
    const [awaitingSignIn, setAwaitingSignIn] = useState(false);

    useEffect(() => {
        if (awaitingSignIn && status && status.state !== 'signing-in') {
            setAwaitingSignIn(false);
            if (status.state === 'connected') void onToolsChanged();
        }
    }, [awaitingSignIn, onToolsChanged, status]);

    // Wait for browser consent, then reload tools once OAuth completes.
    const signIn = async () => {
        const result = await start(serverId);
        if ('data' in result) setAwaitingSignIn(true);
        else void refetch();
    };

    // Refresh the visible tool list when a user changes the connection.
    const act = async (action: 'cancel' | 'sign-out') => {
        await change({ serverId: serverId, action: action });
        await refetch();
        if (action !== 'cancel') await onToolsChanged();
    };

    const busy = starting || changing || isRefreshing;

    return (
        <div className="flex flex-col items-end gap-1 text-xs">
            <div className="flex flex-wrap items-center justify-end gap-1">
                {status?.state === 'signing-in' && (
                    <Button
                        size="xs"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                            return act('cancel');
                        }}
                    >
                        Cancel sign-in
                    </Button>
                )}
                <div className="inline-flex items-center gap-1">
                    {status?.signedIn && status.state !== 'signing-in' && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    size="icon"
                                    variant="ghost"
                                    aria-label="Sign out"
                                    className="text-destructive hover:text-destructive"
                                    disabled={busy}
                                    onClick={() => {
                                        return act('sign-out');
                                    }}
                                >
                                    <LogOut className="size-4" aria-hidden="true" />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>Sign out</TooltipContent>
                        </Tooltip>
                    )}
                    {status?.state === 'sign-in-required' && (
                        <Tooltip>
                            <TooltipTrigger asChild>
                                <Button
                                    size="icon"
                                    variant="ghost"
                                    aria-label="Sign in"
                                    disabled={busy}
                                    onClick={signIn}
                                >
                                    <LogIn className="size-4" aria-hidden="true" />
                                </Button>
                            </TooltipTrigger>
                            <TooltipContent>Sign in</TooltipContent>
                        </Tooltip>
                    )}
                    {children}
                </div>
            </div>
            {status?.message && (
                <span role="status" className="whitespace-normal text-muted-foreground">
                    {status.message}
                </span>
            )}
        </div>
    );
}
