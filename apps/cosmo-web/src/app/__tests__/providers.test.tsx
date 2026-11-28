import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Providers } from '../providers';

const { themeProviderMock, storeProviderMock, uiFeedbackHostMock } = vi.hoisted(() => {
    return {
        themeProviderMock: vi.fn(({ children }: { children: ReactNode }) => {
            return <div data-testid="theme-provider">{children}</div>;
        }),
        storeProviderMock: vi.fn(({ children }: { children: ReactNode }) => {
            return <section data-testid="store-provider">{children}</section>;
        }),
        uiFeedbackHostMock: vi.fn(() => {
            return <div data-testid="ui-feedback-host" />;
        }),
    };
});

vi.mock('next-themes', () => {
    return {
        ThemeProvider: themeProviderMock,
    };
});

vi.mock('@/app/store-provider', () => {
    return {
        StoreProvider: storeProviderMock,
    };
});

vi.mock('@/components/ui-feedback-host', () => {
    return {
        UiFeedbackHost: uiFeedbackHostMock,
    };
});

describe('Providers', () => {
    it('wraps children with the store and theme providers in the expected order', () => {
        render(
            <Providers>
                <span data-testid="child">child</span>
            </Providers>,
        );

        expect(storeProviderMock).toHaveBeenCalledTimes(1);
        expect(themeProviderMock).toHaveBeenCalledTimes(1);
        expect(themeProviderMock.mock.calls[0][0]).toMatchObject({
            attribute: 'class',
            defaultTheme: 'system',
            enableSystem: true,
            disableTransitionOnChange: true,
        });
        expect(screen.getByTestId('store-provider')).toContainElement(screen.getByTestId('theme-provider'));
        expect(screen.getByTestId('theme-provider')).toContainElement(screen.getByTestId('ui-feedback-host'));
        expect(screen.getByTestId('theme-provider')).toContainElement(screen.getByTestId('child'));
    });

    it('provides tooltip context to application content', () => {
        render(
            <Providers>
                <Tooltip>
                    <TooltipTrigger>Chat action</TooltipTrigger>
                    <TooltipContent>Action help</TooltipContent>
                </Tooltip>
            </Providers>,
        );

        expect(screen.getByRole('button', { name: 'Chat action' })).toBeInTheDocument();
    });
});
