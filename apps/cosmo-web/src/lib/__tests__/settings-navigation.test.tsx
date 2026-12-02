import {
    getDefaultSettingsChildHref,
    getDefaultSettingsHref,
    getVisibleSettingsSections,
    settingsSections,
    workspaceSettingsSections,
} from '@/lib/settings-navigation';
import { describe, expect, it } from 'vitest';

describe('settings navigation', () => {
    it('hides sections that opt out of the settings UI', () => {
        expect(
            getVisibleSettingsSections().map((section) => {
                return section.slug;
            }),
        ).toEqual(['provider', 'persona', 'command', 'mcp-server', 'agents', 'workspaces', 'guardrails', 'skills']);
        expect(
            settingsSections.find((section) => {
                return section.slug === 'web-search';
            })?.hidden,
        ).toBe(true);
    });

    it('uses the first visible settings section as the default destination', () => {
        expect(getDefaultSettingsHref()).toBe('/settings/provider');
        expect(getDefaultSettingsChildHref()).toBe('/settings/provider');
    });

    it('defines workspace settings sections without models', () => {
        const slugs = workspaceSettingsSections.map((section) => {
            return section.slug;
        });
        expect(slugs).toEqual([
            'provider',
            'workspaces',
            'agents',
            'command',
            'mcp-server',
            'persona',
            'skills',
            'guardrails',
        ]);
        expect(slugs).not.toContain('models');
        expect(slugs).not.toContain('general');
        expect(slugs).not.toContain('projects');
    });
});
