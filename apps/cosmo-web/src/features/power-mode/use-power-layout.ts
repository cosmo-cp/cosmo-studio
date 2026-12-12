'use client';

import { useAppDataSource } from '@/lib/store/hooks';
import type { StoredPowerModeLayout } from 'contracts/desktop-api';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LAYOUT_KEY, launchLayout, readLayout, type PowerLayout } from './power-layout';

type PendingLayout = { layout: PowerLayout; revision: number };

// Read a pending layout only from the active desktop database's recovery key.
function readRecovery(key: string): PendingLayout | null {
    try {
        const record = JSON.parse(localStorage.getItem(key) ?? 'null');
        const layout = readLayout(JSON.stringify(record?.layout ?? null));
        if (layout && Number.isInteger(record.revision) && record.revision >= 0) {
            return { layout: layout, revision: record.revision };
        }
    } catch {
        // Unavailable or malformed recovery storage cannot block database restoration.
    }
    return null;
}

// Recover unsaved changes after a reload and serialize revision-checked desktop writes.
export function usePowerLayout() {
    const backend = useAppDataSource();
    const persist = backend.powerModeLayout;
    const [layout, setLayout] = useState<PowerLayout | null>(null);
    const [saveStatus, setSaveStatus] = useState<'Saving' | 'Saved' | 'Not saved'>('Saving');
    const [conflict, setConflict] = useState<StoredPowerModeLayout | null>(null);
    const latest = useRef<PendingLayout | null>(null);
    const profile = useRef<string | null>(null);
    const pending = useRef(false);
    const inFlight = useRef<Promise<void> | null>(null);
    const conflictRef = useRef<StoredPowerModeLayout | null>(null);

    const cache = useCallback(() => {
        if (!profile.current) return;
        try {
            if (pending.current) localStorage.setItem(profile.current, JSON.stringify(latest.current));
            else localStorage.removeItem(profile.current);
        } catch {
            // The main process can still save when Chromium storage is unavailable.
        }
    }, []);
    const update = useCallback(
        (change: (previous: PowerLayout) => PowerLayout) => {
            const previous = latest.current;
            if (!previous) return;
            const next = change(previous.layout);
            if (next === previous.layout) return;
            latest.current = { ...previous, layout: next };
            pending.current = true;
            cache();
            setLayout(next);
            if (!conflictRef.current) setSaveStatus('Saving');
        },
        [cache],
    );
    const save = useCallback(() => {
        if (inFlight.current) return inFlight.current;
        if (!pending.current || !latest.current || conflictRef.current) return Promise.resolve();
        if (!persist || !profile.current) {
            setSaveStatus('Not saved');
            return Promise.resolve();
        }
        const write = async () => {
            while (pending.current && latest.current) {
                const candidate = latest.current;
                try {
                    const result = await persist({ action: 'save', ...candidate });
                    if (result.status === 'conflict' && result.stored) {
                        conflictRef.current = result.stored;
                        setConflict(result.stored);
                    }
                    if (result.status !== 'saved') {
                        setSaveStatus('Not saved');
                        return;
                    }
                    pending.current = latest.current !== candidate;
                    latest.current = { ...latest.current, revision: result.revision };
                    cache();
                } catch {
                    setSaveStatus('Not saved');
                    return;
                }
            }
            setSaveStatus('Saved');
        };
        inFlight.current = write().finally(() => {
            inFlight.current = null;
        });
        return inFlight.current;
    }, [cache, persist]);

    const resolveConflict = (keepMine: boolean) => {
        const current = conflictRef.current;
        if (!current || !latest.current) return;
        conflictRef.current = null;
        setConflict(null);
        latest.current = keepMine ? { ...latest.current, revision: current.revision } : current;
        pending.current = keepMine;
        cache();
        setLayout(latest.current.layout);
        setSaveStatus(keepMine ? 'Saving' : 'Saved');
        if (keepMine) void save();
    };

    useEffect(() => {
        let active = true;
        const load = async () => {
            const result = await persist?.({ action: 'get' }).catch(() => {
                return undefined;
            });
            if (!active) return;
            const stored = result?.status === 'loaded' ? result.stored : null;
            profile.current = result?.status === 'loaded' ? `${LAYOUT_KEY}:${result.profile}` : null;
            const recovery = profile.current ? readRecovery(profile.current) : null;
            const saved = recovery?.layout ?? stored?.layout ?? null;
            const chatId = new URLSearchParams(window.location.search).get('chat');
            const next = launchLayout(saved, chatId);
            latest.current = { layout: next, revision: recovery?.revision ?? stored?.revision ?? 0 };
            pending.current = !!recovery || next !== saved;
            if (recovery && stored && recovery.revision !== stored.revision) {
                conflictRef.current = stored;
                setConflict(stored);
            }
            cache();
            setLayout(next);
            setSaveStatus(
                profile.current && !conflictRef.current ? (pending.current ? 'Saving' : 'Saved') : 'Not saved',
            );
        };
        const flush = () => {
            void save();
        };
        void load();
        window.addEventListener('pagehide', flush);
        return () => {
            active = false;
            window.removeEventListener('pagehide', flush);
            flush();
        };
    }, [cache, persist, save]);

    useEffect(() => {
        if (!layout) return;
        const timeout = window.setTimeout(() => {
            return void save();
        }, 500);
        return () => {
            return window.clearTimeout(timeout);
        };
    }, [layout, save]);

    return {
        layout: layout,
        update: update,
        save: save,
        saveStatus: saveStatus,
        conflict: conflict,
        resolveConflict: resolveConflict,
    };
}
