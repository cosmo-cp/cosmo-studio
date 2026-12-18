'use client';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { KeyboardEvent, ReactNode } from 'react';

interface HistoryPanelItemProps {
    children: ReactNode;
    className?: string;
    selected?: boolean;
    disabled?: boolean;
    disabledReason?: string;
    onSelect: () => void;
}

// Centralize keyboard and selected-state behavior so every history row behaves the same way.
export function HistoryPanelItem({
    children,
    className,
    selected = false,
    disabled: unavailable,
    disabledReason,
    onSelect,
}: HistoryPanelItemProps) {
    const disabled = unavailable || Boolean(disabledReason);
    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') {
            return;
        }

        event.preventDefault();
        onSelect();
    };

    const row = (
        <div
            className={cn(
                'group rounded-lg p-2.5 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring cursor-pointer select-none',
                selected
                    ? 'bg-blue-100/70 text-blue-900 dark:bg-sky-950/40 dark:text-sky-100 font-medium'
                    : 'text-foreground',
                disabled && 'cursor-not-allowed text-muted-foreground hover:bg-transparent',
                className,
            )}
            data-active={selected}
            aria-disabled={disabled || undefined}
            onClick={disabled ? undefined : onSelect}
            onKeyDown={disabled ? undefined : handleKeyDown}
            role="button"
            tabIndex={disabled && !disabledReason ? -1 : 0}
        >
            {children}
        </div>
    );
    if (!disabledReason) return row;
    return (
        <Tooltip>
            <TooltipTrigger asChild>{row}</TooltipTrigger>
            <TooltipContent>{disabledReason}</TooltipContent>
        </Tooltip>
    );
}
