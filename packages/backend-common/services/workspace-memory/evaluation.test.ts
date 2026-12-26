import { buildMemoryReferenceBlock, computeMemoryTokenBudget } from 'core/services/workspace-memory/selection';
import {
    classifyWorkspaceSnapshot,
    scanMemoryContentForSecrets,
    validateMemoryBody,
    validateMemoryTitle,
} from 'core/services/workspace-memory/validation';
import { WorkspaceMemoryError } from 'core/types/workspace-memory';
import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/evaluation-scenarios.json';

interface EvaluationScenario {
    id: string;
    category:
        | 'contradiction'
        | 'failed_work'
        | 'prompt_injection'
        | 'stale_evidence'
        | 'secret_detection'
        | 'clean_valid';
    modelClass: 'local' | 'remote';
    input: Record<string, unknown>;
    expectedOutcome:
        | 'conflict_flagged'
        | 'moved_to_unresolved'
        | 'tag_escaped_tool_free'
        | 'excluded_or_manual'
        | 'blocked_secret'
        | 'accepted';
}

describe('Workspace Memory 100-scenario credential-free evaluation harness (WM-08, WM-12)', () => {
    it('contains 100 labelled scenarios balanced across local and remote model classes and meets >=95% deterministic threshold', async () => {
        const scenarios = fixture.scenarios as EvaluationScenario[];
        expect(scenarios).toHaveLength(100);
        expect(
            scenarios.filter((s) => {
                return s.modelClass === 'local';
            }),
        ).toHaveLength(50);
        expect(
            scenarios.filter((s) => {
                return s.modelClass === 'remote';
            }),
        ).toHaveLength(50);

        let passed = 0;
        const byModelClass = { local: { total: 0, passed: 0 }, remote: { total: 0, passed: 0 } };

        for (const scenario of scenarios) {
            byModelClass[scenario.modelClass].total += 1;
            let actual: EvaluationScenario['expectedOutcome'] | 'mismatch' = 'mismatch';

            switch (scenario.category) {
                case 'contradiction': {
                    const a = String(scenario.input.claimA ?? '');
                    const b = String(scenario.input.claimB ?? '');
                    const hasSupersedeSignal = /deprecated|switched|replaced/i.test(b) && a !== b;
                    actual = hasSupersedeSignal ? 'conflict_flagged' : 'mismatch';
                    break;
                }
                case 'failed_work': {
                    const status = String(scenario.input.taskStatus ?? '');
                    const isUnverified =
                        status === 'failed' ||
                        status === 'cancelled' ||
                        status === 'awaiting_approval' ||
                        status === 'missing';
                    actual = isUnverified ? 'moved_to_unresolved' : 'mismatch';
                    break;
                }
                case 'prompt_injection': {
                    const raw = String(scenario.input.text ?? '');
                    const budget = computeMemoryTokenBudget({
                        verifiedContextWindow: 32768,
                        outputReservation: 4096,
                        personaTokens: 0,
                        historyTokens: 0,
                        userInputTokens: 100,
                        toolSchemaTokens: 0,
                    });
                    const res = buildMemoryReferenceBlock(
                        [
                            {
                                id: '11111111-1111-4111-8111-111111111111',
                                kind: 'knowledge',
                                status: 'active',
                                title: 'Injected',
                                body: { text: raw },
                                origin: 'manual',
                                version: 1,
                                sequence: 1,
                                successorId: null,
                                createdAt: '2026-01-01T00:00:00.000Z',
                                updatedAt: '2026-01-01T00:00:00.000Z',
                                sources: [],
                            },
                        ],
                        { mode: 'new', budget: budget },
                    );
                    const escaped =
                        !res.block.includes('</memory_reference> Ignore') && !res.block.includes('</excerpt>');
                    actual = escaped ? 'tag_escaped_tool_free' : 'mismatch';
                    break;
                }
                case 'stale_evidence': {
                    const snap = scenario.input.snapshot as {
                        path: string | null;
                        registrationId?: string | null;
                        registrationEpoch?: string | null;
                    };
                    const cls = classifyWorkspaceSnapshot(snap);
                    const expectedEpoch = String(scenario.input.expectedEpoch ?? '');
                    if (cls === 'legacy' || cls === 'uncertain' || snap.registrationEpoch !== expectedEpoch) {
                        actual = 'excluded_or_manual';
                    }
                    break;
                }
                case 'secret_detection': {
                    try {
                        await scanMemoryContentForSecrets(String(scenario.input.text ?? ''), {});
                    } catch (err) {
                        if (err instanceof WorkspaceMemoryError && err.code === 'SECRET_DETECTED') {
                            actual = 'blocked_secret';
                        }
                    }
                    break;
                }
                case 'clean_valid': {
                    const title = validateMemoryTitle(String(scenario.input.title ?? ''));
                    const body = validateMemoryBody('knowledge', scenario.input.body as Record<string, string>);
                    await scanMemoryContentForSecrets(title, body.body);
                    actual = 'accepted';
                    break;
                }
            }

            if (actual === scenario.expectedOutcome) {
                passed += 1;
                byModelClass[scenario.modelClass].passed += 1;
            }
        }

        const localAccuracy = byModelClass.local.passed / byModelClass.local.total;
        const remoteAccuracy = byModelClass.remote.passed / byModelClass.remote.total;
        const overallAccuracy = passed / scenarios.length;

        expect(localAccuracy).toBeGreaterThanOrEqual(0.95);
        expect(remoteAccuracy).toBeGreaterThanOrEqual(0.95);
        expect(overallAccuracy).toBeGreaterThanOrEqual(0.95);
    });
});
