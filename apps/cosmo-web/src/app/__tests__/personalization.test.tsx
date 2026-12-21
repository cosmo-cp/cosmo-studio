/** Checks renderer navigation and preferences with isolated router and theme state. */
import { PersonalizationSidebar } from '@/components/personalization-sidebar';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AppearancePage from '../(main)/personalization/appearance/page';
import KeyboardPage from '../(main)/personalization/keyboard/page';
import PersonalizationPage from '../(main)/personalization/page';

const setTheme = vi.fn();
/** Isolate theme selection from browser storage. */
vi.mock('next-themes', () => {
    return {
        /** Expose a system theme and capture updates. */
        useTheme: () => {
            return { theme: 'system', setTheme: setTheme };
        },
    };
});
/** Simulate opening the index without a redirect. */
vi.mock('next/navigation', () => {
    return {
        /** Supply the index path to the sidebar. */
        usePathname: () => {
            return '/personalization/';
        },
    };
});

/** Exercise the static Personalization pages. */
describe('Personalization', () => {
    /** Check remaining destinations and the index highlight. */
    it('links to each page and identifies the current page', () => {
        render(<PersonalizationSidebar />);
        expect(screen.getByRole('navigation').textContent).toBe('AppearanceNotificationsKeyboardProfile');
        for (const [name, slug] of [
            ['Appearance', 'appearance'],
            ['Notifications', 'notifications'],
            ['Keyboard', 'keyboard'],
            ['Profile', 'profile'],
        ]) {
            expect(screen.getByRole('link', { name: name })).toHaveAttribute('href', `/personalization/${slug}`);
        }
        expect(screen.getByRole('link', { name: 'Appearance' })).toHaveAttribute('aria-current', 'page');
    });
    /** Verify dark mode reaches the theme provider. */
    it('changes the theme from the appearance page', () => {
        render(<AppearancePage />);
        expect(screen.getByRole('button', { name: 'system' })).toHaveAttribute('aria-pressed', 'true');
        fireEvent.click(screen.getByRole('button', { name: 'dark' }));
        expect(setTheme).toHaveBeenCalledWith('dark');
    });
    /** Guard the default content and removal of General. */
    it('opens Appearance at the index without General', () => {
        render(
            <>
                <PersonalizationSidebar />
                <PersonalizationPage />
            </>,
        );
        expect(screen.getByRole('heading', { name: 'Appearance' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'General' })).not.toBeInTheDocument();
    });
    /** Keep shortcut hints visible without a dialog. */
    it('shows keyboard shortcuts directly on the page', () => {
        render(<KeyboardPage />);
        expect(screen.getByText('Toggle Sidebar')).toBeInTheDocument();
        expect(screen.getByText('Send message')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /view keyboard shortcuts/i })).not.toBeInTheDocument();
    });
});
