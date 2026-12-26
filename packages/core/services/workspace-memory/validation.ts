import { createHash } from 'node:crypto';
import { secretGuard } from 'guardrails';
import {
    WORKSPACE_MEMORY_BODY_MAX_BYTES,
    WORKSPACE_MEMORY_MAX_SOURCES,
    WORKSPACE_MEMORY_QUERY_MAX_LENGTH,
    WORKSPACE_MEMORY_TITLE_MAX_CODE_POINTS,
    WorkspaceMemoryError,
    type BriefBody,
    type DecisionBody,
    type HandoverBody,
    type KnowledgeBody,
    type WorkspaceMemoryBody,
    type WorkspaceMemoryBodyByKind,
    type WorkspaceMemoryKind,
    type WorkspaceMemorySourceInput,
    type WorkspaceMemoryStatus,
    type WorkspaceSnapshot,
    type WorkspaceSnapshotClassification,
} from '../../types/workspace-memory';
import { isValidUuid } from '../../utils/uuid';

const BRIEF_KEYS = ['overview', 'objectives', 'constraints', 'conventions', 'terminology', 'success'] as const;
const DECISION_KEYS = ['statement', 'rationale'] as const;
const KNOWLEDGE_KEYS = ['text'] as const;
const HANDOVER_KEYS = [
    'completed',
    'inProgress',
    'decisions',
    'blockers',
    'nextStep',
    'relatedWork',
    'unverified',
] as const;

const ALLOWED_BODY_KEYS: Record<WorkspaceMemoryKind, readonly string[]> = {
    brief: BRIEF_KEYS,
    decision: DECISION_KEYS,
    knowledge: KNOWLEDGE_KEYS,
    handover: HANDOVER_KEYS,
};

const VALID_KINDS = new Set<string>(['brief', 'knowledge', 'decision', 'handover']);
const VALID_STATUSES = new Set<string>(['active', 'archived', 'superseded']);

const utf8Encoder = new TextEncoder();

export interface NormalizedBodyResult<K extends WorkspaceMemoryKind = WorkspaceMemoryKind> {
    body: WorkspaceMemoryBodyByKind[K];
    searchText: string;
    byteLength: number;
}

export interface WorkspaceMemoryCursorPayload {
    workspaceId: string;
    kind: WorkspaceMemoryKind | null;
    status: WorkspaceMemoryStatus | null;
    query: string | null;
    revision: number;
    sequence: number;
    id: string;
}

/**
 * Normalizes CRLF and lone CR line endings to LF so byte lengths and digests stay portable across OSes.
 */
export function normalizeLineEndings(value: string): string {
    return value.replace(/\r\n?/g, '\n');
}

/**
 * Detects unpaired UTF-16 surrogates that cannot be validly encoded as Unicode scalar values.
 */
export function hasLoneSurrogate(value: string): boolean {
    for (let i = 0; i < value.length; i += 1) {
        const code = value.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff) {
            const next = value.charCodeAt(i + 1);
            if (!(next >= 0xdc00 && next <= 0xdfff)) {
                return true;
            }
            i += 1;
        } else if (code >= 0xdc00 && code <= 0xdfff) {
            return true;
        }
    }
    return false;
}

/**
 * Rejects NUL bytes because PostgreSQL text columns and safe Markdown exports disallow them.
 */
export function hasNulByte(value: string): boolean {
    return value.includes('\0');
}

/**
 * Counts Unicode scalar values (code points) in a validated string without lone surrogates.
 */
export function countUnicodeScalarValues(value: string): number {
    return Array.from(value).length;
}

/**
 * Validates and normalizes an entry title against Unicode, NUL, non-empty, and 160-code-point bounds.
 */
export function validateMemoryTitle(raw: unknown): string {
    if (typeof raw !== 'string') {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Title must be a string.', { field: 'title' });
    }
    if (hasNulByte(raw) || hasLoneSurrogate(raw)) {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Title contains invalid characters.', { field: 'title' });
    }
    const normalized = normalizeLineEndings(raw).trim();
    if (normalized.includes('\n')) {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Title must be a single line.', { field: 'title' });
    }
    const codePoints = countUnicodeScalarValues(normalized);
    if (codePoints === 0) {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Title must not be empty.', { field: 'title' });
    }
    if (codePoints > WORKSPACE_MEMORY_TITLE_MAX_CODE_POINTS) {
        throw new WorkspaceMemoryError(
            'INVALID_INPUT',
            `Title must not exceed ${WORKSPACE_MEMORY_TITLE_MAX_CODE_POINTS} characters.`,
            { field: 'title' },
        );
    }
    return normalized;
}

