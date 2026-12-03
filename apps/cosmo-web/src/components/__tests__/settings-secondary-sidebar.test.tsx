import { SettingsSecondarySidebar } from '@/components/settings-secondary-sidebar';
import { render, screen } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => {
    return {
        default: ({ children, href, ...props }: ComponentProps<'a'> & { href: string; prefetch?: boolean }) => {
            const { prefetch, ...anchorProps } = props;
            void prefetch;

            return (
                <a href={href} {...anchorProps}>
                    {children}
                </a>
            );
        },
    };
});

vi.mock('next/navigation', () => {
    return {
        usePathname: vi.fn(),
    };
});

const mockedUsePathname = vi.mocked(usePathname);

function renderSidebar(pathname: string) {
    mockedUsePathname.mockReturnValue(pathname);
    return render(<SettingsSecondarySidebar />);
}

describe('SettingsSecondarySidebar', () => {
    it('renders the Workspace navigation without Organization section', () => {
        renderSidebar('/settings/provider');

        expect(screen.getByRole('heading', { level: 2, name: /settings/i })).toBeInTheDocument();
        expect(screen.getByText('Workspace')).toBeInTheDocument();
        expect(screen.queryByText('Organization')).not.toBeInTheDocument();

        // Workspace items
        expect(screen.queryByRole('link', { name: /general/i })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: /providers/i })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /models/i })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: /workspaces/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /agents/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /commands/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /mcp servers/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /persona/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /skills/i })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /projects/i })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: /guardrails/i })).toBeInTheDocument();

        // Removed organization items
        expect(screen.queryByRole('link', { name: /team/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /billing/i })).not.toBeInTheDocument();
    });

    it('marks providers active when on /settings/provider', () => {
        renderSidebar('/settings/provider');

        const providersLink = screen.getByRole('link', { name: /providers/i });
        expect(providersLink).toHaveAttribute('data-active', 'true');
    });

    it.each(['/settings', '/settings/', '/settings/provider/', '/settings/provider/details'])(
        'marks providers active on %s',
        (pathname) => {
            renderSidebar(pathname);
            expect(screen.getByRole('link', { name: /providers/i })).toHaveAttribute('data-active', 'true');
        },
    );

    it('marks workspaces active when on /settings/workspaces', () => {
        renderSidebar('/settings/workspaces');

        const workspacesLink = screen.getByRole('link', { name: /workspaces/i });
        expect(workspacesLink).toHaveAttribute('data-active', 'true');
    });

    it('marks agents active when on /settings/agents', () => {
        renderSidebar('/settings/agents');

        const agentsLink = screen.getByRole('link', { name: /agents/i });
        expect(agentsLink).toHaveAttribute('data-active', 'true');
    });

    it('marks persona active when on /settings/persona', () => {
        renderSidebar('/settings/persona');

        const personaLink = screen.getByRole('link', { name: /persona/i });
        expect(personaLink).toHaveAttribute('data-active', 'true');
    });

    it('marks guardrails active when on /settings/guardrails', () => {
        renderSidebar('/settings/guardrails');

        const guardrailsLink = screen.getByRole('link', { name: /guardrails/i });
        expect(guardrailsLink).toHaveAttribute('data-active', 'true');
    });

    it('marks skills active when on /settings/skills', () => {
        renderSidebar('/settings/skills');

        const skillsLink = screen.getByRole('link', { name: /skills/i });
        expect(skillsLink).toHaveAttribute('data-active', 'true');
    });
});
