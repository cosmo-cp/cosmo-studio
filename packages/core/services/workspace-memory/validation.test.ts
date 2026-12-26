import { describe, expect, it, vi } from 'vitest';
import {
    WORKSPACE_MEMORY_BODY_MAX_BYTES,
    WORKSPACE_MEMORY_MAX_SOURCES,
    WORKSPACE_MEMORY_PREVIEW_ENABLED,
    WORKSPACE_MEMORY_QUERY_MAX_LENGTH,
    WORKSPACE_MEMORY_TITLE_MAX_CODE_POINTS,
    WorkspaceMemoryError,
} from '../../types/workspace-memory';
import {
    assertValidKind,
    assertValidStatus,
    canonicalJsonStringify,
    classifyWorkspaceSnapshot,
    computeCanonicalDigest,
    countUnicodeScalarValues,
    decodeMemoryCursor,
    encodeMemoryCursor,
    escapeLikePattern,
    extractBodyTextSections,
    hasLoneSurrogate,
    hasNulByte,
    normalizeLineEndings,
    scanMemoryContentForSecrets,
    validateMemoryBody,
    validateMemoryTitle,
    validateSearchQuery,
    validateSourceInputs,
} from './validation';

const WS_ID = '11111111-1111-4111-8111-111111111111';
const EPOCH_ID = '22222222-2222-4222-8222-222222222222';
const CHAT_ID = '33333333-3333-4333-8333-333333333333';
const MSG_ID = '44444444-4444-4444-8444-444444444444';
const TASK_ID = '55555555-5555-4555-8555-555555555555';

