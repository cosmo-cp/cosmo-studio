import { ipcRenderer } from 'electron';
import type { WebSearchConfigSaveInput } from 'core/dto';
import type { WebSearchProviderTypeEnum } from 'core/database/schema/webSearchConfigSchema';
import type { WebSearchApi } from 'contracts/contracts/webSearch';

export const webSearchApi: WebSearchApi = {
    getConfig: (type: WebSearchProviderTypeEnum) => {
        return ipcRenderer.invoke('webSearch:getConfig', type);
    },
    saveConfig: (input: WebSearchConfigSaveInput) => {
        return ipcRenderer.invoke('webSearch:saveConfig', input);
    },
    deleteConfig: (type: WebSearchProviderTypeEnum) => {
        return ipcRenderer.invoke('webSearch:deleteConfig', type);
    },
};
