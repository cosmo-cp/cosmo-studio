import { AppSidebar } from '@/components/app-sidebar';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getDefaultSettingsHref } from '@/lib/settings-navigation';
import { render, screen } from '@testing-library/react';
import { usePathname } from 'next/navigation';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/features/experimental/flags', () => {
    return {
        useExperimentalFlag: () => {
            return true;
        },
    };
});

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

    return render(
        <TooltipProvider>
            <SidebarProvider>
                <AppSidebar />
            </SidebarProvider>
        </TooltipProvider>,
    );
}

describe('AppSidebar', () => {
    it('shows the primary navigation and workspace info', () => {
        renderSidebar('/chat');

        expect(screen.getByRole('link', { name: /chat/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /tasks/i })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /agents/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /tools/i })).not.toBeInTheDocument();
        expect(screen.getByRole('link', { name: /workflows/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /memory/i })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /knowledge/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('link', { name: /usage/i })).not.toBeInTheDocument();
        const settingsLink = screen.getByRole('link', { name: /settings/i });
        expect(settingsLink).toHaveAttribute('href', getDefaultSettingsHref());
        expect(screen.getByRole('link', { name: /memory/i }).closest('li')?.nextElementSibling).toContainElement(
            settingsLink,
        );
        expect(screen.getByText('Guest')).toBeInTheDocument();
        expect(screen.queryByText('Plus')).not.toBeInTheDocument();
        expect(screen.getByText('GU')).toBeInTheDocument();
    });

    it.each([
        ['/chat/', 'Chat'],
        ['/tasks/', 'Tasks'],
        ['/workflow/', 'Workflows'],
        ['/workspace-memory/', 'Memory'],
        ['/settings/provider/', 'Settings'],
    ])('highlights the active main menu item on %s', (pathname, label) => {
        renderSidebar(pathname);
        const activeLink = screen.getByRole('link', { name: label });
        expect(activeLink).toHaveAttribute('data-active', 'true');
        expect(activeLink).toHaveClass('!bg-blue-100/70', '!text-blue-700');
    });

    it('marks settings active on settings pages', () => {
        renderSidebar('/settings/provider');

        const settingsLink = screen.getByRole('link', { name: /settings/i });
        expect(settingsLink).toHaveAttribute('data-active', 'true');
    });

    it('marks chat active when on chat page', () => {
        renderSidebar('/chat');

        const chatLink = screen.getByRole('link', { name: /chat/i });
        expect(chatLink).toHaveAttribute('data-active', 'true');
    });
});
