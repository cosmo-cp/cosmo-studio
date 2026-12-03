import { McpToolsSelector } from '@/components/mcp-tools-selector';
import { useGetMcpToolCatalogQuery } from '@/features/mcp-servers/mcp-servers-api';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/features/mcp-servers/mcp-servers-api', () => {
    return {
        useGetMcpToolCatalogQuery: vi.fn(),
    };
});

const query = vi.mocked(useGetMcpToolCatalogQuery);

describe('McpToolsSelector', () => {
    beforeEach(() => {
        query.mockReset();
    });

    it('offers settings when no servers are enabled', async () => {
        query.mockReturnValue({
            data: { servers: [], toolsByServerId: {} },
            isFetching: false,
            refetch: vi.fn(),
        } as never);
        const user = userEvent.setup();
        render(<McpToolsSelector excluded={[]} onToggle={vi.fn()} />);
        await user.click(screen.getByRole('button', { name: /tools/i }));
        expect(screen.getByText('No enabled MCP servers')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'MCP server settings' })).toHaveAttribute(
            'href',
            '/settings/mcp-server',
        );
    });

    it('shows loading instead of the empty state while fetching', async () => {
        query.mockReturnValue({ data: undefined, isFetching: true, refetch: vi.fn() } as never);
        const user = userEvent.setup();
        render(<McpToolsSelector excluded={[]} onToggle={vi.fn()} />);
        await user.click(screen.getByRole('button', { name: /tools/i }));
        expect(screen.getByText('Loading MCP tools…')).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'MCP server settings' })).not.toBeInTheDocument();
    });

    it('allows tools to be toggled in the server list', async () => {
        query.mockReturnValue({
            data: {
                servers: [{ id: 'server', name: 'Example' }],
                toolsByServerId: { server: [{ name: 'search', description: 'Search files' }] },
            },
            isFetching: false,
            refetch: vi.fn(),
        } as never);
        const onToggle = vi.fn();
        const user = userEvent.setup();
        render(<McpToolsSelector excluded={[]} onToggle={onToggle} />);
        await user.click(screen.getByRole('button', { name: /tools/i }));
        await user.click(screen.getByRole('checkbox', { name: 'Example: search' }));
        expect(onToggle).toHaveBeenCalledWith('server', 'search');
    });
});
