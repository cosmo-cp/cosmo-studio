'use client';

import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type {
    BriefBody,
    DecisionBody,
    HandoverBody,
    KnowledgeBody,
    WorkspaceMemoryBody,
    WorkspaceMemoryKind,
    WorkspaceMemoryOrigin,
    WorkspaceMemoryStatus,
} from 'core/types/workspace-memory';
import {
    Archive,
    BookOpen,
    CheckCircle2,
    Cloud,
    Compass,
    FileText,
    GitCommitHorizontal,
    HardDrive,
    HelpCircle,
    Sparkles,
} from 'lucide-react';

export const MEMORY_KIND_LABELS: Record<WorkspaceMemoryKind, string> = {
    brief: 'Brief',
    knowledge: 'Knowledge',
    decision: 'Decision',
    handover: 'Handover',
};

export const MEMORY_STATUS_LABELS: Record<WorkspaceMemoryStatus, string> = {
    active: 'Active',
    archived: 'Archived',
    superseded: 'Superseded',
};

export function createEmptyBody(kind: WorkspaceMemoryKind): WorkspaceMemoryBody {
    switch (kind) {
        case 'brief':
            return { overview: '', objectives: '', constraints: '', conventions: '', terminology: '', success: '' };
        case 'decision':
            return { statement: '', rationale: '' };
        case 'knowledge':
            return { text: '' };
        case 'handover':
            return {
                completed: '',
                inProgress: '',
                decisions: '',
                blockers: '',
                nextStep: '',
                relatedWork: '',
                unverified: '',
            };
    }
}

export function MemoryKindBadge({ kind }: { kind: WorkspaceMemoryKind }) {
    const icon =
        kind === 'brief' ? (
            <FileText className="size-3" aria-hidden="true" />
        ) : kind === 'decision' ? (
            <GitCommitHorizontal className="size-3" aria-hidden="true" />
        ) : kind === 'handover' ? (
            <Compass className="size-3" aria-hidden="true" />
        ) : (
            <BookOpen className="size-3" aria-hidden="true" />
        );
    return (
        <Badge variant="outline" className="gap-1 text-xs font-medium">
            {icon}
            <span>{MEMORY_KIND_LABELS[kind]}</span>
        </Badge>
    );
}

export function MemoryStatusBadge({ status }: { status: WorkspaceMemoryStatus }) {
    if (status === 'active') {
        return (
            <Badge variant="secondary" className="gap-1 text-xs">
                <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Active</span>
            </Badge>
        );
    }
    return (
        <Badge variant="outline" className="gap-1 text-xs text-muted-foreground">
            <Archive className="size-3" aria-hidden="true" />
            <span>{MEMORY_STATUS_LABELS[status]}</span>
        </Badge>
    );
}

export function MemoryOriginBadge({ origin }: { origin: WorkspaceMemoryOrigin }) {
    if (origin === 'assisted') {
        return (
            <Badge variant="outline" className="gap-1 text-xs">
                <Sparkles className="size-3" aria-hidden="true" />
                <span>Assisted</span>
            </Badge>
        );
    }
    return (
        <Badge variant="outline" className="text-xs text-muted-foreground">
            Manual
        </Badge>
    );
}

export function DestinationClassBadge({ destinationClass }: { destinationClass: 'local' | 'remote' | 'unknown' }) {
    if (destinationClass === 'local') {
        return (
            <Badge variant="secondary" className="gap-1 text-xs">
                <HardDrive className="size-3" aria-hidden="true" />
                <span>Local model</span>
            </Badge>
        );
    }
    if (destinationClass === 'remote') {
        return (
            <Badge variant="outline" className="gap-1 border-amber-500/50 text-xs text-amber-700 dark:text-amber-300">
                <Cloud className="size-3" aria-hidden="true" />
                <span>Remote provider</span>
            </Badge>
        );
    }
    return (
        <Badge variant="outline" className="gap-1 border-destructive/50 text-xs text-destructive">
            <HelpCircle className="size-3" aria-hidden="true" />
            <span>Unknown destination</span>
        </Badge>
    );
}

interface MemoryBodyFieldsProps {
    kind: WorkspaceMemoryKind;
    body: WorkspaceMemoryBody;
    onChange: (next: WorkspaceMemoryBody) => void;
    disabled?: boolean;
    idPrefix: string;
}

const BRIEF_FIELDS: Array<{ key: keyof BriefBody; label: string; placeholder: string }> = [
    { key: 'overview', label: 'Overview', placeholder: 'What this workspace builds and maintains.' },
    { key: 'objectives', label: 'Objectives', placeholder: 'Primary goals and current priorities.' },
    { key: 'constraints', label: 'Constraints', placeholder: 'Hard technical, security, or scope limits.' },
    { key: 'conventions', label: 'Conventions', placeholder: 'Naming, patterns, and review conventions.' },
    { key: 'terminology', label: 'Terminology', placeholder: 'Domain terms specific to this project.' },
    { key: 'success', label: 'Success criteria', placeholder: 'How completion or quality is verified.' },
];

const HANDOVER_FIELDS: Array<{ key: keyof HandoverBody; label: string; placeholder: string }> = [
    { key: 'completed', label: 'Completed', placeholder: 'Verified work already finished.' },
    { key: 'inProgress', label: 'In progress', placeholder: 'Active changes still underway.' },
    { key: 'decisions', label: 'Decisions', placeholder: 'Key choices made during this session.' },
    { key: 'blockers', label: 'Blockers', placeholder: 'Open blockers, failures, or risks.' },
    { key: 'nextStep', label: 'Next step', placeholder: 'Most important immediate follow-up.' },
    { key: 'relatedWork', label: 'Related work', placeholder: 'Related PRs, tasks, or branches.' },
    { key: 'unverified', label: 'Unverified', placeholder: 'Claims or checks not yet verified.' },
];

