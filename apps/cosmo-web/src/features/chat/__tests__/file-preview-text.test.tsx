import { describe, expect, it } from 'vitest';
import { appendPreviewText, emptyPreviewText, getPreviewRows } from '../file-preview-text';

describe('file preview text', () => {
    it('handles chunk boundaries, CRLF, and line fragments after long lines', () => {
        const line = 'a'.repeat(512);
        const first = appendPreviewText(emptyPreviewText, `${line}\r`, false, 3);
        expect(first.rowCount).toBe(0);
        const second = appendPreviewText(first, `\n${'b'.repeat(511)}🌟c\nlast`, false, 3);
        const complete = appendPreviewText(second, ' line\n', true, 3);
        expect(complete.targetRow).toBe(3);
        expect(getPreviewRows(complete.blocks, 0, 5)).toEqual([
            { text: line, line: 1 },
            { text: 'b'.repeat(511), line: 2 },
            { text: '🌟c', line: undefined },
            { text: 'last line', line: 3 },
            { text: '', line: 4 },
        ]);
    });

    it('retrieves rows across sparse index and chunk boundaries', () => {
        const lines = Array.from({ length: 259 }, (_, index) => {
            return { text: `Line ${index}`, line: index + 1 };
        });
        const text = lines.map(({ text }) => {
            return text;
        });
        const first = appendPreviewText(emptyPreviewText, `${text.slice(0, 130).join('\n')}\n`, false);
        const complete = appendPreviewText(first, text.slice(130).join('\n'), true);
        expect(getPreviewRows(complete.blocks, 127, 132)).toEqual(lines.slice(127, 132));
        expect(getPreviewRows(complete.blocks, 256, 260)).toEqual(lines.slice(256));
    });

    it('carries line numbers when a chunk ends inside a wrapped line', () => {
        const content = `${'\n'.repeat(127)}${'a'.repeat(513)}`;
        const first = appendPreviewText(emptyPreviewText, content, false);
        const complete = appendPreviewText(first, `${'b'.repeat(512)}\nlast`, true);
        expect(
            getPreviewRows(complete.blocks, 126, 132).map(({ line }) => {
                return line;
            }),
        ).toEqual([127, 128, undefined, undefined, 129]);
    });
});
