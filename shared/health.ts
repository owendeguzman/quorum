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
/** Meetings with a gap of this many minutes or less between them count as back-to-back. */
const BACK_TO_BACK_GAP = 5;
/** A free stretch at least this long counts as a focus block. */
const FOCUS_MINUTES = 120;
/** Focus blocks are only looked for between 08:00 and this time (17:00). */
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
  /** For each weekday and hour 08 to 17: the share of the team in meetings. Totals only. */
  busy: number[][];
  recurring: Recurring[];
}

/** Whether a booking has already been released for a no-show by `now` (the future isn't known yet). */
const wasNoShow = (booking: Booking, now: number) => {
  const releaseTime = releasedAt(booking);
  return releaseTime !== null && releaseTime <= now;
};

/** A person's meetings this week: the ones they're going to, minus any that turned out to be no-shows. */
export function meetingsOf(bookings: Booking[], personId: string, now: number): Booking[] {
  return bookings
    .filter((booking) => !isCancelled(booking) && booking.attendeeIds.includes(personId) && !wasNoShow(booking, now))
    .sort((earlier, later) => earlier.start - later.start);
}

/** How long a meeting took: the booked length, or less if it ended early. */
const minutes = (booking: Booking) => Math.min(booking.end, booking.endedAt ?? booking.end) - booking.start;
/** Cost = hours x people who came x hourly cost per person. */
const costOf = (booking: Booking, hourlyCost: number) =>
  (minutes(booking) / 60) * booking.attendeeIds.length * hourlyCost;

/** Recurring series that `include` picks, most expensive first, each with a tip if it looks wasteful. */
function recurringFor(bookings: Booking[], hourlyCost: number, include: (booking: Booking) => boolean): Recurring[] {
  // How often a series runs is a fact about the series, not about who's looking at it
  const occurrences = new Map<string, number>();
  for (const booking of bookings)
    if (booking.series && !isCancelled(booking))
      occurrences.set(booking.series, (occurrences.get(booking.series) ?? 0) + 1);
  const bySeries = new Map<string, Booking[]>();
  for (const booking of bookings) {
    if (!booking.series || isCancelled(booking) || !include(booking)) continue;
    bySeries.set(booking.series, [...(bySeries.get(booking.series) ?? []), booking]);
  }
  return [...bySeries.entries()]
    .map(([series, occurrencesSeen]) => {
      const first = occurrencesSeen[0];
      const invited = first.invitedIds.length;
      const totalAttending = occurrencesSeen.reduce((sum, booking) => sum + booking.attendeeIds.length, 0);
      const attending = Math.round(totalAttending / occurrencesSeen.length);
      const share = attending / invited;
      const length = minutes(first);
      const cost = occurrencesSeen.reduce((sum, booking) => sum + costOf(booking, hourlyCost), 0);
      // A series that runs every weekday is "daily"; anything else is described by its first occurrence
      const when =
        (occurrences.get(series) ?? 0) >= 5
          ? `daily, ${length} min`
          : `${DAYS[dayOf(first.start)]} ${hhmm(first.start)}, ${length} min`;
      // One tip per series at most: low attendance is checked before a missing agenda
      let tip: string | null = null;
      if (share < 0.6)
        tip = `About ${invited - attending} of ${invited} invited don't come. Make it optional for them and share notes instead.`;
      else if (!first.hasAgenda) tip = "No agenda. Add one, or check whether it's still needed.";
      return { series, when, invited, attending, costPerWeek: Math.round(cost), tip };
    })
    .sort((first, second) => second.costPerWeek - first.costPerWeek);
}

