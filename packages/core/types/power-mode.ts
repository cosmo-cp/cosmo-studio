import { z } from 'zod';

const axis = z.partialRecord(z.enum(['0', '1', '2', '3']), z.number().positive().max(100)).refine((sizes) => {
    const values = Object.values(sizes);
    return (
        Math.abs(
            values.reduce((sum, value) => {
                return sum + value;
            }, 0) - 100,
        ) < 0.1
    );
});

export const powerModeLayoutSchema = z
    .strictObject({
        version: z.literal(1),
        panels: z
            .array(z.strictObject({ id: z.uuid(), chatId: z.uuid().nullable() }))
            .min(1)
            .max(4),
        preset: z.enum(['horizontal', 'vertical', 'grid']),
        activeId: z.uuid(),
        geometry: z
            .strictObject({
                columns: axis,
                rows: axis,
                columnRows: z.partialRecord(z.enum(['0', '1']), axis).optional(),
            })
            .optional(),
    })
    .superRefine(({ panels, activeId, preset, geometry }, context) => {
        const ids = new Set(
            panels.map((panel) => {
                return panel.id;
            }),
        );
        const chatIds = panels.flatMap((panel) => {
            return panel.chatId ? [panel.chatId] : [];
        });
        if (ids.size !== panels.length || !ids.has(activeId) || new Set(chatIds).size !== chatIds.length) {
            context.addIssue({ code: 'custom', message: 'Invalid panel references' });
        }
        if (!geometry) return;
        const columns = preset === 'vertical' ? 1 : preset === 'grid' ? Math.min(2, panels.length) : panels.length;
        const rows = Math.ceil(panels.length / columns);
        const invalidColumnRows =
            geometry.columnRows &&
            (preset !== 'grid' ||
                Object.entries(geometry.columnRows).some(([index, sizes]) => {
                    const column = Number(index);
                    const count = Math.ceil((panels.length - column) / columns);
                    return column >= columns || count < 2 || !matchesTracks(sizes, count);
                }));
        if (invalidColumnRows || !matchesTracks(geometry.columns, columns) || !matchesTracks(geometry.rows, rows)) {
            context.addIssue({ code: 'custom', message: 'Invalid layout dimensions' });
        }
    });

// Match geometry to the current preset and panel count.
function matchesTracks(axis: Record<string, number>, count: number) {
    return (
        Object.keys(axis).length === count &&
        Array.from({ length: count }, (_, index) => {
            return Object.hasOwn(axis, String(index));
        }).every(Boolean)
    );
}

export type PowerModeLayout = z.infer<typeof powerModeLayoutSchema>;

export type StoredPowerModeLayout = { layout: PowerModeLayout; revision: number };
export const powerModeLayoutRequestSchema = z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('get') }),
    z.strictObject({
        action: z.literal('save'),
        layout: powerModeLayoutSchema,
        revision: z.int().min(0).max(2_147_483_646),
    }),
]);
export type PowerModeLayoutRequest = z.infer<typeof powerModeLayoutRequestSchema>;
export type PowerModeLayoutResult =
    | { status: 'loaded'; profile: string; stored: StoredPowerModeLayout | null }
    | { status: 'saved'; revision: number }
    | { status: 'conflict'; stored: StoredPowerModeLayout | null }
    | { status: 'error' };
