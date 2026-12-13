'use client';

import type { StoredPowerModeLayout } from 'core/types/power-mode';
import { useCallback, useEffect, useRef, useState } from 'react';
import { launchLayout, type PowerLayout } from './power-layout';
import { usePowerModeLayoutQuery, useSavePowerModeLayout } from './power-mode-api';

// Serialize revision-checked writes while keeping pending edits in memory.
export function usePowerLayout() {
    const { data: stored, error: loadError, isFetching, refetch } = usePowerModeLayoutQuery();
    const [persist] = useSavePowerModeLayout();
    const [layout, setLayout] = useState<PowerLayout | null>(null);
    const [saveStatus, setSaveStatus] = useState<'Saving' | 'Saved' | 'Not saved'>('Saving');
    const [conflict, setConflict] = useState<StoredPowerModeLayout | null>(null);
    const latest = useRef<StoredPowerModeLayout | null>(null);
    const pending = useRef(false);
    const inFlight = useRef<Promise<void> | null>(null);
    const conflictRef = useRef<StoredPowerModeLayout | null>(null);

    const update = useCallback((change: (previous: PowerLayout) => PowerLayout) => {
        const previous = latest.current;
        if (!previous) return;
        const next = change(previous.layout);
        if (next === previous.layout) return;
        latest.current = { ...previous, layout: next };
        pending.current = true;
        setLayout(next);
        if (!conflictRef.current) setSaveStatus('Saving');
    }, []);
    const save = useCallback(() => {
        if (inFlight.current) return inFlight.current;
        if (!pending.current || !latest.current || conflictRef.current) return Promise.resolve();
        const write = async () => {
            while (pending.current && latest.current) {
                const candidate = latest.current;
                const mutation = await persist(candidate);
                const result = 'data' in mutation ? mutation.data : undefined;
                if (result?.status === 'conflict' && result.stored) {
                    conflictRef.current = result.stored;
                    setConflict(result.stored);
                }
                if (result?.status !== 'saved') {
                    setSaveStatus('Not saved');
                    return;
                }
                pending.current = latest.current !== candidate;
                latest.current = { ...latest.current, revision: result.revision };
            }
            setSaveStatus('Saved');
        };
        inFlight.current = write().finally(() => {
            inFlight.current = null;
        });
        return inFlight.current;
    }, [persist]);

    const resolveConflict = (keepMine: boolean) => {
        const current = conflictRef.current;
        if (!current || !latest.current) return;
        conflictRef.current = null;
        setConflict(null);
        latest.current = keepMine ? { ...latest.current, revision: current.revision } : current;
        pending.current = keepMine;
        setLayout(latest.current.layout);
        setSaveStatus(keepMine ? 'Saving' : 'Saved');
        if (keepMine) void save();
    };

    useEffect(() => {
        if (latest.current || isFetching || loadError || stored === undefined) return;
        const chatId = new URLSearchParams(window.location.search).get('chat');
        const next = launchLayout(stored?.layout ?? null, chatId);
        latest.current = { layout: next, revision: stored?.revision ?? 0 };
        pending.current = next !== stored?.layout;
        setLayout(next);
        setSaveStatus(pending.current ? 'Saving' : 'Saved');
    }, [isFetching, loadError, stored]);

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
        loadError: loadError,
        refetch: refetch,
        update: update,
        save: save,
        saveStatus: saveStatus,
        conflict: conflict,
        resolveConflict: resolveConflict,
    };
}
