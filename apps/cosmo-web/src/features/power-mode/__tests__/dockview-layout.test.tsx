import { powerModeLayoutSchema } from 'core/types/power-mode';
import { Orientation } from 'dockview-react';
import { describe, expect, it } from 'vitest';
import { fromDockview, toDockview } from '../dockview-layout';
import { newPanel, readLayout, type PowerLayout } from '../power-layout';

const panels = Array.from({ length: 4 }, () => {
    return newPanel();
});

// Arrange preset slots without attaching conversation data to Dockview.
function workspace(preset: PowerLayout['preset'], count: number): PowerLayout {
    return { version: 1, preset: preset, panels: panels.slice(0, count), activeId: panels[0].id };
}

describe('Power Mode Dockview layout', () => {
    it('uses one group per slot and restores percentages at a new window size', () => {
        const layout = {
            ...workspace('horizontal', 2),
            geometry: { columns: { 0: 60, 1: 40 }, rows: { 0: 100 } },
        };
        const snapshot = toDockview(layout, 1200, 800);
        expect(snapshot.grid.orientation).toBe(Orientation.HORIZONTAL);
        expect(snapshot.grid.root.data).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ size: 720, data: expect.objectContaining({ views: [panels[0].id] }) }),
                expect.objectContaining({ size: 480, data: expect.objectContaining({ views: [panels[1].id] }) }),
            ]),
        );
        expect(snapshot.activeGroup).toBe(panels[0].id);
        expect(fromDockview(snapshot, layout)).toEqual(layout.geometry);
    });

    it('round trips both column splits in a four-chat grid through the persisted schema', () => {
        const geometry = {
            columns: { 0: 50, 1: 50 },
            rows: { 0: 40, 1: 60 },
            columnRows: { 0: { 0: 40, 1: 60 }, 1: { 0: 60, 1: 40 } },
        };
        const layout = { ...workspace('grid', 4), geometry: geometry };
        const snapshot = toDockview(layout, 1200, 900);
        const persisted = { ...layout, geometry: fromDockview(snapshot, layout) };
        expect(powerModeLayoutSchema.parse(persisted)).toEqual(layout);
        expect(readLayout(JSON.stringify(persisted))).toEqual(layout);
        expect(snapshot.grid.root.data).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    type: 'branch',
                    data: expect.arrayContaining([
                        expect.objectContaining({
                            size: 360,
                            data: expect.objectContaining({ views: [panels[0].id] }),
                        }),
                        expect.objectContaining({
                            size: 540,
                            data: expect.objectContaining({ views: [panels[2].id] }),
                        }),
                    ]),
                }),
                expect.objectContaining({
                    type: 'branch',
                    data: expect.arrayContaining([
                        expect.objectContaining({
                            size: 540,
                            data: expect.objectContaining({ views: [panels[1].id] }),
                        }),
                        expect.objectContaining({
                            size: 360,
                            data: expect.objectContaining({ views: [panels[3].id] }),
                        }),
                    ]),
                }),
            ]),
        );
    });

    it('keeps a three-chat grid valid and validates stale geometry against the preset', () => {
        const layout = workspace('grid', 3);
        const geometry = fromDockview(toDockview(layout, 1000, 800), layout);
        expect(geometry?.columnRows).toEqual({ 0: { 0: 50, 1: 50 } });
        expect(powerModeLayoutSchema.safeParse({ ...layout, geometry: geometry }).success).toBe(true);
        expect(powerModeLayoutSchema.safeParse({ ...layout, preset: 'vertical', geometry: geometry }).success).toBe(
            false,
        );
        const stacked = workspace('vertical', 3);
        expect(toDockview(stacked, 1000, 1200).grid.orientation).toBe(Orientation.VERTICAL);
        expect(fromDockview(toDockview(stacked, 1000, 1200), stacked)?.rows).toEqual({
            0: 33.33,
            1: 33.33,
            2: 33.33,
        });
    });
});
