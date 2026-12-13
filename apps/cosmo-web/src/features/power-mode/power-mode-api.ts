'use client';

import type { AppDataSource } from '@/lib/store/app-data-source';
import { useBackendMutation, useBackendQuery, type BackendCacheHelpers } from '@/lib/store/backend-hooks';
import type { PowerModeLayoutResult, StoredPowerModeLayout } from 'core/types/power-mode';

const layoutKey = 'power-mode-layout';

// Load the current revision whenever the workspace opens.
export function usePowerModeLayoutQuery() {
    return useBackendQuery(
        layoutKey,
        async (backend) => {
            const result = await backend.powerMode.layout({ action: 'get' });
            if (result.status !== 'loaded') throw new Error('Unable to load the Power Mode layout.');
            return result.stored;
        },
        { dedupingInterval: 0, revalidateOnMount: true },
    );
}

// Send the last known database revision with each save.
function saveLayout(backend: AppDataSource, input: StoredPowerModeLayout) {
    return backend.powerMode.layout({ action: 'save', ...input });
}

// Keep SWR in sync with the last layout confirmed by the database.
async function cacheSavedLayout(
    input: StoredPowerModeLayout,
    result: PowerModeLayoutResult,
    cache: BackendCacheHelpers,
) {
    if (result.status === 'saved') {
        await cache.setCachedValue(layoutKey, { layout: input.layout, revision: result.revision });
    } else if (result.status === 'conflict') {
        await cache.setCachedValue(layoutKey, result.stored);
    }
}

// Submit revision-checked writes through the shared mutation hook.
export function useSavePowerModeLayout() {
    return useBackendMutation({
        errorMessage: 'Unable to save the Power Mode layout.',
        run: saveLayout,
        revalidate: cacheSavedLayout,
    });
}