export function personalHealth(bookings: Booking[], personId: string, hourlyCost: number, now: number): PersonalHealth {
  const person = PEOPLE.find((candidate) => candidate.id === personId)!;
  const myMeetings = meetingsOf(bookings, personId, now);
  const days: CalendarMeeting[][] = DAYS.map(() => []);
  let longest: PersonalHealth["longestBackToBack"] = null;
  let focusBlocks = 0;
  let bestFocusDay: number | null = null;
  let bestFocusMinutes = -1;

  DAYS.forEach((_, day) => {
    const dayMeetings = myMeetings.filter((booking) => dayOf(booking.start) === day);

    // Back-to-back runs: a meeting is back-to-back if the one before or after it is at most
    // BACK_TO_BACK_GAP minutes away. A run is a chain of such meetings; we keep the longest one in the week.
    let runStartIndex = 0;
    for (let index = 0; index < dayMeetings.length; index++) {
      const meeting = dayMeetings[index];
      const nextMeeting = dayMeetings[index + 1];
      const previousMeeting = dayMeetings[index - 1];
      const touchesNext = index + 1 < dayMeetings.length && nextMeeting.start - meeting.end <= BACK_TO_BACK_GAP;
      const touchesPrevious = index > 0 && meeting.start - previousMeeting.end <= BACK_TO_BACK_GAP;
      days[day].push({
        start: meeting.start,
        end: meeting.end,
        title: meeting.title,
        backToBack: touchesNext || touchesPrevious,
      });
      if (!touchesPrevious) runStartIndex = index;
      // The run ends here; only a run of two or more meetings counts
      if (!touchesNext && index > runStartIndex) {
        const runStart = dayMeetings[runStartIndex].start;
        const span = meeting.end - runStart;
        if (!longest || span > longest.minutes) longest = { minutes: span, day, from: runStart, to: meeting.end };
      }
    }

    // Focus blocks: free stretches of FOCUS_MINUTES or more between 08:00 and FOCUS_DAY_END. Walk through the
    // day's meetings in order, measuring the gap from the end of the last meeting (`cursor`) to the next start.
    // The trailing null stands for the end of the focus day, so the gap after the last meeting counts too.
    let cursor = DAY_START;
    let freeMinutes = 0;
    for (const meeting of [...dayMeetings, null]) {
      const until = meeting ? Math.min(minuteOfDay(meeting.start), FOCUS_DAY_END) : FOCUS_DAY_END;
      if (until - cursor >= FOCUS_MINUTES) {
        focusBlocks++;
        freeMinutes += until - cursor;
      }
      // Math.max, because an overlapping meeting can end before the previous one does
      if (meeting) cursor = Math.max(cursor, minuteOfDay(meeting.end));
    }
    // The best focus day is the one with the most minutes in focus blocks (the earliest day wins a tie)
    if (freeMinutes > bestFocusMinutes) {
      bestFocusMinutes = freeMinutes;
      bestFocusDay = day;
    }
  });

  const meetingMinutes = myMeetings.reduce((sum, booking) => sum + minutes(booking), 0);
  return {
    name: person.name,
    meetingMinutes,
    shareOfWeek: meetingMinutes / (WORK_HOURS_PER_WEEK * 60),
    cost: Math.round(myMeetings.reduce((sum, booking) => sum + costOf(booking, hourlyCost), 0)),
    meetings: myMeetings.length,
    withoutAgenda: myMeetings.filter((booking) => !booking.hasAgenda).length,
    longestBackToBack: longest,
    focusBlocks,
    bestFocusDay,
    days,
    recurring: recurringFor(bookings, hourlyCost, (booking) => booking.invitedIds.includes(personId)),
  };
}

/** Team totals. Null if the team is too small to show without pointing at individuals. */
export function teamHealth(bookings: Booking[], team: Team, hourlyCost: number, now: number): TeamHealth | null {
  const members = PEOPLE.filter((person) => person.team === team);
  if (members.length < MIN_TEAM_SIZE) return null;
  const memberIds = new Set(members.map((member) => member.id));
  // Any meeting at least one team member went to
  const teamMeetings = bookings.filter(
    (booking) =>
      !isCancelled(booking) && !wasNoShow(booking, now) && booking.attendeeIds.some((id) => memberIds.has(id)),
  );

  // Per-person totals are only used for the average and are never returned
  const minutesPerMember = members.map((member) =>
    meetingsOf(bookings, member.id, now).reduce((sum, booking) => sum + minutes(booking), 0),
  );
  const average = minutesPerMember.reduce((total, memberMinutes) => total + memberMinutes, 0) / members.length;

  // For each hour, the share of members with any meeting overlapping that hour
  const busy = DAYS.map((_, dayIndex) =>
    Array.from({ length: 10 }, (_, hourIndex) => {
      const from = dayIndex * 1440 + DAY_START + hourIndex * 60;
      const inMeeting = members.filter((member) =>
        teamMeetings.some(
          (booking) => booking.attendeeIds.includes(member.id) && booking.start < from + 60 && from < booking.end,
        ),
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
    withoutAgenda: teamMeetings.filter((booking) => !booking.hasAgenda).length,
    noShows: bookings.filter(
      (booking) => memberIds.has(booking.organizerId) && !isCancelled(booking) && wasNoShow(booking, now),
    ).length,
    busy,
    recurring: recurringFor(bookings, hourlyCost, (booking) => booking.invitedIds.some((id) => memberIds.has(id))),
  };
}
