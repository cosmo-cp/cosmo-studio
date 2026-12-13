import { Orientation, type SerializedDockview } from 'dockview-react';
import { getTracks, PANEL_HEIGHT, PANEL_WIDTH, type PowerLayout } from './power-layout';

type GridNode = SerializedDockview['grid']['root'];
type Geometry = NonNullable<PowerLayout['geometry']>;

// Construct a Dockview document from validated panel IDs and sizing preferences.
export function toDockview(layout: PowerLayout, width: number, height: number): SerializedDockview {
    const { columns, rows } = getTracks(layout.preset, layout.panels.length);
    const { geometry } = layout;
    const columnSizes: Record<string, number | undefined> = geometry?.columns ?? {};
    const rowSizes: Record<string, number | undefined> = geometry?.rows ?? {};
    const columnRows: Record<string, Record<string, number | undefined> | undefined> = geometry?.columnRows ?? {};
    const leaf = (id: string, size: number): GridNode => {
        return {
            type: 'leaf',
            size: size,
            data: { id: id, views: [id], activeView: id, hideHeader: true },
        };
    };
    const vertical = layout.preset === 'vertical';
    const children = Array.from({ length: vertical ? rows : columns }, (_, index): GridNode => {
        if (vertical) {
            return leaf(layout.panels[index].id, (height * (rowSizes[index] ?? 100 / rows)) / 100);
        }
        const columnWidth = (width * (columnSizes[index] ?? 100 / columns)) / 100;
        const slots = layout.panels.filter((_panel, slot) => {
            return slot % columns === index;
        });
        if (slots.length === 1) return leaf(slots[0].id, columnWidth);
        const saved = columnRows[index] ?? rowSizes;
        return {
            type: 'branch',
            size: columnWidth,
            data: slots.map(({ id }, row) => {
                return leaf(id, (height * (saved[row] ?? 100 / slots.length)) / 100);
            }),
        };
    });
    return {
        grid: {
            root: { type: 'branch', data: children, size: vertical ? width : height },
            orientation: vertical ? Orientation.VERTICAL : Orientation.HORIZONTAL,
            width: width,
            height: height,
        },
        panels: Object.fromEntries(
            layout.panels.map(({ id }) => {
                return [
                    id,
                    {
                        id: id,
                        contentComponent: 'conversation',
                        renderer: 'always',
                        minimumWidth: PANEL_WIDTH,
                        minimumHeight: PANEL_HEIGHT,
                    },
                ];
            }),
        ),
        activeGroup: layout.activeId,
    };
}

// Convert Dockview's pixel sizes to percentages independent of the window.
function percentages(nodes: GridNode[]): Record<string, number> | undefined {
    const sizes = nodes.map(({ size }) => {
        return size ?? 0;
    });
    const sum = sizes.reduce((total, size) => {
        return total + size;
    }, 0);
    if (
        !sizes.length ||
        sizes.some((size) => {
            return size <= 0;
        }) ||
        !Number.isFinite(sum)
    )
        return;
    return Object.fromEntries(
        sizes.map((size, index) => {
            return [index, Math.round((size / sum) * 10000) / 100];
        }),
    );
}

// Read geometry from Dockview without sending its component configuration over IPC.
export function fromDockview(snapshot: SerializedDockview, layout: PowerLayout): Geometry | undefined {
    const root = snapshot.grid.root;
    if (!Array.isArray(root.data)) return;
    const main = percentages(root.data);
    if (!main) return;
    if (layout.preset === 'vertical') return { columns: { 0: 100 }, rows: main };
    const columnRows = Object.fromEntries(
        root.data.flatMap((column, index) => {
            if (!Array.isArray(column.data)) return [];
            const sizes = percentages(column.data);
            return sizes ? [[index, sizes]] : [];
        }),
    );
    return {
        columns: main,
        rows: columnRows[0] ?? { 0: 100 },
        ...(Object.keys(columnRows).length ? { columnRows: columnRows } : {}),
    };
}
