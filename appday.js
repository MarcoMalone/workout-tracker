// The app's day runs 4 am to 4 am local time (Marco, 2026-12-15): a workout or a PT
// tick at 12:30 am still belongs to the day before. Everything that asks "what day is
// it today?" goes through appNow(); real clock times (start/end of a workout) do not.
export const DAY_START_HOUR = 4;

// "Now", moved back so that its calendar date is the app day. Use its Y/M/D, never its time.
export function appNow(now = new Date()) {
  const d = new Date(now);
  d.setHours(d.getHours() - DAY_START_HOUR);
  return d;
}

// The app day as YYYY-MM-DD.
export function appDayKey(now = new Date()) {
  const d = appNow(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
