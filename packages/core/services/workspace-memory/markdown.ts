import type {
    BriefBody,
    DecisionBody,
    HandoverBody,
    KnowledgeBody,
    WorkspaceMemoryDetail,
    WorkspaceMemoryResolvedSource,
} from '../../types/workspace-memory';

const SECRET_QUERY_PARAM_PATTERN =
    /([?&](?:token|access_token|api_key|apikey|key|secret|password|sig|signature|auth|bearer|credential|x-amz-signature)=)[^&#\s)]+/gi;
const UNSAFE_SCHEME_PATTERN = /\b(?:javascript|data|vbscript|file):[^\s)>]*/gi;
const WINDOWS_ABS_PATH_PATTERN = /\b[A-Za-z]:\\(?:[^\s\\:*?"<>|]+\\)*[^\s\\:*?"<>|]*/g;
const UNC_PATH_PATTERN = /\\\\[A-Za-z0-9._-]+\\[^\s\\:*?"<>|]+(?:\\[^\s\\:*?"<>|]*)*/g;
const POSIX_HOME_PATH_PATTERN = /(?<![A-Za-z0-9:/])\/(?:Users|home|private\/tmp|tmp|var|etc|opt|mnt)\/[^\s)>\]"'`,;]+/g;

/**
 * Escapes active HTML markup, neutralizes unsafe link schemes, redacts secret URL parameters,
 * and removes local absolute filesystem paths before Markdown export.
 */
export function sanitizeExportMarkdownText(raw: string): string {
    let text = raw.replace(/\r\n?/g, '\n');

    // Escape angle-bracket HTML tags outside fenced code blocks while preserving safe plain prose.
    const segments = text.split(/(```[\s\S]*?```)/g);
    text = segments
        .map((segment, index) => {
            if (index % 2 === 1) {
                return redactPathsAndSecrets(segment);
            }
            const escaped = segment
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/\[([^\]]*)\]\(([^)]+)\)/g, (_match, label: string, rawUrl: string) => {
                    const trimmed = rawUrl.trim();
                    if (/^(?:javascript|data|vbscript|file):/i.test(trimmed)) {
                        return `${label} [unsafe-link-removed]`;
                    }
                    return `[${label}](${redactPathsAndSecrets(trimmed)})`;
                });
            return redactPathsAndSecrets(escaped);
        })
        .join('');

    return text;
}

function redactPathsAndSecrets(text: string): string {
    return text
        .replace(UNSAFE_SCHEME_PATTERN, '[unsafe-link-removed]')
        .replace(SECRET_QUERY_PARAM_PATTERN, '$1[redacted]')
        .replace(UNC_PATH_PATTERN, '[local-path-removed]')
        .replace(WINDOWS_ABS_PATH_PATTERN, '[local-path-removed]')
        .replace(POSIX_HOME_PATH_PATTERN, '[local-path-removed]');
}

function formatSourceLine(source: WorkspaceMemoryResolvedSource): string {
    const parts: string[] = [`kind: ${source.kind}`, `status: ${source.availability}`];
    if (source.unavailableReason) {
        parts.push(`reason: ${source.unavailableReason}`);
    }
    if (source.chatId) {
        parts.push(`chat: ${source.chatId}`);
    }
    if (source.messageId) {
        parts.push(`message: ${source.messageId}`);
    }
    if (source.taskId) {
        parts.push(`task: ${source.taskId}`);
    }
    parts.push(`capturedAt: ${source.capturedAt}`);
    return `- ${parts.join(' · ')}`;
}

