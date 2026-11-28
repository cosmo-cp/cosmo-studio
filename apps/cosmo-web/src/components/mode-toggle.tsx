'use client';

import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import * as React from 'react';
import { useEffect } from 'react';

interface ModeToggleProps {
    onResolvedThemeChange?: (theme: string | undefined) => void;
}

export function ModeToggle({ onResolvedThemeChange }: ModeToggleProps) {
    const { setTheme, resolvedTheme } = useTheme();

    useEffect(() => {
        onResolvedThemeChange?.(resolvedTheme);
    }, [resolvedTheme, onResolvedThemeChange]);

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon">
                    <Sun className="h-[1.2rem] w-[1.2rem] scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90" />
                    <Moon className="absolute h-[1.2rem] w-[1.2rem] scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0" />
                    <span className="sr-only">Toggle theme</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                <DropdownMenuItem
                    onClick={() => {
                        return setTheme('light');
                    }}
                >
                    Light
                </DropdownMenuItem>
                <DropdownMenuItem
                    onClick={() => {
                        return setTheme('dark');
                    }}
                >
                    Dark
                </DropdownMenuItem>
                <DropdownMenuItem
                    onClick={() => {
                        return setTheme('system');
                    }}
                >
                    System
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