/**
 * Validates a memory entry kind discriminant.
 */
export function assertValidKind(kind: unknown): WorkspaceMemoryKind {
    if (typeof kind !== 'string' || !VALID_KINDS.has(kind)) {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Invalid memory entry kind.', { field: 'kind' });
    }
    return kind as WorkspaceMemoryKind;
}

/**
 * Validates a memory entry status discriminant.
 */
export function assertValidStatus(status: unknown): WorkspaceMemoryStatus {
    if (typeof status !== 'string' || !VALID_STATUSES.has(status)) {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Invalid memory entry status.', { field: 'status' });
    }
    return status as WorkspaceMemoryStatus;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Recursively sorts object keys so canonical JSON serialization and SHA-256 digests are deterministic.
 */
export function canonicalJsonStringify(value: unknown): string {
    if (value === null || typeof value !== 'object') {
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        return `[${value.map(canonicalJsonStringify).join(',')}]`;
    }
    const record = value as Record<string, unknown>;
    const entries = Object.keys(record)
        .filter((key) => {
            return record[key] !== undefined;
        })
        .sort()
        .map((key) => {
            return `${JSON.stringify(key)}:${canonicalJsonStringify(record[key])}`;
        });
    return `{${entries.join(',')}}`;
}

/**
 * Computes a SHA-256 hex digest of a canonical JSON payload for idempotency receipts without storing plaintext.
 */
export function computeCanonicalDigest(payload: unknown): string {
    return createHash('sha256').update(canonicalJsonStringify(payload)).digest('hex');
}

/**
 * Validates, normalizes, enforces the 16 KiB UTF-8 cap, and builds literal search text for a memory body.
 */
export function validateMemoryBody<K extends WorkspaceMemoryKind>(kind: K, raw: unknown): NormalizedBodyResult<K> {
    assertValidKind(kind);
    if (!isPlainObject(raw)) {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Body must be an object.', { field: 'body' });
    }

    const allowedKeys = ALLOWED_BODY_KEYS[kind];
    const allowedSet = new Set<string>(allowedKeys);

    for (const key of Object.keys(raw)) {
        if (!allowedSet.has(key)) {
            throw new WorkspaceMemoryError('INVALID_INPUT', `Unexpected body field: ${key}.`, {
                field: `body.${key}`,
            });
        }
    }

    const normalizedRecord: Record<string, string> = {};
    const searchParts: string[] = [];

    for (const key of allowedKeys) {
        const value = raw[key];
        if (value === undefined) {
            continue;
        }
        if (typeof value !== 'string') {
            throw new WorkspaceMemoryError('INVALID_INPUT', `Body field ${key} must be a string.`, {
                field: `body.${key}`,
            });
        }
        if (hasNulByte(value) || hasLoneSurrogate(value)) {
            throw new WorkspaceMemoryError('INVALID_INPUT', `Body field ${key} contains invalid characters.`, {
                field: `body.${key}`,
            });
        }
        const normalized = normalizeLineEndings(value);
        const trimmed = normalized.trim();
        if (trimmed.length > 0) {
            normalizedRecord[key] = normalized;
            searchParts.push(trimmed);
        }
    }

    if (kind === 'decision') {
        const statement = (normalizedRecord as Partial<DecisionBody>).statement;
        if (!statement || statement.trim().length === 0) {
            throw new WorkspaceMemoryError('INVALID_INPUT', 'Decision statement must not be empty.', {
                field: 'body.statement',
            });
        }
    } else if (kind === 'knowledge') {
        const text = (normalizedRecord as Partial<KnowledgeBody>).text;
        if (!text || text.trim().length === 0) {
            throw new WorkspaceMemoryError('INVALID_INPUT', 'Knowledge text must not be empty.', {
                field: 'body.text',
            });
        }
    } else if (searchParts.length === 0) {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Body must contain at least one substantive section.', {
            field: 'body',
        });
    }

    const body = normalizedRecord as unknown as WorkspaceMemoryBodyByKind[K];
    const byteLength = utf8Encoder.encode(canonicalJsonStringify(body)).byteLength;
    if (byteLength > WORKSPACE_MEMORY_BODY_MAX_BYTES) {
        throw new WorkspaceMemoryError(
            'INVALID_INPUT',
            `Body exceeds maximum size of ${WORKSPACE_MEMORY_BODY_MAX_BYTES} bytes.`,
            { field: 'body' },
        );
    }

    return {
        body: body,
        searchText: searchParts.join('\n'),
        byteLength: byteLength,
    };
}

