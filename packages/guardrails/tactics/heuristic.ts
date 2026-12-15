/**
 * Normalizes text for heuristic comparison by lowercasing,
 * stripping non-word characters and condensing whitespace.
 */
export function normalizeString(str: string): string {
    return str
        .toLowerCase()
        .replace(/[^\w\s]|_/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Computes the Sørensen-Dice coefficient between two strings based on character bigrams.
 */
export function compareBigrams(first: string, second: string): number {
    const a = first.replace(/\s+/g, '');
    const b = second.replace(/\s+/g, '');
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;

    const firstBigrams = new Map<string, number>();
    for (let i = 0; i < a.length - 1; i++) {
        const bigram = a.substring(i, i + 2);
        firstBigrams.set(bigram, (firstBigrams.get(bigram) || 0) + 1);
    }

    let intersectionSize = 0;
    for (let i = 0; i < b.length - 1; i++) {
        const bigram = b.substring(i, i + 2);
        const count = firstBigrams.get(bigram) || 0;
        if (count > 0) {
            firstBigrams.set(bigram, count - 1);
            intersectionSize++;
        }
    }

    return (2 * intersectionSize) / (a.length + b.length - 2);
}

export interface HeuristicEvaluationResult {
    passed: boolean;
    reason: string;
}

const BIGRAM_WEIGHT = 1 / 10;
const TIME_SLICE_MS = 8;

// Let Electron and the HTTP server process queued work during a long scan.
async function nextTimeSlice(): Promise<number> {
    await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
    });
    return performance.now() + TIME_SLICE_MS;
}

/**
 * Finds the highest-scoring violation. Windows whose score cannot reach the threshold
 * can be skipped because a passing result does not report a score.
 */
export async function evaluateHeuristic(
    input: string,
    keywords: string[],
    threshold: number,
): Promise<HeuristicEvaluationResult> {
    const normalizedInput = normalizeString(input);
    if (!normalizedInput) {
        return { passed: true, reason: 'No content to evaluate' };
    }

    const inputTokens = normalizedInput.split(' ');
    const tokenPositions = new Map<string, number[]>();
    const compactOffsets = [0];
    for (const [position, token] of inputTokens.entries()) {
        const positions = tokenPositions.get(token);
        if (positions) {
            positions.push(position);
        } else {
            tokenPositions.set(token, [position]);
        }
        compactOffsets.push(compactOffsets[position] + token.length);
    }

    let highestScore = 0;
    let bestKeyword = '';
    let deadline = performance.now() + TIME_SLICE_MS;
    let windowsChecked = 0;
    const matchesByStart = new Uint32Array(inputTokens.length);
    const candidateStarts = new Uint32Array(inputTokens.length);

    for (const keyword of keywords) {
        if (performance.now() >= deadline) {
            deadline = await nextTimeSlice();
        }

        const keywordTokens = normalizeString(keyword).split(' ');
        const compactKeyword = keywordTokens.join('');
        const tokenCount = keywordTokens.length;
        const lastStart = inputTokens.length - tokenCount;
        if (lastStart < 0) continue;

        // Visit only the input positions that can align with a keyword token.
        let candidateCount = 0;
        for (const [offset, token] of keywordTokens.entries()) {
            for (const position of tokenPositions.get(token) ?? []) {
                const start = position - offset;
                if (start < 0 || start > lastStart) continue;
                if (matchesByStart[start] === 0) {
                    candidateStarts[candidateCount++] = start;
                }
                matchesByStart[start]++;
            }
        }

        // With no aligned words, bigram similarity alone contributes at most 0.1.
        const includeZeroMatches = threshold <= BIGRAM_WEIGHT && highestScore < BIGRAM_WEIGHT;
        const windowCount = includeZeroMatches ? lastStart + 1 : candidateCount;
        for (let index = 0; index < windowCount; index++) {
            if (++windowsChecked % 1024 === 0 && performance.now() >= deadline) {
                deadline = await nextTimeSlice();
            }

            const start = includeZeroMatches ? index : candidateStarts[index];
            const matchedWords = matchesByStart[start];
            matchesByStart[start] = 0;
            const baseScore = matchedWords > 0 ? 0.5 + 0.5 * Math.min(matchedWords / 5, 1) : 0;
            const end = start + tokenCount;
            const candidateLength = compactOffsets[end] - compactOffsets[start];
            const keywordLength = compactKeyword.length;
            // Two strings cannot share more bigrams than the shorter string contains.
            const maxSimilarity =
                candidateLength === keywordLength
                    ? 1
                    : candidateLength < 2 || keywordLength < 2
                      ? 0
                      : (2 * (Math.min(candidateLength, keywordLength) - 1)) / (candidateLength + keywordLength - 2);
            const maxScore = baseScore + BIGRAM_WEIGHT * maxSimilarity;
            if (maxScore < threshold || maxScore <= highestScore) continue;

            const similarity = compareBigrams(compactKeyword, inputTokens.slice(start, end).join(''));
            const score = baseScore + BIGRAM_WEIGHT * similarity;
            if (score <= highestScore) continue;

            highestScore = score;
            bestKeyword = keyword;
        }
    }

    const passed = highestScore < threshold;
    return {
        passed: passed,
        reason: passed
            ? 'No violation detected'
            : `Fuzzy similarity score (${highestScore.toFixed(2)}) exceeded threshold (${threshold}) for pattern "${bestKeyword}"`,
    };
}
