/** Lists Personalization destinations and marks the current page. Next handles navigation. */
'use client';

import { cn } from '@/lib/utils';
import { Bell, CircleUserRound, Keyboard, Palette } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const sections = [
    { title: 'Appearance', slug: 'appearance', icon: Palette },
    { title: 'Notifications', slug: 'notifications', icon: Bell },
    { title: 'Keyboard', slug: 'keyboard', icon: Keyboard },
    { title: 'Profile', slug: 'profile', icon: CircleUserRound },
];

/** Render shared section links for the Personalization layout. */
export function PersonalizationSidebar() {
    const pathname = usePathname().replace(/\/$/, '');
    return (
        <aside
            aria-label="Personalization navigation"
            className="w-full shrink-0 overflow-auto border-b sm:h-full sm:w-56 sm:border-r sm:border-b-0 border-border bg-background/50"
        >
            <div className="hidden sm:block px-5 pt-6 pb-3">
                <h2 className="text-xl font-bold tracking-tight">Personalization</h2>
            </div>
            <nav className="flex w-max px-3 py-2 sm:block sm:w-auto sm:space-y-1">
                {sections.map(
                    /** Mark the index as Appearance so screen readers announce the displayed section. */
                    ({ title, slug, icon: Icon }) => {
                        const href = `/personalization/${slug}`;
                        const active = pathname === href || (slug === 'appearance' && pathname === '/personalization');
                        return (
                            <Link
                                key={slug}
                                href={href}
                                aria-current={active ? 'page' : undefined}
                                className={cn(
                                    'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                                    active
                                        ? 'bg-blue-100/70 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                                        : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground',
                                )}
                            >
                                <Icon className="size-4 shrink-0" />
                                <span>{title}</span>
                            </Link>
                        );
                    },
                )}
            </nav>
        </aside>
    );
}
