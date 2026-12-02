/**
 * Office time.
 *
 * The demo office runs one working week, Monday to Friday, 08:00 to 18:00. Times are stored as minutes
 * since Monday 00:00 ("week minutes"), so Tuesday 09:52 is 1 * 1440 + 9 * 60 + 52 = 2032.
 *
 * The office clock only counts working time: when it passes 18:00 it jumps to 08:00 the next day, so a
 * visitor never watches an empty office overnight. Working time is counted in "work minutes" (0 = Monday
 * 08:00, 600 = Tuesday 08:00) and converted to week minutes for display and booking.
 */

export const DAY_START = 8 * 60;
export const DAY_END = 18 * 60;
export const WORK_MINUTES_PER_DAY = DAY_END - DAY_START;
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"] as const;
export const WEEK_WORK_MINUTES = WORK_MINUTES_PER_DAY * DAYS.length;

/** Work minute -> week minute. Clamped to the week, so the clock stops at Friday 17:59. */
export function weekMinuteFromWork(workMinute: number): number {
  const clamped = Math.min(Math.max(workMinute, 0), WEEK_WORK_MINUTES - 1);
  const day = Math.floor(clamped / WORK_MINUTES_PER_DAY);
  return day * 1440 + DAY_START + (clamped % WORK_MINUTES_PER_DAY);
}

/** Week minute -> work minute. A time outside office hours snaps to that day's opening or closing. */
export function workFromWeekMinute(weekMinute: number): number {
  const day = Math.floor(weekMinute / 1440);
  const minuteOfDay = Math.min(Math.max(weekMinute % 1440, DAY_START), DAY_END);
  return day * WORK_MINUTES_PER_DAY + (minuteOfDay - DAY_START);
}

export const dayOf = (weekMinute: number) => Math.floor(weekMinute / 1440);
export const minuteOfDay = (weekMinute: number) => weekMinute % 1440;

/** "09:05" */
export function hhmm(weekMinute: number): string {
  const minutesIntoDay = Math.floor(minuteOfDay(weekMinute));
  const hours = Math.floor(minutesIntoDay / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutesIntoDay % 60).padStart(2, "0")}`;
}

/** "Tue 09:05" */
export function dayTime(weekMinute: number): string {
  return `${DAYS[dayOf(weekMinute)] ?? "Fri"} ${hhmm(weekMinute)}`;
}

/** "4:05" for a span of minutes (fractions of a minute are shown as seconds) */
export function countdown(minutes: number): string {
  const seconds = Math.max(0, Math.ceil(minutes * 60));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The office clock. Instead of ticking, it's an anchor: "at real time `anchorRealMs` the office was at
 * work minute `anchorWork`, and it runs `speed` office minutes per real minute". Anyone can work out the
 * office time from that, so the server never has to run a timer and every screen agrees on the time.
 */
export interface OfficeClock {
  anchorRealMs: number;
  anchorWork: number;
  /** Office minutes per real minute. 0 = paused. */
  speed: number;
}

export const SPEEDS = [0, 1, 10, 60] as const;

/** The office time (work minutes) at real time `realMs`. */
export function workNow(clock: OfficeClock, realMs: number): number {
  const elapsedRealMinutes = (realMs - clock.anchorRealMs) / 60_000;
  return Math.min(clock.anchorWork + elapsedRealMinutes * clock.speed, WEEK_WORK_MINUTES - 1);
}

/** The same clock, re-anchored at `realMs` with a new speed, so the office time doesn't jump. */
export function withSpeed(clock: OfficeClock, speed: number, realMs: number): OfficeClock {
  return { anchorRealMs: realMs, anchorWork: workNow(clock, realMs), speed };
}

/** Where a new sandbox starts: Tuesday 09:40, just before the busiest hour of the week. */
export const START_WORK = workFromWeekMinute(1 * 1440 + 9 * 60 + 40);
