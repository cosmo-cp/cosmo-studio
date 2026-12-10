import { useBackendMutation } from '@/lib/store/backend-hooks';
import { useAppDataSource } from '@/lib/store/hooks';

const errorMessage = 'Could not open the local file.';

// Keep native file opening available only when the active data source exposes it.
export function useOpenLocalFile() {
    const { openLocalFile } = useAppDataSource();
    const [open, { isLoading }] = useBackendMutation({
        errorMessage: errorMessage,
        run: async (api, url: string) => {
            if (!(await api.openLocalFile?.(url))) throw new Error(errorMessage);
        },
    });
    return { canOpen: Boolean(openLocalFile), open: open, isLoading: isLoading };
}
