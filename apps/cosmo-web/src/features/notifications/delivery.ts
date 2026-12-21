import type { Notice } from 'core/types/notifications';

export const channels = ['toast', 'system'] as const;
export const groups = ['Chat', 'Agents', 'Tasks', 'Workflows', 'Decisions', 'Outcomes', 'Failures'] as const;
export type Channel = (typeof channels)[number];
export type Group = (typeof groups)[number];
const key = 'cosmo.notifications.v1';

// Keep interruption preferences on this installation.
export function enabled(channel: Channel, group: Group) {
    try {
        const value = localStorage.getItem(key + '.' + channel + '.' + group);
        return value === null ? channel === 'toast' : value === 'true';
    } catch {
        return channel === 'toast';
    }
}

// Apply feature and category mutes independently.
export function delivery(item: Notice, focused: boolean, matching: boolean, blocked: boolean, allowed = enabled) {
    if (focused && matching && !blocked) return 'inline';
    const channel = focused ? 'toast' : 'system';
    const feature = item.taskId ? 'Tasks' : item.runId ? 'Workflows' : item.kind === 'agent' ? 'Agents' : 'Chat';
    const category = item.pending
        ? 'Decisions'
        : item.kind.endsWith('Error') || item.kind === 'handoff'
          ? 'Failures'
          : 'Outcomes';
    return allowed(channel, feature) && allowed(channel, category) ? channel : 'inbox';
}

// Save one preference without overwriting other tabs' choices.
export function configure(channel: Channel, group: Group, value: boolean) {
    localStorage.setItem(key + '.' + channel + '.' + group, String(value));
}

// Serialize competing tabs and remember presentation across reloads.
export async function claim(id: number, present: () => void) {
    const attempt = () => {
        const storage = key + '.shown';
        const ids: number[] = JSON.parse(localStorage.getItem(storage) ?? '[]');
        if (ids.includes(id)) return;
        present();
        localStorage.setItem(storage, JSON.stringify([id, ...ids.slice(0, 255)]));
    };
    if (navigator.locks) await navigator.locks.request(key, attempt);
    else attempt();
}

// Announce foreground presence so a background tab cannot race the matching view.
export function trackFocus() {
    const owner = crypto.randomUUID();
    const storage = key + '.foreground';
    const update = () => {
        try {
            if (document.hasFocus() && document.visibilityState === 'visible')
                localStorage.setItem(storage, JSON.stringify({ owner: owner, time: Date.now() }));
            else if (JSON.parse(localStorage.getItem(storage) ?? 'null')?.owner === owner)
                localStorage.removeItem(storage);
        } catch {
            /* Missing storage leaves the durable inbox available. */
        }
    };
    update();
    const interval = setInterval(update, 1000);
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    document.addEventListener('visibilitychange', update);
    return () => {
        clearInterval(interval);
        window.removeEventListener('focus', update);
        window.removeEventListener('blur', update);
        document.removeEventListener('visibilitychange', update);
    };
}

// Expire a closed tab's last heartbeat after two missed intervals.
export function foregroundExists() {
    try {
        return Date.now() - (JSON.parse(localStorage.getItem(key + '.foreground') ?? 'null')?.time ?? 0) < 2500;
    } catch {
        return false;
    }
}