describe('workspace-memory validation', () => {
    it('keeps the preview feature disabled in the foundation', () => {
        expect(WORKSPACE_MEMORY_PREVIEW_ENABLED).toBe(false);
    });

    it('normalizes line endings and validates Unicode scalar values and NUL bytes', () => {
        expect(normalizeLineEndings('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
        expect(hasNulByte('abc\0def')).toBe(true);
        expect(hasNulByte('abcdef')).toBe(false);
        expect(hasLoneSurrogate('valid 😀')).toBe(false);
        expect(hasLoneSurrogate('bad \ud800 high')).toBe(true);
        expect(hasLoneSurrogate('bad \udc00 low')).toBe(true);
        expect(countUnicodeScalarValues('😀éa')).toBe(3);
    });

    it('validates titles against empty, multiline, invalid Unicode, NUL, and 160-code-point bounds', () => {
        expect(validateMemoryTitle('  Project brief 😀  ')).toBe('Project brief 😀');
        const exact160 = '😀'.repeat(WORKSPACE_MEMORY_TITLE_MAX_CODE_POINTS);
        expect(validateMemoryTitle(exact160)).toBe(exact160);
        const tooLong = '😀'.repeat(WORKSPACE_MEMORY_TITLE_MAX_CODE_POINTS + 1);
        expect(() => {
            return validateMemoryTitle(tooLong);
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateMemoryTitle('   ');
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateMemoryTitle('line1\nline2');
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateMemoryTitle('bad\0title');
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateMemoryTitle('bad\ud800title');
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateMemoryTitle(42);
        }).toThrow(WorkspaceMemoryError);
    });

    it('validates kinds, statuses, and canonical JSON digests deterministically', () => {
        expect(assertValidKind('brief')).toBe('brief');
        expect(assertValidKind('handover')).toBe('handover');
        expect(() => {
            return assertValidKind('note');
        }).toThrow(WorkspaceMemoryError);
        expect(assertValidStatus('active')).toBe('active');
        expect(assertValidStatus('superseded')).toBe('superseded');
        expect(() => {
            return assertValidStatus('deleted');
        }).toThrow(WorkspaceMemoryError);

        const d1 = computeCanonicalDigest({ b: 2, a: 1, nested: { y: 'x', x: 'y' }, omit: undefined });
        const d2 = computeCanonicalDigest({ nested: { x: 'y', y: 'x' }, a: 1, b: 2 });
        expect(d1).toMatch(/^[0-9a-f]{64}$/);
        expect(d1).toBe(d2);
        expect(canonicalJsonStringify([1, { b: 2, a: 1 }])).toBe('[1,{"a":1,"b":2}]');
    });

    it('validates memory body variants, unexpected keys, primary fields, and the 16 KiB UTF-8 limit', () => {
        const brief = validateMemoryBody('brief', { overview: 'Line 1\r\nLine 2', objectives: '   ' });
        expect(brief.body).toEqual({ overview: 'Line 1\nLine 2' });
        expect(brief.searchText).toBe('Line 1\nLine 2');
        expect(extractBodyTextSections(brief.body)).toEqual(['Line 1\nLine 2']);

        const decision = validateMemoryBody('decision', { statement: 'Use PGlite', rationale: 'Embedded' });
        expect(decision.body).toEqual({ statement: 'Use PGlite', rationale: 'Embedded' });
        expect(() => {
            return validateMemoryBody('decision', { rationale: 'No statement' });
        }).toThrow(WorkspaceMemoryError);

        const knowledge = validateMemoryBody('knowledge', { text: 'CI runs Biome and Vitest' });
        expect(knowledge.body).toEqual({ text: 'CI runs Biome and Vitest' });
        expect(() => {
            return validateMemoryBody('knowledge', { text: '   ' });
        }).toThrow(WorkspaceMemoryError);

        const handover = validateMemoryBody('handover', { nextStep: 'Ship PR 2', unverified: 'Windows smoke pending' });
        expect(handover.searchText).toBe('Ship PR 2\nWindows smoke pending');
        expect(() => {
            return validateMemoryBody('handover', {});
        }).toThrow(WorkspaceMemoryError);

        expect(() => {
            return validateMemoryBody('brief', { overview: 'ok', extra: 'nope' });
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateMemoryBody('brief', { overview: 123 });
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateMemoryBody('brief', { overview: 'bad\0text' });
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateMemoryBody('brief', { overview: 'bad\ud800text' });
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateMemoryBody('brief', 'not-an-object');
        }).toThrow(WorkspaceMemoryError);

        const oversized = 'a'.repeat(WORKSPACE_MEMORY_BODY_MAX_BYTES);
        expect(() => {
            return validateMemoryBody('knowledge', { text: oversized });
        }).toThrow(WorkspaceMemoryError);
    });

    it('validates source combinations, duplicates, and the 32-source cap', () => {
        expect(validateSourceInputs(undefined)).toEqual([]);
        expect(
            validateSourceInputs([
                { kind: 'chat_message', chatId: CHAT_ID, messageId: MSG_ID },
                { kind: 'task', taskId: TASK_ID },
                { kind: 'manual' },
            ]),
        ).toEqual([
            { kind: 'chat_message', chatId: CHAT_ID, messageId: MSG_ID, taskId: null },
            { kind: 'task', taskId: TASK_ID, chatId: null, messageId: null },
            { kind: 'manual', chatId: null, messageId: null, taskId: null },
        ]);

        expect(() => {
            return validateSourceInputs([
                { kind: 'chat_message', chatId: CHAT_ID, messageId: MSG_ID },
                { kind: 'chat_message', chatId: CHAT_ID, messageId: MSG_ID },
            ]);
        }).toThrow(WorkspaceMemoryError);

        expect(() => {
            return validateSourceInputs([{ kind: 'chat_message', chatId: CHAT_ID, messageId: 'bad' }]);
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateSourceInputs([
                { kind: 'chat_message', chatId: CHAT_ID, messageId: MSG_ID, taskId: TASK_ID },
            ]);
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateSourceInputs([{ kind: 'task', taskId: TASK_ID, chatId: CHAT_ID }]);
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateSourceInputs([{ kind: 'manual', taskId: TASK_ID }]);
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateSourceInputs([{ kind: 'unknown' as 'manual' }]);
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateSourceInputs(
                Array.from({ length: WORKSPACE_MEMORY_MAX_SOURCES + 1 }, () => {
                    return { kind: 'manual' as const };
                }),
            );
        }).toThrow(WorkspaceMemoryError);
    });

    it('classifies legacy, unassigned, bound, and uncertain message workspace snapshots', () => {
        expect(classifyWorkspaceSnapshot(null)).toBe('legacy');
        expect(classifyWorkspaceSnapshot(undefined)).toBe('legacy');
        expect(classifyWorkspaceSnapshot({ path: '/old/workspace' })).toBe('legacy');
        expect(classifyWorkspaceSnapshot({ path: null })).toBe('legacy');
        expect(classifyWorkspaceSnapshot({ path: null, registrationId: null, registrationEpoch: null })).toBe(
            'unassigned',
        );
        expect(classifyWorkspaceSnapshot({ path: '/repo/a', registrationId: WS_ID, registrationEpoch: EPOCH_ID })).toBe(
            'bound',
        );
        expect(classifyWorkspaceSnapshot({ path: '/repo/a', registrationId: null, registrationEpoch: null })).toBe(
            'uncertain',
        );
        expect(classifyWorkspaceSnapshot({ path: null, registrationId: WS_ID, registrationEpoch: EPOCH_ID })).toBe(
            'uncertain',
        );
        expect(
            classifyWorkspaceSnapshot({ path: '/repo/a', registrationId: 'nope', registrationEpoch: EPOCH_ID }),
        ).toBe('uncertain');
        expect(classifyWorkspaceSnapshot('invalid' as never)).toBe('uncertain');
    });

    it('blocks detected credentials without exposing secrets and fails closed on scanner errors', async () => {
        const fakeAwsKey = 'AKIAIOSFODNN7EXAMPLE';
        await expect(scanMemoryContentForSecrets('Config', { text: `key=${fakeAwsKey}` })).rejects.toMatchObject({
            code: 'SECRET_DETECTED',
        });
        try {
            await scanMemoryContentForSecrets('Config', { text: `key=${fakeAwsKey}` });
        } catch (error) {
            expect((error as WorkspaceMemoryError).message).not.toContain(fakeAwsKey);
            expect((error as WorkspaceMemoryError).toFailure()).toEqual({
                ok: false,
                code: 'SECRET_DETECTED',
                message: 'Detected a possible credential. Remove it before saving to workspace memory.',
                retryable: false,
                field: 'body',
            });
        }

        await expect(scanMemoryContentForSecrets('Clean', { text: 'No credentials here.' })).resolves.toBeUndefined();

        const failingScanner = vi.fn().mockRejectedValue(new Error('scanner exploded'));
        await expect(scanMemoryContentForSecrets('Clean', { text: 'hello' }, failingScanner)).rejects.toMatchObject({
            code: 'POLICY_BLOCKED',
            reason: 'scanner_error',
        });
    });

    it('validates literal search queries, escapes LIKE metacharacters, and enforces cursor binding', () => {
        expect(validateSearchQuery(undefined)).toBeUndefined();
        expect(validateSearchQuery('   ')).toBeUndefined();
        expect(validateSearchQuery(' 100%_match\\test ')).toBe('100%_match\\test');
        expect(escapeLikePattern('100%_match\\test')).toBe('100\\%\\_match\\\\test');
        expect(() => {
            return validateSearchQuery('x'.repeat(WORKSPACE_MEMORY_QUERY_MAX_LENGTH + 1));
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return validateSearchQuery('bad\0query');
        }).toThrow(WorkspaceMemoryError);

        const expected = {
            workspaceId: WS_ID,
            kind: 'decision' as const,
            status: 'active' as const,
            query: 'pg',
            revision: 3,
        };
        const cursor = encodeMemoryCursor({ ...expected, sequence: 7, id: MSG_ID });
        expect(decodeMemoryCursor(cursor, expected)).toEqual({ sequence: 7, id: MSG_ID });
        expect(() => {
            return decodeMemoryCursor(cursor, { ...expected, revision: 4 });
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return decodeMemoryCursor(cursor, { ...expected, query: 'other' });
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return decodeMemoryCursor('not-valid-base64-json', expected);
        }).toThrow(WorkspaceMemoryError);
        expect(() => {
            return decodeMemoryCursor(Buffer.from('null').toString('base64url'), expected);
        }).toThrow(WorkspaceMemoryError);
    });
});
