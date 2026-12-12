import { describe, expect, it } from 'vitest';
import { getTracks, launchLayout, newPanel, readLayout, type PowerLayout } from '../power-layout';

describe('Power Mode layout', () => {
    it('focuses an existing chat and fills a blank panel before adding a new one', () => {
        const chat = crypto.randomUUID();
        const first = launchLayout(null, chat);
        const blank = newPanel();
        const saved: PowerLayout = { ...first, panels: [...first.panels, blank], activeId: blank.id };
        expect(launchLayout(saved, chat).activeId).toBe(first.activeId);
        const newChat = crypto.randomUUID();
        const reopened = launchLayout(saved, newChat);
        expect(reopened.activeId).toBe(blank.id);
        expect(reopened.panels).toEqual([...first.panels, { ...blank, chatId: newChat }]);
        expect(launchLayout(first, newChat).panels).toHaveLength(2);
    });

    it('keeps the panel limit when launching a different chat into a full layout', () => {
        const panels = Array.from({ length: 4 }, () => {
            return newPanel(crypto.randomUUID());
        });
        const nextChat = crypto.randomUUID();
        const layout = launchLayout({ version: 1, panels: panels, activeId: panels[2].id, preset: 'grid' }, nextChat);
        expect(layout.panels).toEqual([panels[0], panels[1], { ...panels[2], chatId: nextChat }, panels[3]]);
        expect(getTracks('grid', 4)).toEqual({ columns: 2, rows: 2 });
    });

    it('recovers chat references while dropping corrupt geometry and duplicate panel IDs', () => {
        const chatId = crypto.randomUUID();
        const first = newPanel(chatId);
        const second = newPanel(chatId);
        const recovered = readLayout(
            JSON.stringify({
                version: 1,
                panels: [first, first, second, null],
                preset: 'horizontal',
                geometry: { columns: { 0: 1, 1: 1 }, rows: { 0: 100 } },
            }),
        );
        expect(recovered).toEqual({
            version: 1,
            panels: [first, { ...second, chatId: null }],
            activeId: first.id,
            preset: 'horizontal',
            geometry: undefined,
        });
        expect(readLayout('{invalid')).toBeNull();
    });
});
