'use client';

import { DockviewReact, type DockviewApi, type IDockviewPanelProps } from 'dockview-react';
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { fromDockview, toDockview } from './dockview-layout';
import { PANEL_HEIGHT, PANEL_WIDTH, getTracks, type PowerLayout } from './power-layout';
import 'dockview-react/dist/styles/dockview.css';
import './power-dockview.css';

const PanelContents = createContext<ReadonlyMap<string, ReactNode>>(new Map());

// Render Cosmo's existing panel content inside the registered Dockview group.
function ConversationSlot({ api }: IDockviewPanelProps) {
    return useContext(PanelContents).get(api.id) ?? null;
}

const COMPONENTS = { conversation: ConversationSlot };

interface PowerDockviewProps {
    layout: PowerLayout;
    maximized: string | null;
    panels: ReadonlyMap<string, ReactNode>;
    onGeometryChange: (geometry: NonNullable<PowerLayout['geometry']>) => void;
}

// Use a single Dockview instance for geometry, panel mounting and maximization.
export function PowerDockview({ layout, maximized, panels, onGeometryChange }: PowerDockviewProps) {
    const container = useRef<HTMLDivElement>(null);
    const [api, setApi] = useState<DockviewApi | null>(null);
    const applied = useRef<{ structure: string; geometry: string } | null>(null);
    const latest = useRef({ layout: layout, maximized: maximized, onGeometryChange: onGeometryChange });
    useLayoutEffect(() => {
        latest.current = { layout: layout, maximized: maximized, onGeometryChange: onGeometryChange };
    }, [layout, maximized, onGeometryChange]);

    useLayoutEffect(() => {
        const element = container.current;
        if (!api || !element) return;
        const signature = JSON.stringify([
            layout.preset,
            layout.panels.map(({ id }) => {
                return id;
            }),
        ]);
        const geometry = JSON.stringify(layout.geometry) ?? '';
        if (signature !== applied.current?.structure || geometry !== applied.current?.geometry) {
            const { columns, rows } = getTracks(layout.preset, layout.panels.length);
            const width = Math.max(element.clientWidth, columns * PANEL_WIDTH);
            const height = Math.max(element.clientHeight, rows * PANEL_HEIGHT);
            api.fromJSON(toDockview(layout, width, height), { reuseExistingPanels: true });
            applied.current = { structure: signature, geometry: geometry };
        }
        const panel = maximized ? api.getPanel(maximized) : undefined;
        if (panel && !panel.api.isMaximized()) api.maximizeGroup(panel);
        if (!panel && api.hasMaximizedGroup()) api.exitMaximizedGroup();
    }, [api, layout, maximized]);

    useLayoutEffect(() => {
        const element = container.current;
        if (!api || !element) return;
        const decorate = () => {
            for (const sash of element.querySelectorAll<HTMLElement>('.dv-sash')) {
                const columns = !!sash.closest('.dv-split-view-container')?.classList.contains('dv-horizontal');
                sash.setAttribute('role', 'separator');
                sash.setAttribute('aria-orientation', columns ? 'vertical' : 'horizontal');
                sash.setAttribute('aria-label', columns ? 'Resize chat columns' : 'Resize chat rows');
                sash.tabIndex = 0;
            }
        };
        const subscription = api.onDidLayoutChange(decorate);
        let resizing = false;
        const beginResize = (event: PointerEvent) => {
            resizing = event.target instanceof HTMLElement && event.target.classList.contains('dv-sash');
        };
        const finishResize = () => {
            if (!resizing) return;
            resizing = false;
            const current = latest.current;
            if (current.maximized) return;
            const geometry = fromDockview(api.toJSON(), current.layout);
            if (geometry && JSON.stringify(geometry) !== JSON.stringify(current.layout.geometry)) {
                if (applied.current) applied.current.geometry = JSON.stringify(geometry);
                current.onGeometryChange(geometry);
            }
        };
        // Route keyboard movement through the same Dockview sash handler as pointer dragging.
        const resizeWithKeyboard = (event: KeyboardEvent) => {
            const sash = event.target;
            if (!(sash instanceof HTMLElement) || !sash.classList.contains('dv-sash')) return;
            const columns = sash.getAttribute('aria-orientation') === 'vertical';
            const step =
                event.key === (columns ? 'ArrowRight' : 'ArrowDown')
                    ? 16
                    : event.key === (columns ? 'ArrowLeft' : 'ArrowUp')
                      ? -16
                      : 0;
            if (!step) return;
            event.preventDefault();
            const rect = sash.getBoundingClientRect();
            const clientX = rect.left + rect.width / 2;
            const clientY = rect.top + rect.height / 2;
            sash.dispatchEvent(new PointerEvent('pointerdown', { clientX: clientX, clientY: clientY, bubbles: true }));
            document.dispatchEvent(
                new PointerEvent('pointermove', {
                    clientX: clientX + (columns ? step : 0),
                    clientY: clientY + (columns ? 0 : step),
                }),
            );
            document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        };
        element.addEventListener('keydown', resizeWithKeyboard);
        element.addEventListener('pointerdown', beginResize);
        window.addEventListener('pointerup', finishResize);
        window.addEventListener('pointercancel', finishResize);
        decorate();
        return () => {
            element.removeEventListener('keydown', resizeWithKeyboard);
            element.removeEventListener('pointerdown', beginResize);
            window.removeEventListener('pointerup', finishResize);
            window.removeEventListener('pointercancel', finishResize);
            subscription.dispose();
        };
    }, [api]);

    return (
        <div ref={container} className="power-dockview h-full w-full">
            <PanelContents.Provider value={panels}>
                <DockviewReact
                    components={COMPONENTS}
                    disableDnd
                    hideBorders
                    onReady={({ api }) => {
                        return setApi(api);
                    }}
                />
            </PanelContents.Provider>
        </div>
    );
}
