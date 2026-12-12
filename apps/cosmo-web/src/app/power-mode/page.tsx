import { PowerModeWorkspace } from '@/features/power-mode/power-mode-workspace';
import Link from 'next/link';

export default function Page() {
    if (process.env.NEXT_PUBLIC_COSMO_BACKEND === 'http') return <Link href="/chat/">Return to chat</Link>;
    return <PowerModeWorkspace />;
}