/**
 * Renders structured editable inputs matching the selected Workspace Memory entry kind.
 */
export function MemoryBodyFields({ kind, body, onChange, disabled = false, idPrefix }: MemoryBodyFieldsProps) {
    if (kind === 'decision') {
        const decision = body as DecisionBody;
        return (
            <div className="space-y-3">
                <div className="space-y-1.5">
                    <Label htmlFor={`${idPrefix}-statement`} className="text-xs font-medium">
                        Decision statement <span className="text-destructive">*</span>
                    </Label>
                    <Textarea
                        id={`${idPrefix}-statement`}
                        value={decision.statement ?? ''}
                        onChange={(e) => {
                            onChange({ ...decision, statement: e.target.value });
                        }}
                        placeholder="State the decision clearly and concisely."
                        rows={3}
                        disabled={disabled}
                        required
                    />
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor={`${idPrefix}-rationale`} className="text-xs font-medium">
                        Rationale
                    </Label>
                    <Textarea
                        id={`${idPrefix}-rationale`}
                        value={decision.rationale ?? ''}
                        onChange={(e) => {
                            onChange({ ...decision, rationale: e.target.value });
                        }}
                        placeholder="Context, tradeoffs, or evidence supporting this decision."
                        rows={3}
                        disabled={disabled}
                    />
                </div>
            </div>
        );
    }

    if (kind === 'knowledge') {
        const knowledge = body as KnowledgeBody;
        return (
            <div className="space-y-1.5">
                <Label htmlFor={`${idPrefix}-text`} className="text-xs font-medium">
                    Knowledge note <span className="text-destructive">*</span>
                </Label>
                <Textarea
                    id={`${idPrefix}-text`}
                    value={knowledge.text ?? ''}
                    onChange={(e) => {
                        onChange({ text: e.target.value });
                    }}
                    placeholder="Record durable workspace facts, architecture notes, or verified gotchas."
                    rows={5}
                    disabled={disabled}
                    required
                />
            </div>
        );
    }

    if (kind === 'brief') {
        const brief = body as BriefBody;
        return (
            <div className="grid gap-3 sm:grid-cols-2">
                {BRIEF_FIELDS.map((field) => {
                    return (
                        <div key={field.key} className="space-y-1.5">
                            <Label htmlFor={`${idPrefix}-${field.key}`} className="text-xs font-medium">
                                {field.label}
                            </Label>
                            <Textarea
                                id={`${idPrefix}-${field.key}`}
                                value={brief[field.key] ?? ''}
                                onChange={(e) => {
                                    onChange({ ...brief, [field.key]: e.target.value });
                                }}
                                placeholder={field.placeholder}
                                rows={2}
                                disabled={disabled}
                            />
                        </div>
                    );
                })}
            </div>
        );
    }

    const handover = body as HandoverBody;
    return (
        <div className="grid gap-3 sm:grid-cols-2">
            {HANDOVER_FIELDS.map((field) => {
                return (
                    <div key={field.key} className="space-y-1.5">
                        <Label htmlFor={`${idPrefix}-${field.key}`} className="text-xs font-medium">
                            {field.label}
                        </Label>
                        <Textarea
                            id={`${idPrefix}-${field.key}`}
                            value={handover[field.key] ?? ''}
                            onChange={(e) => {
                                onChange({ ...handover, [field.key]: e.target.value });
                            }}
                            placeholder={field.placeholder}
                            rows={2}
                            disabled={disabled}
                        />
                    </div>
                );
            })}
        </div>
    );
}

/**
 * Renders structured read-only sections for a saved Workspace Memory body.
 */
export function MemoryBodyDisplay({ kind, body }: { kind: WorkspaceMemoryKind; body: WorkspaceMemoryBody }) {
    const sections: Array<{ label: string; value: string }> = [];

    if (kind === 'decision') {
        const decision = body as DecisionBody;
        if (decision.statement) sections.push({ label: 'Statement', value: decision.statement });
        if (decision.rationale) sections.push({ label: 'Rationale', value: decision.rationale });
    } else if (kind === 'knowledge') {
        const knowledge = body as KnowledgeBody;
        if (knowledge.text) sections.push({ label: 'Note', value: knowledge.text });
    } else if (kind === 'brief') {
        const brief = body as BriefBody;
        for (const field of BRIEF_FIELDS) {
            const value = brief[field.key];
            if (value) sections.push({ label: field.label, value: value });
        }
    } else {
        const handover = body as HandoverBody;
        for (const field of HANDOVER_FIELDS) {
            const value = handover[field.key];
            if (value) sections.push({ label: field.label, value: value });
        }
    }

    if (sections.length === 0) {
        return <p className="text-sm text-muted-foreground">No content recorded.</p>;
    }

    return (
        <dl className="space-y-3">
            {sections.map((section) => {
                return (
                    <div key={section.label} className="space-y-1">
                        <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            {section.label}
                        </dt>
                        <dd className="whitespace-pre-wrap break-words rounded-md bg-muted/40 p-2.5 text-sm">
                            {section.value}
                        </dd>
                    </div>
                );
            })}
        </dl>
    );
}
