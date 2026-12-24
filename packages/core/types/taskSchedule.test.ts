import { describe, expect, it } from 'vitest';
import {
    areTaskSchedulesEqual,
    computeNextRunAt,
    formatTaskSchedule,
    normalizeTaskSchedule,
    parseScheduleTime,
} from './taskSchedule';

describe('taskSchedule helpers', () => {
    describe('parseScheduleTime', () => {
        it('parses valid 24-hour times', () => {
            expect(parseScheduleTime('00:00')).toEqual({ hour: 0, minute: 0 });
            expect(parseScheduleTime('09:30')).toEqual({ hour: 9, minute: 30 });
            expect(parseScheduleTime('23:59')).toEqual({ hour: 23, minute: 59 });
        });

        it('rejects malformed times', () => {
            expect(() => {
                return parseScheduleTime('24:00');
            }).toThrow('24-hour HH:mm');
            expect(() => {
                return parseScheduleTime('9:30');
            }).toThrow('24-hour HH:mm');
            expect(() => {
                return parseScheduleTime('12:60');
            }).toThrow('24-hour HH:mm');
        });
    });

    describe('normalizeTaskSchedule', () => {
        it('returns null for empty schedule and preserves once_now', () => {
            expect(normalizeTaskSchedule(null)).toBeNull();
            expect(normalizeTaskSchedule(undefined)).toBeNull();
            expect(normalizeTaskSchedule({ mode: 'once_now' })).toEqual({ mode: 'once_now' });
        });

        it('normalizes once_at ISO timestamps and rejects invalid dates', () => {
            expect(normalizeTaskSchedule({ mode: 'once_at', runAt: '2027-01-10T10:30:00Z' })).toEqual({
                mode: 'once_at',
                runAt: '2027-01-10T10:30:00.000Z',
            });
            expect(() => {
                return normalizeTaskSchedule({ mode: 'once_at', runAt: 'not-a-date' });
            }).toThrow('valid date and time');
        });

        it('deduplicates and sorts recurring weekdays and validates window bounds', () => {
            const normalized = normalizeTaskSchedule({
                mode: 'recurring',
                time: '09:15',
                daysOfWeek: [5, 1, 3, 1],
                startAt: '2027-01-01T00:00:00Z',
                endAt: '2027-01-31T23:59:00Z',
            });
            expect(normalized).toEqual({
                mode: 'recurring',
                time: '09:15',
                daysOfWeek: [1, 3, 5],
                startAt: '2027-01-01T00:00:00.000Z',
                endAt: '2027-01-31T23:59:00.000Z',
            });

            expect(() => {
                return normalizeTaskSchedule({
                    mode: 'recurring',
                    time: '09:15',
                    daysOfWeek: [],
                    startAt: '2027-01-01T00:00:00Z',
                    endAt: '2027-01-31T23:59:00Z',
                });
            }).toThrow('at least one day');

            expect(() => {
                return normalizeTaskSchedule({
                    mode: 'recurring',
                    time: '09:15',
                    daysOfWeek: [7],
                    startAt: '2027-01-01T00:00:00Z',
                    endAt: '2027-01-31T23:59:00Z',
                });
            }).toThrow('at least one day');

            expect(() => {
                return normalizeTaskSchedule({
                    mode: 'recurring',
                    time: '09:15',
                    daysOfWeek: [1],
                    startAt: '2027-02-01T00:00:00Z',
                    endAt: '2027-01-31T23:59:00Z',
                });
            }).toThrow('after start date and time');
        });
    });

    describe('areTaskSchedulesEqual', () => {
        it('compares all modes ignoring weekday ordering and ISO formatting differences', () => {
            expect(areTaskSchedulesEqual(null, undefined)).toBe(true);
            expect(areTaskSchedulesEqual(null, { mode: 'once_now' })).toBe(false);
            expect(areTaskSchedulesEqual({ mode: 'once_now' }, { mode: 'once_now' })).toBe(true);
            expect(
                areTaskSchedulesEqual(
                    { mode: 'once_at', runAt: '2027-01-10T10:30:00Z' },
                    { mode: 'once_at', runAt: '2027-01-10T10:30:00.000Z' },
                ),
            ).toBe(true);
            expect(
                areTaskSchedulesEqual(
                    {
                        mode: 'recurring',
                        time: '09:00',
                        daysOfWeek: [3, 1],
                        startAt: '2027-01-01T00:00:00Z',
                        endAt: '2027-01-31T00:00:00Z',
                    },
                    {
                        mode: 'recurring',
                        time: '09:00',
                        daysOfWeek: [1, 3, 1],
                        startAt: '2027-01-01T00:00:00.000Z',
                        endAt: '2027-01-31T00:00:00.000Z',
                    },
                ),
            ).toBe(true);
            expect(
                areTaskSchedulesEqual({ mode: 'once_now' }, { mode: 'once_at', runAt: '2027-01-10T10:30:00.000Z' }),
            ).toBe(false);
        });
    });

    describe('computeNextRunAt', () => {
        it('returns null for null and once_now schedules', () => {
            expect(computeNextRunAt(null)).toBeNull();
            expect(computeNextRunAt({ mode: 'once_now' })).toBeNull();
        });

        it('respects inclusive and exclusive bounds for once_at', () => {
            const target = new Date(2027, 0, 10, 10, 30, 0, 0);
            const schedule = { mode: 'once_at' as const, runAt: target.toISOString() };

            expect(computeNextRunAt(schedule, { after: target, inclusive: true })).toEqual(target);
            expect(computeNextRunAt(schedule, { after: target, inclusive: false })).toBeNull();
            expect(computeNextRunAt(schedule, { after: new Date(target.getTime() + 1000) })).toBeNull();
            expect(computeNextRunAt(schedule, { after: new Date(target.getTime() - 1000) })).toEqual(target);
        });

        it('finds the earliest matching weekday and local time inside the recurring window', () => {
            // 2027-01-04 is a Monday (day 1)
            const start = new Date(2027, 0, 4, 8, 0, 0, 0);
            const end = new Date(2027, 0, 15, 23, 59, 0, 0);
            const schedule = {
                mode: 'recurring' as const,
                time: '09:00',
                daysOfWeek: [1, 3, 5], // Mon, Wed, Fri
                startAt: start.toISOString(),
                endAt: end.toISOString(),
            };

            expect(computeNextRunAt(schedule, { after: new Date(2027, 0, 4, 7, 0, 0, 0) })).toEqual(
                new Date(2027, 0, 4, 9, 0, 0, 0),
            );
            expect(computeNextRunAt(schedule, { after: new Date(2027, 0, 4, 9, 0, 0, 0), inclusive: true })).toEqual(
                new Date(2027, 0, 4, 9, 0, 0, 0),
            );
            expect(computeNextRunAt(schedule, { after: new Date(2027, 0, 4, 9, 0, 0, 0), inclusive: false })).toEqual(
                new Date(2027, 0, 6, 9, 0, 0, 0), // Wednesday
            );
            expect(computeNextRunAt(schedule, { after: new Date(2027, 0, 16, 0, 0, 0, 0) })).toBeNull();
        });

        it('returns null when no selected weekday falls within the window', () => {
            // Tuesday 2027-01-05 to Thursday 2027-01-07, only Mondays selected
            const schedule = {
                mode: 'recurring' as const,
                time: '09:00',
                daysOfWeek: [1],
                startAt: new Date(2027, 0, 5, 0, 0, 0, 0).toISOString(),
                endAt: new Date(2027, 0, 7, 23, 59, 0, 0).toISOString(),
            };
            expect(computeNextRunAt(schedule, { after: new Date(2027, 0, 1, 0, 0, 0, 0) })).toBeNull();
        });
    });

    describe('formatTaskSchedule', () => {
        it('formats all schedule modes cleanly', () => {
            expect(formatTaskSchedule(null)).toBe('Manual');
            expect(formatTaskSchedule({ mode: 'once_now' })).toBe('Single execution, now');
            expect(formatTaskSchedule({ mode: 'once_at', runAt: '2027-01-10T10:30:00.000Z' })).toContain('Once on ');
            expect(formatTaskSchedule({ mode: 'once_at', runAt: 'invalid' })).toBe('Single execution (invalid date)');
            const recurring = formatTaskSchedule({
                mode: 'recurring',
                time: '09:00',
                daysOfWeek: [5, 1],
                startAt: '2027-01-01T00:00:00.000Z',
                endAt: '2027-01-31T00:00:00.000Z',
            });
            expect(recurring).toContain('Every Mon, Fri at 09:00');
        });
    });
});
