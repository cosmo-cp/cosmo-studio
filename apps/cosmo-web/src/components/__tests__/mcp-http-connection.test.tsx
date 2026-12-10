import { StoreProvider } from '@/app/store-provider';
import { McpHttpConnection } from '@/components/mcp-http-connection';
import { McpServerManagement } from '@/components/mcp-server-management';
import { TooltipProvider } from '@/components/ui/tooltip';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { McpConnectionStatus } from 'core/dto';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('McpHttpConnection', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    it('opens the consent tab from the sign-in icon on the collapsed HTTP server row', async () => {
        vi.stubEnv('NEXT_PUBLIC_COSMO_BACKEND', 'http');
        const replace = vi.fn();
        const tab = {
            closed: false,
            opener: window,
            document: document.implementation.createHTMLDocument(),
            location: { replace: replace },
        };
        const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
        let connection: McpConnectionStatus = { state: 'sign-in-required', signedIn: false };
        const startOAuth = vi.fn(async () => {
            expect(open).toHaveBeenCalledWith('', '_blank');
            expect(tab.opener).toBeNull();
            connection = { state: 'signing-in', signedIn: false };
            return 'https://accounts.example.com/authorize';
        });
        const signOutOAuth = vi.fn(async () => {
            connection = { state: 'sign-in-required', signedIn: false };
        });
        const getServerTools = vi.fn().mockResolvedValue([]);
        const now = new Date();
        const appDataSource = createMockAppDataSource({
            mcpServer: {
                getAll: async () => {
                    return [
                        {
                            id: 'mcp-server',
                            name: 'Example MCP',
                            transportType: 'http',
                            config: { url: 'https://mcp.example.com' },
                            enabled: true,
                            description: null,
                            organizationId: null,
                            userId: null,
                            toolApprovals: {},
                            createdAt: now,
                            updatedAt: now,
                        },
                    ];
                },
                getServerTools: getServerTools,
                getConnectionStatus: async () => {
                    return connection;
                },
                startOAuth: startOAuth,
                signOutOAuth: signOutOAuth,
            },
        });
        render(
            <StoreProvider appDataSource={appDataSource}>
                <TooltipProvider delayDuration={0}>
                    <McpServerManagement />
                </TooltipProvider>
            </StoreProvider>,
        );

        const user = userEvent.setup();
        const signIn = await screen.findByRole('button', { name: 'Sign in' });
        const row = within(screen.getByRole('row', { name: /Example MCP/ }));
        const signal = row.getByRole('status');
        expect(signal).toHaveTextContent('Disconnected');
        expect(signal.firstElementChild).toHaveClass('bg-destructive');
        const actions = screen.getByRole('button', { name: 'Edit Example MCP' }).closest('td');
        expect(actions).toContainElement(signIn);
        expect(actions).toContainElement(screen.getByRole('button', { name: 'Delete Example MCP' }));
        expect(signIn).not.toHaveTextContent('Sign in');
        expect(screen.queryByText('Sign-in required')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Expand tools' })).toBeInTheDocument();
        expect(screen.queryByText('Available Tools')).not.toBeInTheDocument();
        await user.hover(signIn);
        expect(await screen.findByRole('tooltip')).toHaveTextContent('Sign in');
        await user.click(signIn);
        await waitFor(() => {
            return expect(replace).toHaveBeenCalledWith('https://accounts.example.com/authorize');
        });
        expect(tab.document.querySelector('meta[name="referrer"]')?.getAttribute('content')).toBe('no-referrer');
        expect(screen.queryByRole('link', { name: 'Open sign-in page' })).not.toBeInTheDocument();

        connection = { state: 'connected', signedIn: true };
        const signOut = await screen.findByRole('button', { name: 'Sign out' }, { timeout: 3000 });
        expect(signal).toHaveTextContent('Connected');
        expect(signal.firstElementChild).toHaveClass('bg-emerald-500');
        expect(signOut).toHaveClass('text-destructive');
        expect(actions).toContainElement(signOut);
        expect(signOut).not.toHaveTextContent('Sign out');
        expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
        await user.hover(signOut);
        expect(await screen.findByRole('tooltip')).toHaveTextContent('Sign out');
        await waitFor(() => {
            return expect(getServerTools).toHaveBeenCalledWith('mcp-server');
        });
        await user.click(signOut);
        expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
        expect(signal).toHaveTextContent('Disconnected');
        expect(signOutOAuth).toHaveBeenCalledWith('mcp-server');
    });

    it('shows the connection failure without offering OAuth', async () => {
        const appDataSource = createMockAppDataSource({
            mcpServer: {
                getConnectionStatus: async () => {
                    return {
                        state: 'error',
                        signedIn: false,
                        message: 'Could not connect to the MCP server.',
                    };
                },
            },
        });
        render(
            <StoreProvider appDataSource={appDataSource}>
                <McpHttpConnection
                    serverId="mcp-server"
                    onToolsChanged={async () => {
                        return undefined;
                    }}
                />
            </StoreProvider>,
        );
        expect(await screen.findByRole('status')).toHaveTextContent('Could not connect to the MCP server.');
        expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
    });
});
