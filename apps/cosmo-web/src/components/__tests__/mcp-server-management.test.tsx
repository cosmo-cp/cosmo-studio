import { StoreProvider } from '@/app/store-provider';
import { McpServerManagement } from '@/components/mcp-server-management';
import { TooltipProvider } from '@/components/ui/tooltip';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { McpConnectionStatus, McpServer } from 'core/dto';
import { describe, expect, it, vi } from 'vitest';

describe('MCP server refresh', () => {
    it('retries a local server from its row and refreshes all enabled servers and the visible tools', async () => {
        const now = new Date();
        const localServer: McpServer = {
            id: 'local',
            name: 'Local MCP',
            enabled: true,
            transportType: 'stdio',
            config: { command: 'test-mcp' },
            description: null,
            organizationId: null,
            userId: null,
            toolApprovals: {},
            createdAt: now,
            updatedAt: now,
        };
        const servers: McpServer[] = [
            localServer,
            {
                ...localServer,
                id: 'remote',
                name: 'Remote MCP',
                transportType: 'sse',
                config: { url: 'https://example.com/mcp' },
            },
            { ...localServer, id: 'disabled', name: 'Disabled MCP', enabled: false },
        ];
        const status = new Map<string, McpConnectionStatus>();
        let toolName = 'initial_tool';
        const refreshClient = vi.fn(async (id: string) => {
            if (id === 'remote') {
                status.set(id, { state: 'error', signedIn: false });
                throw new Error('Remote server unreachable');
            }
            status.set(id, { state: 'connected', signedIn: false });
        });
        const api = createMockAppDataSource({
            mcpServer: {
                getAll: async () => {
                    return servers;
                },
                getConnectionStatus: async (id) => {
                    return status.get(id) ?? { state: 'disconnected', signedIn: false };
                },
                getServerTools: async () => {
                    return [{ name: toolName }];
                },
                refreshClient: refreshClient,
            },
        });
        render(
            <StoreProvider appDataSource={api}>
                <TooltipProvider>
                    <McpServerManagement />
                </TooltipProvider>
            </StoreProvider>,
        );

        const user = userEvent.setup();
        const local = within(await screen.findByRole('row', { name: /Local MCP/ }));
        const remote = within(screen.getByRole('row', { name: /Remote MCP/ }));
        expect(await local.findByText('Disconnected')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Refresh Disabled MCP' })).toBeDisabled();

        await user.click(local.getByRole('button', { name: 'Refresh Local MCP' }));
        expect(await local.findByText('Connected')).toBeInTheDocument();
        expect(refreshClient).toHaveBeenCalledExactlyOnceWith('local');

        const refreshAll = screen.getByRole('button', { name: 'Refresh all' });
        await waitFor(() => {
            return expect(refreshAll).toBeEnabled();
        });
        await user.click(local.getByRole('button', { name: 'Expand tools' }));
        expect(await screen.findByText('initial_tool')).toBeInTheDocument();

        refreshClient.mockClear();
        toolName = 'updated_tool';
        await user.click(refreshAll);

        expect(await screen.findByText('updated_tool')).toBeInTheDocument();
        expect(remote.getByText('Connection error')).toBeInTheDocument();
        expect(refreshClient).toHaveBeenCalledTimes(2);
        expect(refreshClient).toHaveBeenCalledWith('local');
        expect(refreshClient).toHaveBeenCalledWith('remote');
        expect(refreshClient).not.toHaveBeenCalledWith('disabled');
    });
});