function formatEntryBodyMarkdown(entry: WorkspaceMemoryDetail): string[] {
    const sections: string[] = [];
    switch (entry.kind) {
        case 'brief': {
            const body = entry.body as BriefBody;
            const fields: Array<[string, string | undefined]> = [
                ['Overview', body.overview],
                ['Objectives', body.objectives],
                ['Constraints', body.constraints],
                ['Conventions', body.conventions],
                ['Terminology', body.terminology],
                ['Success Criteria', body.success],
            ];
            for (const [heading, content] of fields) {
                if (content) {
                    sections.push(`### ${heading}\n\n${sanitizeExportMarkdownText(content)}`);
                }
            }
            break;
        }
        case 'decision': {
            const body = entry.body as DecisionBody;
            sections.push(`### Statement\n\n${sanitizeExportMarkdownText(body.statement)}`);
            if (body.rationale) {
                sections.push(`### Rationale\n\n${sanitizeExportMarkdownText(body.rationale)}`);
            }
            break;
        }
        case 'knowledge': {
            const body = entry.body as KnowledgeBody;
            sections.push(sanitizeExportMarkdownText(body.text));
            break;
        }
        case 'handover': {
            const body = entry.body as HandoverBody;
            const fields: Array<[string, string | undefined]> = [
                ['Completed', body.completed],
                ['In Progress', body.inProgress],
                ['Decisions (Reported)', body.decisions],
                ['Blockers', body.blockers],
                ['Suggested Next Step', body.nextStep],
                ['Related Work', body.relatedWork],
                ['Unverified Notes', body.unverified],
            ];
            for (const [heading, content] of fields) {
                if (content) {
                    sections.push(`### ${heading}\n\n${sanitizeExportMarkdownText(content)}`);
                }
            }
            break;
        }
    }
    return sections;
}

/**
 * Formats a single reviewed memory entry as portable, sanitized Markdown with status and provenance.
 */
export function formatEntryMarkdown(entry: WorkspaceMemoryDetail): string {
    const lines: string[] = [
        `## ${sanitizeExportMarkdownText(entry.title)}`,
        '',
        `- **ID:** \`${entry.id}\``,
        `- **Kind:** ${entry.kind}`,
        `- **Status:** ${entry.status}`,
        `- **Origin:** ${entry.origin}`,
        `- **Version:** ${entry.version}`,
        `- **Sequence:** ${entry.sequence}`,
        `- **Created:** ${entry.createdAt}`,
        `- **Updated:** ${entry.updatedAt}`,
    ];

    if (entry.successorId) {
        lines.push(`- **Superseded By:** \`${entry.successorId}\``);
    }

    lines.push('');
    const bodySections = formatEntryBodyMarkdown(entry);
    for (const section of bodySections) {
        lines.push(section, '');
    }

    lines.push('### Sources', '');
    if (entry.sources.length === 0) {
        lines.push('_No recorded sources._');
    } else {
        for (const source of entry.sources) {
            lines.push(formatSourceLine(source));
        }
    }

    return lines.join('\n').trimEnd() + '\n';
}

export interface ExportHeaderMetadata {
    workspaceName: string;
    revision: number;
    entryCount: number;
    exportedAt: string;
    scope: 'single' | 'all';
}

/**
 * Formats the document header for a standalone Markdown memory export without local paths.
 */
export function formatExportHeaderMarkdown(metadata: ExportHeaderMetadata): string {
    const safeName = sanitizeExportMarkdownText(metadata.workspaceName);
    const lines = [
        `# Workspace Memory Export — ${safeName}`,
        '',
        `- **Scope:** ${metadata.scope === 'single' ? 'Single entry' : 'All entries (including archived and superseded)'}`,
        `- **Collection Revision:** ${metadata.revision}`,
        `- **Entry Count:** ${metadata.entryCount}`,
        `- **Exported At:** ${metadata.exportedAt}`,
        '',
        '---',
        '',
    ];
    return lines.join('\n');
}

/**
 * Formats a complete single-entry or full-collection export document.
 */
export function formatExportMarkdown(metadata: ExportHeaderMetadata, entries: WorkspaceMemoryDetail[]): string {
    const parts = [formatExportHeaderMarkdown(metadata)];
    if (entries.length === 0) {
        parts.push('_No memory entries recorded for this workspace._\n');
        return parts.join('');
    }
    for (let i = 0; i < entries.length; i += 1) {
        if (i > 0) {
            parts.push('\n---\n\n');
        }
        parts.push(formatEntryMarkdown(entries[i]));
    }
    return parts.join('');
}

/**
 * Generates a cross-platform safe Markdown filename free of path separators and reserved characters.
 */
export function proposeExportFilename(workspaceName: string, entryTitle?: string): string {
    const slug = (value: string): string => {
        return (
            value
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-+|-+$/g, '')
                .slice(0, 48) || 'memory'
        );
    };
    const wsSlug = slug(workspaceName);
    if (entryTitle) {
        return `workspace-memory-${wsSlug}-${slug(entryTitle)}.md`;
    }
    return `workspace-memory-${wsSlug}.md`;
}
