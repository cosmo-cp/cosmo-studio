'use client';

import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { TaskSchedule } from 'core/dto';
import {
    areTaskSchedulesEqual,
    computeNextRunAt,
    normalizeTaskSchedule,
    WEEKDAY_OPTIONS,
} from 'core/types/taskSchedule';
import { CalendarClock } from 'lucide-react';
import { useId } from 'react';

export type TaskScheduleMode = 'none' | TaskSchedule['mode'];

export interface TaskScheduleDraft {
    mode: TaskScheduleMode;
    runAt: string;
    time: string;
    daysOfWeek: number[];
    startAt: string;
    endAt: string;
}

/** Format a Date into a local YYYY-MM-DDTHH:mm string for datetime-local inputs. */
export function toDateTimeLocalValue(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hour}:${minute}`;
}

/** Build sensible initial local-time defaults for a schedule form draft. */
export function createScheduleDraft(schedule?: TaskSchedule | null): TaskScheduleDraft {
    const defaultRunAt = new Date();
    defaultRunAt.setHours(defaultRunAt.getHours() + 1, 0, 0, 0);

    const defaultStart = new Date();
    defaultStart.setSeconds(0, 0);

    const defaultEnd = new Date(defaultStart);
    defaultEnd.setDate(defaultEnd.getDate() + 30);

    if (!schedule) {
        return {
            mode: 'none',
            runAt: toDateTimeLocalValue(defaultRunAt),
            time: '09:00',
            daysOfWeek: [1, 2, 3, 4, 5],
            startAt: toDateTimeLocalValue(defaultStart),
            endAt: toDateTimeLocalValue(defaultEnd),
        };
    }

    if (schedule.mode === 'once_now') {
        return {
            mode: 'once_now',
            runAt: toDateTimeLocalValue(defaultRunAt),
            time: '09:00',
            daysOfWeek: [1, 2, 3, 4, 5],
            startAt: toDateTimeLocalValue(defaultStart),
            endAt: toDateTimeLocalValue(defaultEnd),
        };
    }

    if (schedule.mode === 'once_at') {
        const parsed = new Date(schedule.runAt);
        return {
            mode: 'once_at',
            runAt: Number.isNaN(parsed.getTime()) ? toDateTimeLocalValue(defaultRunAt) : toDateTimeLocalValue(parsed),
            time: '09:00',
            daysOfWeek: [1, 2, 3, 4, 5],
            startAt: toDateTimeLocalValue(defaultStart),
            endAt: toDateTimeLocalValue(defaultEnd),
        };
    }

    const start = new Date(schedule.startAt);
    const end = new Date(schedule.endAt);
    return {
        mode: 'recurring',
        runAt: toDateTimeLocalValue(defaultRunAt),
        time: schedule.time,
        daysOfWeek: [...schedule.daysOfWeek].sort((a, b) => {
            return a - b;
        }),
        startAt: Number.isNaN(start.getTime()) ? toDateTimeLocalValue(defaultStart) : toDateTimeLocalValue(start),
        endAt: Number.isNaN(end.getTime()) ? toDateTimeLocalValue(defaultEnd) : toDateTimeLocalValue(end),
    };
}

/** Validate the schedule draft and compute the payload and next-run preview. */
export function resolveScheduleDraft(
    draft: TaskScheduleDraft,
    existingSchedule?: TaskSchedule | null,
    now: Date = new Date(),
): {
    schedule: TaskSchedule | null;
    nextRunAt: Date | null;
    error: string | null;
    unchanged: boolean;
} {
    if (draft.mode === 'none') {
        return {
            schedule: null,
            nextRunAt: null,
            error: null,
            unchanged: areTaskSchedulesEqual(existingSchedule, null),
        };
    }

    if (draft.mode === 'once_now') {
        return {
            schedule: { mode: 'once_now' },
            nextRunAt: null,
            error: null,
            unchanged: areTaskSchedulesEqual(existingSchedule, { mode: 'once_now' }),
        };
    }

    try {
        let rawSchedule: TaskSchedule;
        if (draft.mode === 'once_at') {
            if (!draft.runAt) {
                return { schedule: null, nextRunAt: null, error: 'Choose a date and time.', unchanged: false };
            }
            const parsed = new Date(draft.runAt);
            if (Number.isNaN(parsed.getTime())) {
                return { schedule: null, nextRunAt: null, error: 'Enter a valid date and time.', unchanged: false };
            }
            rawSchedule = { mode: 'once_at', runAt: parsed.toISOString() };
        } else {
            if (!draft.startAt || !draft.endAt) {
                return {
                    schedule: null,
                    nextRunAt: null,
                    error: 'Choose both start and end date and time.',
                    unchanged: false,
                };
            }
            const start = new Date(draft.startAt);
            const end = new Date(draft.endAt);
            if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
                return {
                    schedule: null,
                    nextRunAt: null,
                    error: 'Enter valid start and end dates and times.',
                    unchanged: false,
                };
            }
            rawSchedule = {
                mode: 'recurring',
                time: draft.time,
                daysOfWeek: draft.daysOfWeek,
                startAt: start.toISOString(),
                endAt: end.toISOString(),
            };
        }

        const normalized = normalizeTaskSchedule(rawSchedule);
        const unchanged = areTaskSchedulesEqual(existingSchedule, normalized);
        const nextRunAt = computeNextRunAt(normalized, { after: now, inclusive: true });

        if (!unchanged && normalized?.mode === 'once_at' && !nextRunAt) {
            return {
                schedule: normalized,
                nextRunAt: null,
                error: 'Scheduled date and time must be in the future.',
                unchanged: false,
            };
        }

        if (!unchanged && normalized?.mode === 'recurring' && !nextRunAt) {
            return {
                schedule: normalized,
                nextRunAt: null,
                error: 'No upcoming runs fall within the selected schedule window.',
                unchanged: false,
            };
        }

        return {
            schedule: normalized,
            nextRunAt: nextRunAt,
            error: null,
            unchanged: unchanged,
        };
    } catch (err) {
        return {
            schedule: null,
            nextRunAt: null,
            error: err instanceof Error ? err.message : 'Invalid schedule configuration.',
            unchanged: false,
        };
    }
}

interface TaskScheduleFieldsProps {
    value: TaskScheduleDraft;
    onChange: (next: TaskScheduleDraft) => void;
    existingSchedule?: TaskSchedule | null;
    disabled?: boolean;
}

const MODE_OPTIONS: { value: TaskScheduleMode; label: string; description: string }[] = [
    { value: 'none', label: 'Manual', description: 'Save without a schedule and run manually anytime.' },
    { value: 'once_now', label: 'Single execution, now', description: 'Run once immediately after saving.' },
    {
        value: 'once_at',
        label: 'Single execution on date and time',
        description: 'Run once at a specific local date and time.',
    },
    {
        value: 'recurring',
        label: 'Periodic execution',
        description: 'Run at a specific time on selected days within a start and end window.',
    },
];

/** Accessible form fields for configuring manual, immediate, one-time, or recurring task runs. */
export function TaskScheduleFields({ value, onChange, existingSchedule, disabled = false }: TaskScheduleFieldsProps) {
    const prefix = useId();
    const resolution = resolveScheduleDraft(value, existingSchedule);

    /** Toggle one weekday in the recurring selection while keeping values sorted. */
    const toggleDay = (day: number) => {
        const exists = value.daysOfWeek.includes(day);
        const nextDays = exists
            ? value.daysOfWeek.filter((d) => {
                  return d !== day;
              })
            : [...value.daysOfWeek, day].sort((a, b) => {
                  return a - b;
              });
        onChange({ ...value, daysOfWeek: nextDays });
    };

    return (
        <fieldset disabled={disabled} className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
            <legend className="flex items-center gap-1.5 px-1 text-sm font-medium text-foreground">
                <CalendarClock className="size-4 text-primary" aria-hidden="true" />
                <span>Schedule</span>
            </legend>

            <RadioGroup
                value={value.mode}
                onValueChange={(nextMode) => {
                    onChange({ ...value, mode: nextMode as TaskScheduleMode });
                }}
                aria-label="Execution schedule"
                className="grid gap-2"
            >
                {MODE_OPTIONS.map((option) => {
                    const optionId = `${prefix}-mode-${option.value}`;
                    const selected = value.mode === option.value;
                    return (
                        <label
                            key={option.value}
                            htmlFor={optionId}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 transition-colors ${
                                selected
                                    ? 'border-primary/70 bg-background'
                                    : 'border-border/70 bg-background/50 hover:bg-accent/40'
                            }`}
                        >
                            <RadioGroupItem
                                id={optionId}
                                value={option.value}
                                className="mt-0.5"
                                data-testid={`schedule-mode-${option.value}`}
                            />
                            <span className="min-w-0 space-y-0.5">
                                <span className="block text-sm font-medium leading-none">{option.label}</span>
                                <span className="block text-xs text-muted-foreground">{option.description}</span>
                            </span>
                        </label>
                    );
                })}
            </RadioGroup>

            {value.mode === 'once_at' && (
                <div className="space-y-1.5 pt-1">
                    <label htmlFor={`${prefix}-run-at`} className="text-xs font-medium text-foreground">
                        Run date and time
                    </label>
                    <Input
                        id={`${prefix}-run-at`}
                        type="datetime-local"
                        value={value.runAt}
                        onChange={(event) => {
                            onChange({ ...value, runAt: event.target.value });
                        }}
                        required
                        data-testid="schedule-run-at-input"
                    />
                </div>
            )}

            {value.mode === 'recurring' && (
                <div className="space-y-3 pt-1">
                    <div className="space-y-1.5">
                        <label htmlFor={`${prefix}-time`} className="text-xs font-medium text-foreground">
                            Execution time
                        </label>
                        <Input
                            id={`${prefix}-time`}
                            type="time"
                            value={value.time}
                            onChange={(event) => {
                                onChange({ ...value, time: event.target.value });
                            }}
                            required
                            className="w-40"
                            data-testid="schedule-time-input"
                        />
                    </div>

                    <div className="space-y-1.5">
                        <span className="block text-xs font-medium text-foreground">Days of the week</span>
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days of the week">
                            {WEEKDAY_OPTIONS.map((day) => {
                                const active = value.daysOfWeek.includes(day.value);
                                return (
                                    <button
                                        key={day.value}
                                        type="button"
                                        aria-pressed={active}
                                        aria-label={day.label}
                                        title={day.label}
                                        onClick={() => {
                                            toggleDay(day.value);
                                        }}
                                        data-testid={`schedule-day-${day.shortLabel.toLowerCase()}`}
                                        className={`h-8 min-w-10 rounded-md border px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                            active
                                                ? 'border-primary bg-primary text-primary-foreground'
                                                : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'
                                        }`}
                                    >
                                        {day.shortLabel}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="grid gap-3 @lg:grid-cols-2">
                        <div className="space-y-1.5">
                            <label htmlFor={`${prefix}-start-at`} className="text-xs font-medium text-foreground">
                                Start date and time
                            </label>
                            <Input
                                id={`${prefix}-start-at`}
                                type="datetime-local"
                                value={value.startAt}
                                onChange={(event) => {
                                    onChange({ ...value, startAt: event.target.value });
                                }}
                                required
                                data-testid="schedule-start-at-input"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label htmlFor={`${prefix}-end-at`} className="text-xs font-medium text-foreground">
                                End date and time
                            </label>
                            <Input
                                id={`${prefix}-end-at`}
                                type="datetime-local"
                                value={value.endAt}
                                onChange={(event) => {
                                    onChange({ ...value, endAt: event.target.value });
                                }}
                                required
                                data-testid="schedule-end-at-input"
                            />
                        </div>
                    </div>
                </div>
            )}

            {resolution.error ? (
                <p role="alert" className="text-xs text-destructive" data-testid="schedule-error">
                    {resolution.error}
                </p>
            ) : resolution.nextRunAt ? (
                <p className="text-xs text-muted-foreground" data-testid="schedule-next-run">
                    Next run:{' '}
                    <span className="font-medium text-foreground">{resolution.nextRunAt.toLocaleString()}</span>
                </p>
            ) : value.mode === 'once_now' ? (
                <p className="text-xs text-muted-foreground">Execution will start right after saving.</p>
            ) : null}
        </fieldset>
    );
}
