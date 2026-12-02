import { PEOPLE, type Team } from "./office";
import type { Booking } from "./schedule";
import { isCancelled, releasedAt } from "./status";
import { DAY_START, dayOf, DAYS, hhmm, minuteOfDay } from "./time";

/**
 * Meeting health: how much of a week goes to meetings, what they cost, and which ones could go.
 *
 * Privacy is the point of the design: personal numbers are only ever worked out for the person asking,
 * and a team lead sees team totals and averages, never anyone's calendar, and only for teams of at least
 * MIN_TEAM_SIZE people so no one can be picked out.
 */

/** A Danish full-time week. */
export const WORK_HOURS_PER_WEEK = 37;
/** Meetings closer together than this count as back-to-back. */
const BACK_TO_BACK_GAP = 5;
/** A free stretch at least this long counts as a focus block. */
const FOCUS_MINUTES = 120;
/** The last hour of the working day that counts for focus blocks (08:00–17:00). */
const FOCUS_DAY_END = 17 * 60;
export const MIN_TEAM_SIZE = 5;

export interface CalendarMeeting {
  start: number;
  end: number;
  title: string;
  backToBack: boolean;
}

export interface Recurring {
  series: string;
  when: string;
  invited: number;
  attending: number;
  costPerWeek: number;
  tip: string | null;
}

export interface PersonalHealth {
  name: string;
  meetingMinutes: number;
  shareOfWeek: number;
  cost: number;
  meetings: number;
  withoutAgenda: number;
  longestBackToBack: { minutes: number; day: number; from: number; to: number } | null;
  focusBlocks: number;
  bestFocusDay: number | null;
  days: CalendarMeeting[][];
  recurring: Recurring[];
}

export interface TeamHealth {
  team: Team;
  people: number;
  averageMeetingMinutes: number;
  averageShareOfWeek: number;
  cost: number;
  meetings: number;
  withoutAgenda: number;
  /** Bookings made by the team that nobody came to. */
  noShows: number;
  /** For each weekday and hour 08–17: the share of the team in meetings. Totals only. */
  busy: number[][];
  recurring: Recurring[];
}

/** Whether a booking has already been released for a no-show by `now` (the future isn't known yet). */
const wasNoShow = (b: Booking, now: number) => {
  const at = releasedAt(b);
  return at !== null && at <= now;
};

/** A person's meetings this week: the ones they're going to, minus any that turned out to be no-shows. */
export function meetingsOf(bookings: Booking[], personId: string, now: number): Booking[] {
  return bookings
    .filter((b) => !isCancelled(b) && b.attendeeIds.includes(personId) && !wasNoShow(b, now))
    .sort((a, b) => a.start - b.start);
}

const minutes = (b: Booking) => Math.min(b.end, b.endedAt ?? b.end) - b.start;
const costOf = (b: Booking, hourlyCost: number) => (minutes(b) / 60) * b.attendeeIds.length * hourlyCost;

function recurringFor(bookings: Booking[], hourlyCost: number, include: (b: Booking) => boolean): Recurring[] {
  // How often a series runs is a fact about the series, not about who's looking at it
  const occurrences = new Map<string, number>();
  for (const b of bookings)
    if (b.series && !isCancelled(b)) occurrences.set(b.series, (occurrences.get(b.series) ?? 0) + 1);
  const bySeries = new Map<string, Booking[]>();
  for (const b of bookings) {
    if (!b.series || isCancelled(b) || !include(b)) continue;
    bySeries.set(b.series, [...(bySeries.get(b.series) ?? []), b]);
  }
  return [...bySeries.entries()]
    .map(([series, items]) => {
      const first = items[0];
      const invited = first.invitedIds.length;
      const attending = Math.round(items.reduce((sum, b) => sum + b.attendeeIds.length, 0) / items.length);
      const share = attending / invited;
      const length = minutes(first);
      const cost = items.reduce((sum, b) => sum + costOf(b, hourlyCost), 0);
      const when =
        (occurrences.get(series) ?? 0) >= 5
          ? `daily, ${length} min`
          : `${DAYS[dayOf(first.start)]} ${hhmm(first.start)}, ${length} min`;
      let tip: string | null = null;
      if (share < 0.6)
        tip = `About ${invited - attending} of ${invited} invited don't come. Make it optional for them and share notes instead.`;
      else if (!first.hasAgenda) tip = "No agenda. Add one, or check whether it's still needed.";
      return { series, when, invited, attending, costPerWeek: Math.round(cost), tip };
    })
    .sort((a, b) => b.costPerWeek - a.costPerWeek);
}

