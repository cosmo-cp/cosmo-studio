/** Shared, browser-safe task schedule types and pure scheduling helpers. */

export type TaskScheduleOnceNow = {
    mode: 'once_now';
};

export type TaskScheduleOnceAt = {
    mode: 'once_at';
    runAt: string;
};

export type TaskScheduleRecurring = {
    mode: 'recurring';
    time: string;
    daysOfWeek: number[];
    startAt: string;
    endAt: string;
};

export type TaskSchedule = TaskScheduleOnceNow | TaskScheduleOnceAt | TaskScheduleRecurring;

export const WEEKDAY_OPTIONS = [
    { value: 0, shortLabel: 'Sun', label: 'Sunday' },
    { value: 1, shortLabel: 'Mon', label: 'Monday' },
    { value: 2, shortLabel: 'Tue', label: 'Tuesday' },
    { value: 3, shortLabel: 'Wed', label: 'Wednesday' },
    { value: 4, shortLabel: 'Thu', label: 'Thursday' },
    { value: 5, shortLabel: 'Fri', label: 'Friday' },
    { value: 6, shortLabel: 'Sat', label: 'Saturday' },
] as const;

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Parse a timestamp string into a valid Date or throw a readable error. */
function parseTimestamp(value: string, label: string): Date {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        throw new Error(`${label} must be a valid date and time.`);
    }
    return parsed;
}

/** Parse a 24-hour HH:mm string into numeric hour and minute parts. */
export function parseScheduleTime(time: string): { hour: number; minute: number } {
    const match = TIME_PATTERN.exec(time);
    if (!match) {
        throw new Error('Execution time must use 24-hour HH:mm format.');
    }
    return { hour: Number(match[1]), minute: Number(match[2]) };
}

/** Validate and normalize a task schedule before persistence or evaluation. */
export function normalizeTaskSchedule(schedule: TaskSchedule | null | undefined): TaskSchedule | null {
    if (!schedule) {
        return null;
    }

    if (schedule.mode === 'once_now') {
        return { mode: 'once_now' };
    }

    if (schedule.mode === 'once_at') {
        const runAt = parseTimestamp(schedule.runAt, 'Scheduled date and time');
        return { mode: 'once_at', runAt: runAt.toISOString() };
    }

    const { hour, minute } = parseScheduleTime(schedule.time);
    const uniqueDays = [...new Set(schedule.daysOfWeek)].sort((a, b) => {
        return a - b;
    });
    if (
        uniqueDays.length === 0 ||
        uniqueDays.some((day) => {
            return !Number.isInteger(day) || day < 0 || day > 6;
        })
    ) {
        throw new Error('Select at least one day of the week.');
    }

    const startAt = parseTimestamp(schedule.startAt, 'Start date and time');
    const endAt = parseTimestamp(schedule.endAt, 'End date and time');
    if (endAt.getTime() <= startAt.getTime()) {
        throw new Error('End date and time must be after start date and time.');
    }

    return {
        mode: 'recurring',
        time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
        daysOfWeek: uniqueDays,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
    };
}

/** Compare two schedules after normalization to detect user-initiated schedule changes. */
export function areTaskSchedulesEqual(a: TaskSchedule | null | undefined, b: TaskSchedule | null | undefined): boolean {
    if (!a && !b) {
        return true;
    }
    if (!a || !b || a.mode !== b.mode) {
        return false;
    }
    if (a.mode === 'once_now' && b.mode === 'once_now') {
        return true;
    }
    if (a.mode === 'once_at' && b.mode === 'once_at') {
        return new Date(a.runAt).getTime() === new Date(b.runAt).getTime();
    }
    if (a.mode === 'recurring' && b.mode === 'recurring') {
        const daysA = [...new Set(a.daysOfWeek)].sort((x, y) => {
            return x - y;
        });
        const daysB = [...new Set(b.daysOfWeek)].sort((x, y) => {
            return x - y;
        });
        return (
            a.time === b.time &&
            daysA.length === daysB.length &&
            daysA.every((day, index) => {
                return day === daysB[index];
            }) &&
            new Date(a.startAt).getTime() === new Date(b.startAt).getTime() &&
            new Date(a.endAt).getTime() === new Date(b.endAt).getTime()
        );
    }
    return false;
}

/** Compute the next execution timestamp in local wall-clock time within the schedule bounds. */
export function computeNextRunAt(
    schedule: TaskSchedule | null | undefined,
    options?: { after?: Date; inclusive?: boolean },
): Date | null {
    const normalized = normalizeTaskSchedule(schedule);
    if (!normalized || normalized.mode === 'once_now') {
        return null;
    }

    const after = options?.after ?? new Date();
    const inclusive = options?.inclusive ?? true;

    if (normalized.mode === 'once_at') {
        const runAt = new Date(normalized.runAt);
        const isEligible = inclusive ? runAt.getTime() >= after.getTime() : runAt.getTime() > after.getTime();
        return isEligible ? runAt : null;
    }

    const { hour, minute } = parseScheduleTime(normalized.time);
    const startAt = new Date(normalized.startAt);
    const endAt = new Date(normalized.endAt);
    const effectiveStart = startAt.getTime() > after.getTime() ? startAt : after;

    if (effectiveStart.getTime() > endAt.getTime()) {
        return null;
    }

    const daySet = new Set(normalized.daysOfWeek);
    // Check up to 8 local calendar days because every weekday recurs within 7 days.
    for (let offset = 0; offset <= 7; offset++) {
        const candidate = new Date(
            effectiveStart.getFullYear(),
            effectiveStart.getMonth(),
            effectiveStart.getDate() + offset,
            hour,
            minute,
            0,
            0,
        );
        if (!daySet.has(candidate.getDay())) {
            continue;
        }
        const candidateMs = candidate.getTime();
        const meetsLowerBound =
            candidateMs >= startAt.getTime() &&
            (inclusive ? candidateMs >= after.getTime() : candidateMs > after.getTime());
        if (meetsLowerBound && candidateMs <= endAt.getTime()) {
            return candidate;
        }
    }

    return null;
}

/** Produce a concise human-readable label for a task schedule. */
export function formatTaskSchedule(schedule: TaskSchedule | null | undefined): string {
    if (!schedule) {
        return 'Manual';
    }
    if (schedule.mode === 'once_now') {
        return 'Single execution, now';
    }
    if (schedule.mode === 'once_at') {
        const date = new Date(schedule.runAt);
        if (Number.isNaN(date.getTime())) {
            return 'Single execution (invalid date)';
        }
        return `Once on ${date.toLocaleString()}`;
    }
    const dayLabels = [...new Set(schedule.daysOfWeek)]
        .sort((a, b) => {
            return a - b;
        })
        .map((day) => {
            return WEEKDAY_OPTIONS[day]?.shortLabel;
        })
        .filter(Boolean)
        .join(', ');
    const start = new Date(schedule.startAt);
    const end = new Date(schedule.endAt);
    const range =
        !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())
            ? `${start.toLocaleString()} – ${end.toLocaleString()}`
            : 'Invalid window';
    return `Every ${dayLabels || 'day'} at ${schedule.time} (${range})`;
}
