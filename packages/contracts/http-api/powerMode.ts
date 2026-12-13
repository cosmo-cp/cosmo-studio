import type { PowerModeLayoutRequest, PowerModeLayoutResult } from 'core/types/power-mode';
import type { PowerModeApi } from '../contracts/powerMode';
import { callRpc } from './common';

export const powerModeHttpApi: PowerModeApi = {
    layout: (request: PowerModeLayoutRequest) => {
        return callRpc<PowerModeLayoutResult>('powerMode', 'layout', [request]);
    },
};
