import type { CosmoApi } from 'contracts/api';
import type { DesktopApi } from 'contracts/desktop-api';

declare global {
    interface Window {
        api: CosmoApi & DesktopApi;
    }
}
