const rowWidth = 512;
const indexInterval = 128;

export interface PreviewTextBlock {
    text: string;
    firstRow: number;
    rowCount: number;
    checkpoints: { offset: number; line: number }[];
    continuations: Set<number>;
}

export interface PreviewText {
    blocks: PreviewTextBlock[];
    rowCount: number;
    tail: string;
    line: number;
    continued: boolean;
    targetRow?: number;
}

export const emptyPreviewText: PreviewText = { blocks: [], rowCount: 0, tail: '', line: 1, continued: false };

// Index bounded visual rows while retaining a partial row across transport chunks.
export function appendPreviewText(
    previous: PreviewText,
    chunk: string,
    done: boolean,
    targetLine?: number,
    onRow?: (text: string, row: number, continued: boolean) => void,
): PreviewText {
    const input = previous.tail + chunk;
    const rows: string[] = [];
    const checkpoints: PreviewTextBlock['checkpoints'] = [];
    const continuations = new Set<number>();
    let line = previous.line;
    let continued = previous.continued;
    let targetRow = previous.targetRow;
    let rowOffset = 0;
    let start = 0;
    let newline = input.indexOf('\n');

    while (start <= input.length) {
        const lineEnd = newline < 0 ? input.length : input[newline - 1] === '\r' ? newline - 1 : newline;
        let end = Math.min(start + rowWidth, lineEnd);
        if (newline < 0 && !done && (end === input.length || (end === input.length - 1 && input.endsWith('\r')))) break;
        if (end < lineEnd && /[\uD800-\uDBFF]/.test(input.charAt(end - 1))) end--;
        if (targetRow === undefined && line === targetLine) targetRow = previous.rowCount + rows.length;

        const row = input.slice(start, end);
        onRow?.(row, previous.rowCount + rows.length, continued);
        if (rows.length % indexInterval === 0) checkpoints.push({ offset: rowOffset, line: line });
        if (continued) continuations.add(rows.length);
        rows.push(row);
        rowOffset += row.length + 1;
        start = end;
        if (newline >= 0 && start === lineEnd) {
            line++;
            continued = false;
            start = newline + 1;
            newline = input.indexOf('\n', start);
        } else if (start === input.length) {
            start++;
        } else {
            continued = true;
        }
    }

    const block = {
        text: rows.join('\n'),
        firstRow: previous.rowCount,
        rowCount: rows.length,
        checkpoints: checkpoints,
        continuations: continuations,
    };
    return {
        blocks: rows.length ? [...previous.blocks, block] : previous.blocks,
        rowCount: previous.rowCount + rows.length,
        tail: input.slice(start),
        line: line,
        continued: continued,
        targetRow: targetRow,
    };
}

// Look up only the rows near the viewport, even when the file contains millions of short lines.
export function getPreviewRows(blocks: PreviewTextBlock[], from: number, to: number) {
    const rows: { text: string; line?: number }[] = [];
    for (const block of blocks) {
        const start = Math.max(0, from - block.firstRow);
        const end = Math.min(to - block.firstRow, block.rowCount);
        if (start >= end) continue;
        let row = Math.floor(start / indexInterval) * indexInterval;
        let { offset, line } = block.checkpoints[row / indexInterval];
        while (row < end) {
            const delimiter = block.text.indexOf('\n', offset);
            if (row >= start) {
                rows.push({
                    text: block.text.slice(offset, delimiter < 0 ? block.text.length : delimiter),
                    line: block.continuations.has(row) ? undefined : line,
                });
            }
            offset = delimiter + 1;
            row++;
            if (!block.continuations.has(row)) line++;
        }
    }
    return rows;
}