/**
 * Extracts only section text values from a validated memory body for secret scanning and search.
 */
export function extractBodyTextSections(body: WorkspaceMemoryBody): string[] {
    const sections: string[] = [];
    for (const value of Object.values(body as BriefBody & DecisionBody & KnowledgeBody & HandoverBody)) {
        if (typeof value === 'string' && value.trim().length > 0) {
            sections.push(value);
        }
    }
    return sections;
}

/**
 * Validates source input shapes, identifier combinations, uniqueness, and the 32-source limit.
 */
export function validateSourceInputs(sources: WorkspaceMemorySourceInput[] | undefined): WorkspaceMemorySourceInput[] {
    if (!sources || sources.length === 0) {
        return [];
    }
    if (!Array.isArray(sources)) {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Sources must be an array.', { field: 'sources' });
    }
    if (sources.length > WORKSPACE_MEMORY_MAX_SOURCES) {
        throw new WorkspaceMemoryError(
            'INVALID_INPUT',
            `A memory entry cannot have more than ${WORKSPACE_MEMORY_MAX_SOURCES} sources.`,
            { field: 'sources' },
        );
    }

    const seen = new Set<string>();
    const normalized: WorkspaceMemorySourceInput[] = [];

    for (let i = 0; i < sources.length; i += 1) {
        const src = sources[i];
        if (!src || typeof src !== 'object') {
            throw new WorkspaceMemoryError('INVALID_INPUT', 'Source must be an object.', { field: `sources[${i}]` });
        }

        if (src.kind === 'chat_message') {
            if (!isValidUuid(src.chatId) || !isValidUuid(src.messageId) || src.taskId != null) {
                throw new WorkspaceMemoryError(
                    'INVALID_INPUT',
                    'chat_message source requires valid chatId and messageId and no taskId.',
                    { field: `sources[${i}]` },
                );
            }
            const key = `chat_message:${src.chatId}:${src.messageId}`;
            if (seen.has(key)) {
                throw new WorkspaceMemoryError('INVALID_INPUT', 'Duplicate source reference.', {
                    field: `sources[${i}]`,
                });
            }
            seen.add(key);
            normalized.push({ kind: 'chat_message', chatId: src.chatId, messageId: src.messageId, taskId: null });
        } else if (src.kind === 'task') {
            if (!isValidUuid(src.taskId) || src.chatId != null || src.messageId != null) {
                throw new WorkspaceMemoryError(
                    'INVALID_INPUT',
                    'task source requires valid taskId and no chatId or messageId.',
                    { field: `sources[${i}]` },
                );
            }
            const key = `task:${src.taskId}`;
            if (seen.has(key)) {
                throw new WorkspaceMemoryError('INVALID_INPUT', 'Duplicate source reference.', {
                    field: `sources[${i}]`,
                });
            }
            seen.add(key);
            normalized.push({ kind: 'task', taskId: src.taskId, chatId: null, messageId: null });
        } else if (src.kind === 'manual') {
            if (src.chatId != null || src.messageId != null || src.taskId != null) {
                throw new WorkspaceMemoryError('INVALID_INPUT', 'manual source must not include reference IDs.', {
                    field: `sources[${i}]`,
                });
            }
            normalized.push({ kind: 'manual', chatId: null, messageId: null, taskId: null });
        } else {
            throw new WorkspaceMemoryError('INVALID_INPUT', 'Invalid source kind.', { field: `sources[${i}].kind` });
        }
    }

    return normalized;
}

/**
 * Classifies persisted Message.workspaceSnapshot JSON into provenance categories for capture and read checks.
 */
export function classifyWorkspaceSnapshot(
    snapshot: WorkspaceSnapshot | null | undefined,
): WorkspaceSnapshotClassification {
    if (snapshot === null || snapshot === undefined) {
        return 'legacy';
    }
    if (!isPlainObject(snapshot)) {
        return 'uncertain';
    }
    const hasRegistrationId = Object.prototype.hasOwnProperty.call(snapshot, 'registrationId');
    const hasRegistrationEpoch = Object.prototype.hasOwnProperty.call(snapshot, 'registrationEpoch');
    if (!hasRegistrationId || !hasRegistrationEpoch) {
        return 'legacy';
    }

    const { path, registrationId, registrationEpoch } = snapshot as Record<string, unknown>;
    if (path === null && registrationId === null && registrationEpoch === null) {
        return 'unassigned';
    }
    if (
        typeof path === 'string' &&
        path.length > 0 &&
        typeof registrationId === 'string' &&
        isValidUuid(registrationId) &&
        typeof registrationEpoch === 'string' &&
        isValidUuid(registrationEpoch)
    ) {
        return 'bound';
    }
    return 'uncertain';
}

