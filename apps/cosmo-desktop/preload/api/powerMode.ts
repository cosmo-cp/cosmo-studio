import { ipcRenderer } from 'electron';
import type { PowerModeLayoutRequest } from 'core/types/power-mode';
import type { PowerModeApi } from 'contracts/contracts/powerMode';

export const powerModeApi: PowerModeApi = {
    layout: (request: PowerModeLayoutRequest) => {
        return ipcRenderer.invoke('powerMode:layout', request);
    },
};
