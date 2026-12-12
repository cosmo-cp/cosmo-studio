import type { PowerModeLayout as PowerLayout } from 'core/types/power-mode';

export const PANEL_LIMIT = 4;
export const PANEL_WIDTH = 360;
export const PANEL_HEIGHT = 320;
export const LAYOUT_KEY = 'cosmo:desktop:power-mode:v1';
export const PRESETS = ['horizontal', 'vertical', 'grid'] as const;

export type Preset = (typeof PRESETS)[number];
export type Panel = { id: string; chatId: string | null };
export type { PowerModeLayout as PowerLayout } from 'core/types/power-mode';

// Generate a stable identity for the slot, independent of its conversation.
export function newPanel(chatId: string | null = null): Panel {
    return { id: crypto.randomUUID(), chatId: chatId };
}

// Compute the number of resizable rows and columns for a preset.
export function getTracks(preset: Preset, count: number) {
    const columns = preset === 'vertical' ? 1 : preset === 'grid' ? Math.min(2, count) : count;
    return { columns: columns, rows: Math.ceil(count / columns) };
}

// Validate track percentages and discard geometry that no longer matches its topology.
function readAxis(value: unknown, count: number): Record<string, number> | undefined {
    if (!value || typeof value !== 'object') return;
    const axis = Object.fromEntries(
        Array.from({ length: count }, (_, index) => {
            return [String(index), (value as Record<string, unknown>)[String(index)]];
        }),
    );
    const sizes = Object.values(axis);
    if (
        !sizes.every((size) => {
            return typeof size === 'number' && Number.isFinite(size) && size > 0 && size <= 100;
        })
    )
        return;
    if (
        Math.abs(
            (sizes as number[]).reduce((sum, size) => {
                return sum + size;
            }, 0) - 100,
        ) > 0.1
    )
        return;
    return axis as Record<string, number>;
}

// Recover valid slots even when preferences contain duplicate or malformed entries.
export function readLayout(raw: string | null): PowerLayout | null {
    try {
        if (!raw) return null;
        const value = JSON.parse(raw);
        if (value?.version !== 1 || !Array.isArray(value.panels)) return null;
        const panels: Panel[] = [];
        for (const panel of value.panels.slice(0, PANEL_LIMIT)) {
            if (typeof panel?.id !== 'string' || !/^[\w-]{1,64}$/.test(panel.id)) continue;
            if (
                panels.some(({ id }) => {
                    return id === panel.id;
                })
            )
                continue;
            const chatId =
                typeof panel.chatId === 'string' &&
                panel.chatId.length <= 64 &&
                !panels.some((entry) => {
                    return entry.chatId === panel.chatId;
                })
                    ? panel.chatId
                    : null;
            panels.push({ id: panel.id, chatId: chatId });
        }
        if (!panels.length) return null;
        const preset: Preset = PRESETS.includes(value.preset) ? value.preset : 'horizontal';
        const { columns, rows } = getTracks(preset, panels.length);
        const columnSizes = readAxis(value.geometry?.columns, columns);
        const rowSizes = readAxis(value.geometry?.rows, rows);
        const columnRows =
            preset === 'grid'
                ? Object.fromEntries(
                      Array.from({ length: columns }, (_, index) => {
                          const count = Math.ceil((panels.length - index) / columns);
                          return [
                              index,
                              count > 1 ? readAxis(value.geometry?.columnRows?.[index], count) : undefined,
                          ] as const;
                      }).filter(([, sizes]) => {
                          return sizes !== undefined;
                      }),
                  )
                : undefined;
        const geometry =
            columnSizes && rowSizes
                ? {
                      columns: columnSizes,
                      rows: rowSizes,
                      ...(columnRows && Object.keys(columnRows).length ? { columnRows: columnRows } : {}),
                  }
                : undefined;
        return {
            version: 1,
            panels: panels,
            preset: preset,
            activeId: panels.some(({ id }) => {
                return id === value.activeId;
            })
                ? value.activeId
                : panels[0].id,
            geometry: geometry,
        };
    } catch {
        return null;
    }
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
