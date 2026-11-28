import type { GuardrailsConfigView, GuardrailsConfigSaveInput, GuardrailsEvaluateResult } from 'core/dto';

export interface GuardrailsApi {
    getConfig(): Promise<GuardrailsConfigView>;
    saveConfig(input: GuardrailsConfigSaveInput): Promise<GuardrailsConfigView>;
    evaluate(text: string): Promise<GuardrailsEvaluateResult>;
}
