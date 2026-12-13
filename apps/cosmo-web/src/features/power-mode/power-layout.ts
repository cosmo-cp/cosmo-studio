import type { PowerModeLayout as PowerLayout } from 'core/types/power-mode';

export const PANEL_LIMIT = 4;
export const PANEL_WIDTH = 360;
export const PANEL_HEIGHT = 320;
export const PRESETS = ['horizontal', 'vertical', 'grid'] as const;

export type Preset = (typeof PRESETS)[number];
export type { PowerModeLayout as PowerLayout } from 'core/types/power-mode';

// Generate a stable identity for the slot, independent of its conversation.
export function newPanel(chatId: string | null = null): PowerLayout['panels'][number] {
    return { id: crypto.randomUUID(), chatId: chatId };
}

// Compute the number of resizable rows and columns for a preset.
export function getTracks(preset: Preset, count: number) {
    const columns = preset === 'vertical' ? 1 : preset === 'grid' ? Math.min(2, count) : count;
    return { columns: columns, rows: Math.ceil(count / columns) };
}

// Focus the launching conversation or make room for it in a full layout.
export function launchLayout(saved: PowerLayout | null, chatId: string | null): PowerLayout {
    if (!saved) {
        const panel = newPanel(chatId);
        return { version: 1, panels: [panel], activeId: panel.id, preset: 'horizontal' };
    }
    if (!chatId) return saved;
    const existing = saved.panels.find((panel) => {
        return panel.chatId === chatId;
    });
    if (existing) return saved.activeId === existing.id ? saved : { ...saved, activeId: existing.id };
    const target =
        saved.panels.find((panel) => {
            return !panel.chatId;
        }) ??
        (saved.panels.length === PANEL_LIMIT
            ? saved.panels.find(({ id }) => {
                  return id === saved.activeId;
              })
            : undefined);
    if (target) {
        return {
            ...saved,
            activeId: target.id,
            panels: saved.panels.map((panel) => {
                return panel.id === target.id ? { ...panel, chatId: chatId } : panel;
            }),
        };
    }
    const panel = newPanel(chatId);
    return { ...saved, activeId: panel.id, panels: [...saved.panels, panel], geometry: undefined };
}