export function personalHealth(bookings: Booking[], personId: string, hourlyCost: number, now: number): PersonalHealth {
  const person = PEOPLE.find((p) => p.id === personId)!;
  const mine = meetingsOf(bookings, personId, now);
  const days: CalendarMeeting[][] = DAYS.map(() => []);
  let longest: PersonalHealth["longestBackToBack"] = null;
  let focusBlocks = 0;
  let bestFocusDay: number | null = null;
  let bestFocusMinutes = -1;

  DAYS.forEach((_, day) => {
    const today = mine.filter((b) => dayOf(b.start) === day);
    // Back-to-back runs
    let runStart = 0;
    for (let i = 0; i < today.length; i++) {
      const touchesNext = i + 1 < today.length && today[i + 1].start - today[i].end <= BACK_TO_BACK_GAP;
      const touchesPrev = i > 0 && today[i].start - today[i - 1].end <= BACK_TO_BACK_GAP;
      days[day].push({
        start: today[i].start,
        end: today[i].end,
        title: today[i].title,
        backToBack: touchesNext || touchesPrev,
      });
      if (!touchesPrev) runStart = i;
      if (!touchesNext && i > runStart) {
        const span = today[i].end - today[runStart].start;
        if (!longest || span > longest.minutes)
          longest = { minutes: span, day, from: today[runStart].start, to: today[i].end };
      }
    }
    // Focus blocks: free stretches of two hours or more between 08:00 and 17:00
    let cursor = DAY_START;
    let free = 0;
    for (const b of [...today, null]) {
      const until = b ? Math.min(minuteOfDay(b.start), FOCUS_DAY_END) : FOCUS_DAY_END;
      if (until - cursor >= FOCUS_MINUTES) {
        focusBlocks++;
        free += until - cursor;
      }
      if (b) cursor = Math.max(cursor, minuteOfDay(b.end));
    }
    if (free > bestFocusMinutes) {
      bestFocusMinutes = free;
      bestFocusDay = day;
    }
  });

  const meetingMinutes = mine.reduce((sum, b) => sum + minutes(b), 0);
  return {
    name: person.name,
    meetingMinutes,
    shareOfWeek: meetingMinutes / (WORK_HOURS_PER_WEEK * 60),
    cost: Math.round(mine.reduce((sum, b) => sum + costOf(b, hourlyCost), 0)),
    meetings: mine.length,
    withoutAgenda: mine.filter((b) => !b.hasAgenda).length,
    longestBackToBack: longest,
    focusBlocks,
    bestFocusDay,
    days,
    recurring: recurringFor(bookings, hourlyCost, (b) => b.invitedIds.includes(personId)),
  };
}

/** Team totals. Null if the team is too small to show without pointing at individuals. */
export function teamHealth(bookings: Booking[], team: Team, hourlyCost: number, now: number): TeamHealth | null {
  const members = PEOPLE.filter((p) => p.team === team);
  if (members.length < MIN_TEAM_SIZE) return null;
  const ids = new Set(members.map((m) => m.id));
  const teamMeetings = bookings.filter(
    (b) => !isCancelled(b) && !wasNoShow(b, now) && b.attendeeIds.some((id) => ids.has(id)),
  );

  const perPerson = members.map((m) => meetingsOf(bookings, m.id, now).reduce((sum, b) => sum + minutes(b), 0));
  const average = perPerson.reduce((a, b) => a + b, 0) / members.length;

  const busy = DAYS.map((_, day) =>
    Array.from({ length: 10 }, (_, h) => {
      const from = day * 1440 + DAY_START + h * 60;
      const inMeeting = members.filter((m) =>
        teamMeetings.some((b) => b.attendeeIds.includes(m.id) && b.start < from + 60 && from < b.end),
      ).length;
      return inMeeting / members.length;
    }),
  );

  return {
    team,
    people: members.length,
    averageMeetingMinutes: Math.round(average),
    averageShareOfWeek: average / (WORK_HOURS_PER_WEEK * 60),
    cost: Math.round(teamMeetings.reduce((sum, b) => sum + costOf(b, hourlyCost), 0)),
    meetings: teamMeetings.length,
    withoutAgenda: teamMeetings.filter((b) => !b.hasAgenda).length,
    noShows: bookings.filter((b) => ids.has(b.organizerId) && !isCancelled(b) && wasNoShow(b, now)).length,
    busy,
    recurring: recurringFor(bookings, hourlyCost, (b) => b.invitedIds.some((id) => ids.has(id))),
  };
}
