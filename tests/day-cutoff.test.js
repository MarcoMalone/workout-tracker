import { describe, it, expect } from 'vitest';
import { appNow, appDayKey } from '../appday.js';
import { lateNightDate, mergeDayTicks } from '../migrate-data.js';
import { sessionTimes } from '../ui-log.js';

describe('4 am day cutoff', () => {
  it('12:30 am Tuesday is still Monday; 4:00 am is Tuesday', () => {
    expect(appDayKey(new Date(2026, 11, 15, 0, 30))).toBe('2026-12-14');
    expect(appDayKey(new Date(2026, 11, 15, 3, 59))).toBe('2026-12-14');
    expect(appDayKey(new Date(2026, 11, 15, 4, 0))).toBe('2026-12-15');
    expect(appDayKey(new Date(2026, 11, 14, 23, 0))).toBe('2026-12-14');
    expect(appNow(new Date(2026, 11, 15, 1, 0)).getDay()).toBe(1); // Monday
  });
  it('session times before 4 am on a dated session land the morning after', () => {
    const { startedAt, finishedAt } = sessionTimes('2026-12-14', '00:05', '01:10', null);
    expect(new Date(startedAt).getDate()).toBe(15);
    expect(finishedAt - startedAt).toBe(65 * 60000);
    const late = sessionTimes('2026-12-14', '23:30', '00:45', null);
    expect(late.finishedAt - late.startedAt).toBe(75 * 60000);
    const day = sessionTimes('2026-12-14', '18:00', '19:00', null);
    expect(new Date(day.startedAt).getDate()).toBe(14);
  });
  it('backfill moves only workouts started midnight to 4 am and dated that calendar day', () => {
    const at = (h, m = 0) => new Date(2026, 11, 15, h, m).getTime();
    expect(lateNightDate({ date: '2026-12-15', startedAt: at(0, 10) })).toBe('2026-12-14');
    expect(lateNightDate({ date: '2026-12-15', startedAt: at(5) })).toBe(null);
    expect(lateNightDate({ date: '2026-12-14', startedAt: at(0, 10) })).toBe(null);
    expect(lateNightDate({ date: '2026-12-15' })).toBe(null);
    expect(lateNightDate({ date: '2026-03-01', startedAt: new Date(2026, 2, 1, 1).getTime() })).toBe('2026-02-28');
  });
  it('PT ticks merge into the day before without duplicates', () => {
    const out = mergeDayTicks({ '2026-12-14': ['pt-1', 'pt-2'], '2026-12-15': ['pt-2', 'pt-3'] }, '2026-12-15', '2026-12-14');
    expect(out).toEqual({ '2026-12-14': ['pt-1', 'pt-2', 'pt-3'] });
    expect(mergeDayTicks({ '2026-12-14': ['pt-1'] }, '2026-12-15', '2026-12-14')).toBe(null);
  });
});