/**
 * Always runs the built-in secret detector on memory text regardless of GuardrailsService enabled settings.
 * Fails closed on scanner errors without leaking candidate content in error messages.
 */
export async function scanMemoryContentForSecrets(
    title: string,
    body: WorkspaceMemoryBody,
    scanner: (text: string) => Promise<boolean> = defaultSecretScanner,
): Promise<void> {
    const combinedText = [title, ...extractBodyTextSections(body)].join('\n\n');
    let hasSecret = false;
    try {
        hasSecret = await scanner(combinedText);
    } catch (error) {
        throw new WorkspaceMemoryError('POLICY_BLOCKED', 'Credential scan failed; content was not saved.', {
            cause: error,
            reason: 'scanner_error',
        });
    }
    if (hasSecret) {
        throw new WorkspaceMemoryError(
            'SECRET_DETECTED',
            'Detected a possible credential. Remove it before saving to workspace memory.',
            { field: 'body' },
        );
    }
}

const memorySecretGuard = secretGuard({ mode: 'block', roles: ['user'] });

async function defaultSecretScanner(text: string): Promise<boolean> {
    const results = await memorySecretGuard([
        {
            originalMessage: {
                role: 'user',
                content: text,
            },
            inScope: true,
        },
    ]);
    return results.some((result) => {
        return !result.passed;
    });
}

/**
 * Validates and normalizes a literal search query, rejecting invalid Unicode, NUL, and queries over 128 characters.
 */
export function validateSearchQuery(raw: string | undefined): string | undefined {
    if (raw === undefined) {
        return undefined;
    }
    if (typeof raw !== 'string') {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Search query must be a string.', { field: 'query' });
    }
    if (hasNulByte(raw) || hasLoneSurrogate(raw)) {
        throw new WorkspaceMemoryError('INVALID_INPUT', 'Search query contains invalid characters.', {
            field: 'query',
        });
    }
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
        return undefined;
    }
    if (countUnicodeScalarValues(trimmed) > WORKSPACE_MEMORY_QUERY_MAX_LENGTH) {
        throw new WorkspaceMemoryError(
            'INVALID_INPUT',
            `Search query must not exceed ${WORKSPACE_MEMORY_QUERY_MAX_LENGTH} characters.`,
            { field: 'query' },
        );
    }
    return trimmed;
}

/**
 * Escapes LIKE/ILIKE metacharacters so user search queries always execute as literal substring matches.
 */
export function escapeLikePattern(query: string): string {
    return query.replace(/[\\%_]/g, '\\$&');
}

/**
 * Encodes a pagination cursor bound to the query filter tuple, collection revision, and last row position.
 */
export function encodeMemoryCursor(payload: WorkspaceMemoryCursorPayload): string {
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

/**
 * Decodes and verifies a pagination cursor matches the current workspace, filter tuple, and revision.
 */
export function decodeMemoryCursor(
    cursor: string,
    expected: {
        workspaceId: string;
        kind: WorkspaceMemoryKind | null;
        status: WorkspaceMemoryStatus | null;
        query: string | null;
        revision: number;
    },
): { sequence: number; id: string } {
    let parsed: unknown;
    try {
        parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    } catch {
        throw new WorkspaceMemoryError('CURSOR_STALE', 'Pagination cursor is invalid. Reload the list.', {
            field: 'cursor',
        });
    }

    if (!isPlainObject(parsed)) {
        throw new WorkspaceMemoryError('CURSOR_STALE', 'Pagination cursor is invalid. Reload the list.', {
            field: 'cursor',
        });
    }

    const { workspaceId, kind, status, query, revision, sequence, id } = parsed;
    if (
        typeof workspaceId !== 'string' ||
        workspaceId !== expected.workspaceId ||
        kind !== expected.kind ||
        status !== expected.status ||
        query !== expected.query ||
        revision !== expected.revision ||
        typeof sequence !== 'number' ||
        !Number.isSafeInteger(sequence) ||
        sequence < 1 ||
        typeof id !== 'string' ||
        !isValidUuid(id)
    ) {
        throw new WorkspaceMemoryError('CURSOR_STALE', 'List has changed. Reload from the first page.', {
            field: 'cursor',
            currentRevision: expected.revision,
        });
    }

    return { sequence: sequence, id: id };
}
