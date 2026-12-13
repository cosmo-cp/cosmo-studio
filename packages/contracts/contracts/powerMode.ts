import type { PowerModeLayoutRequest, PowerModeLayoutResult } from 'core/types/power-mode';

export interface PowerModeApi {
    layout(request: PowerModeLayoutRequest): Promise<PowerModeLayoutResult>;
}
