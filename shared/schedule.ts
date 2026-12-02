import { PEOPLE, ROOMS, type Person, type Room, type Team } from "./office";
import { seeded, type Random } from "./random";
import { DAY_END, DAY_START, DAYS } from "./time";

/**
 * A booking. Times are week minutes (see time.ts).
 *
 * Simulated bookings also carry how the meeting will actually go (who checks in and when, whether it ends
 * early). That's decided up front from the seed, and only "happens" once the office clock gets there, so
 * the whole week is known in advance and any moment of it can be calculated without running a loop.
 */
export interface Booking {
  id: string;
  roomId: string;
  organizerId: string;
  /** For bookings made by a visitor: the name of the signed-in person. */
  organizerName?: string;
  title: string;
  start: number;
  end: number;
  /** Everyone invited, organizer first. */
  invitedIds: string[];
  /** Who will turn up. A subset of invitedIds. */
  attendeeIds: string[];
  private: boolean;
  hasAgenda: boolean;
  /** Set for recurring meetings, e.g. "Product standup". */
  series?: string;
  source: "sim" | "you";
  /** When someone checks in. Null: nobody comes (a ghost booking, released automatically). */
  checkInAt: number | null;
  /** When the meeting ends if earlier than booked. */
  endedAt: number | null;
  /** Set if cancelled before it started. */
  cancelledAt: number | null;
}

const TITLES: Record<Team, string[]> = {
  Product: ["Roadmap sync", "User interview", "Spec review", "1:1", "Prioritisation", "Research readout"],
  Engineering: ["Architecture chat", "Incident review", "Pairing", "1:1", "Tech debt triage", "Code review"],
  Sales: ["Pipeline review", "Customer call", "Demo prep", "1:1", "Deal review", "Partner call"],
  "Customer Success": ["Customer check-in", "Onboarding call", "Escalation", "1:1", "Renewal review", "Support sync"],
  Operations: ["Budget review", "Vendor call", "Hiring sync", "1:1", "Office planning", "Payroll check"],
};

/**
 * Share of rooms in use by weekday (rows, Mon to Fri) and hour (columns, 08 to 17). Tuesday and Thursday
 * mornings are the crunch. Used as the chance that a free room gets a booking at that time.
 */
const BUSY: number[][] = [
  [0.2, 0.45, 0.7, 0.62, 0.4, 0.35, 0.55, 0.48, 0.25, 0.1],
  [0.3, 0.6, 0.92, 0.85, 0.5, 0.45, 0.72, 0.64, 0.3, 0.12],
  [0.25, 0.5, 0.66, 0.58, 0.38, 0.36, 0.6, 0.5, 0.22, 0.1],
  [0.32, 0.62, 0.95, 0.8, 0.48, 0.44, 0.7, 0.6, 0.28, 0.12],
  [0.18, 0.4, 0.52, 0.44, 0.3, 0.22, 0.35, 0.25, 0.1, 0.05],
];

/** People who book rooms and often don't show up. Every office has a few. */
const NO_SHOW_HABIT = new Set(["mathias-bruun", "ida-krogh", "peter-ravn"]);

/** A meeting that repeats on the same days at the same time, like a standup. */
interface RecurringSeries {
  series: string;
  roomId: string;
  /** Weekdays it runs on, 0 = Monday. */
  days: number[];
  /** Start time as "HH:MM". */
  start: string;
  minutes: number;
  /** The organizing team. Its second member is the organizer. */
  team: Team;
  /** How many people to invite (capped by the room size). */
  invited: number;
  /** Chance that each invitee, other than the organizer, actually comes. */
  attendance: number;
  hasAgenda: boolean;
}

const RECURRING: RecurringSeries[] = [
  {
    series: "Product standup",
    roomId: "japan",
    days: [0, 1, 2, 3, 4],
    start: "09:00",
    minutes: 15,
    team: "Product",
    invited: 4,
    attendance: 1,
    hasAgenda: true,
  },
  {
    series: "Engineering standup",
    roomId: "kenya",
    days: [0, 1, 2, 3, 4],
    start: "09:00",
    minutes: 15,
    team: "Engineering",
    invited: 6,
    attendance: 0.95,
    hasAgenda: true,
  },
  {
    series: "Sales standup",
    roomId: "chile",
    days: [0, 1, 2, 3, 4],
    start: "09:00",
    minutes: 15,
    team: "Sales",
    invited: 4,
    attendance: 0.9,
    hasAgenda: true,
  },
  {
    series: "Sprint planning",
    roomId: "brazil",
    days: [0],
    start: "10:00",
    minutes: 120,
    team: "Engineering",
    invited: 8,
    attendance: 0.9,
    hasAgenda: true,
  },
  {
    series: "Roadmap review",
    roomId: "canada",
    days: [1],
    start: "10:00",
    minutes: 60,
    team: "Product",
    invited: 12,
    attendance: 0.5,
    hasAgenda: false,
  },
  {
    series: "Design review",
    roomId: "kenya",
    days: [3],
    start: "10:00",
    minutes: 60,
    team: "Product",
    invited: 6,
    attendance: 1,
    hasAgenda: true,
  },
  {
    series: "All-hands",
    roomId: "canada",
    days: [3],
    start: "15:00",
    minutes: 60,
    team: "Operations",
    invited: 14,
    attendance: 0.95,
    hasAgenda: true,
  },
];

const toMinute = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const teamMembers = (team: Team) => PEOPLE.filter((person) => person.team === team);

/** Picks who's invited: the organizer, mostly their own team, sometimes someone from elsewhere. */
function invite(random: Random, organizer: Person, count: number, isFree: (id: string) => boolean): string[] {
  const ids = [organizer.id];
  const ownTeam = teamMembers(organizer.team).filter((person) => person.id !== organizer.id);
  // Nobody is invited to two meetings at once. Give up on a seat after a few tries rather than loop forever,
  // so a busy hour can end up with a smaller meeting than asked for.
  for (let tries = 0; ids.length < count && tries < 60; tries++) {
    const pool = random.chance(0.7) && ownTeam.length ? ownTeam : PEOPLE;
    const candidate = random.pick(pool).id;
    if (!ids.includes(candidate) && isFree(candidate)) ids.push(candidate);
  }
  return ids;
}

function attendees(random: Random, invitedIds: string[], attendance: number): string[] {
  // The organizer (always first) always comes; each other invitee comes with the given probability
  return invitedIds.filter((_, index) => index === 0 || random.chance(attendance));
}

/**
 * How a meeting will go: when someone checks in (or nobody does), and whether it ends early.
 * A "ghost" is a booking nobody turns up to. People in NO_SHOW_HABIT ghost most often, and the Brazil room
 * is deliberately ghosted more than the other rooms.
 */
function behaviour(random: Random, start: number, end: number, organizerId: string, room: Room) {
  const ghostChance = NO_SHOW_HABIT.has(organizerId) ? 0.55 : room.id === "brazil" ? 0.3 : 0.1;
  const isGhost = random.chance(ghostChance);
  // People check in anywhere from 3 minutes early to 7 minutes late
  const checkInAt = isGhost ? null : start + random.int(-3, 7);
  const endsEarly = !isGhost && end - start >= 30 && random.chance(0.2);
  return { checkInAt, endedAt: endsEarly ? end - random.pick([5, 10, 15, 20]) : null };
}

/** A typical group size for a room: usually smaller than the room, which is what right-sizing is about. */
function groupSize(random: Random, room: Room): number {
  if (room.capacity <= 2) return random.pick([1, 2, 2]);
  const sizes = [2, 2, 3, 3, 4, 4, 5, 6, 8].filter((size) => size <= room.capacity);
  return random.pick(sizes);
}

/**
 * Generates the whole demo week. The same seed always gives the same week.
 *
 * Recurring meetings are placed first, then each room's remaining time is filled by walking through the day
 * in 15-minute steps and, at each free step, rolling for a new booking based on how busy that hour is.
 * Note: the order of random calls decides the week, so reordering anything here changes every booking.
 */
export function generateWeek(seed: number): Booking[] {
  const random = seeded(seed);
  const bookings: Booking[] = [];

  // Everyone's calendar, so no one is booked into two meetings at the same time
  const calendars = new Map<string, Array<[number, number]>>();
  const freeBetween = (start: number, end: number) => (id: string) =>
    !(calendars.get(id) ?? []).some(([from, to]) => from < end && start < to);
  const reserve = (ids: string[], start: number, end: number) =>
    ids.forEach((id) => calendars.set(id, [...(calendars.get(id) ?? []), [start, end]]));

  for (const recurring of RECURRING) {
    const room = ROOMS.find((candidate) => candidate.id === recurring.roomId)!;
    const organizer = teamMembers(recurring.team)[1];
    for (const day of recurring.days) {
      const start = day * 1440 + toMinute(recurring.start);
      const end = start + recurring.minutes;
      const inviteCount = Math.min(recurring.invited, room.capacity);
      const invitedIds = invite(random, organizer, inviteCount, freeBetween(start, end));
      reserve(invitedIds, start, end);
      bookings.push({
        id: `r-${day}-${recurring.roomId}-${toMinute(recurring.start)}`,
        roomId: recurring.roomId,
        organizerId: organizer.id,
        title: recurring.series,
        start,
        end,
        invitedIds,
        attendeeIds: attendees(random, invitedIds, recurring.attendance),
        private: false,
        hasAgenda: recurring.hasAgenda,
        series: recurring.series,
        source: "sim",
        // Recurring meetings always happen, with a check-in a little before or after the start
        checkInAt: start + random.int(-2, 3),
        endedAt: null,
        cancelledAt: null,
      });
    }
  }

  for (let day = 0; day < DAYS.length; day++) {
    for (const room of ROOMS) {
      const taken = bookings.filter(
        (booking) => booking.roomId === room.id && Math.floor(booking.start / 1440) === day,
      );
      const isBooth = room.capacity <= 2;
      let cursor = day * 1440 + DAY_START;
      const dayEnd = day * 1440 + DAY_END;

      while (cursor < dayEnd - 15) {
        // Skip over a recurring meeting already in the room
        const clash = taken.find((booking) => booking.start <= cursor && cursor < booking.end);
        if (clash) {
          cursor = clash.end;
          continue;
        }
        // Booths fill up a bit more than meeting rooms. Halving keeps the week from being wall to wall.
        const hourIndex = Math.floor((cursor % 1440) / 60) - 8;
        const busy = BUSY[day][Math.min(hourIndex, 9)] * (isBooth ? 0.9 : 0.75);
        if (!random.chance(busy * 0.5)) {
          cursor += 15;
          continue;
        }

        // A new booking can't run into the next recurring meeting or past closing time
        const nextTaken = taken
          .filter((booking) => booking.start > cursor)
          .sort((earlier, later) => earlier.start - later.start)[0];
        const limit = Math.min(nextTaken?.start ?? dayEnd, dayEnd);
        const minutes = random.pick(isBooth ? [15, 30, 30, 45, 60] : [30, 30, 45, 60, 60, 90]);
        const end = Math.min(cursor + minutes, limit);
        if (end - cursor < 15) {
          cursor += 15;
          continue;
        }

        const start = cursor;
        const isFree = freeBetween(start, end);
        const available = PEOPLE.filter((person) => isFree(person.id));
        if (!available.length) {
          cursor += 15;
          continue;
        }
        const organizer = random.pick(available);
        const invitedIds = invite(random, organizer, groupSize(random, room), isFree);
        reserve(invitedIds, start, end);
        bookings.push({
          id: `s-${day}-${room.id}-${start % 1440}`,
          roomId: room.id,
          organizerId: organizer.id,
          title: invitedIds.length === 2 && random.chance(0.5) ? "1:1" : random.pick(TITLES[organizer.team]),
          start,
          end,
          invitedIds,
          attendeeIds: attendees(random, invitedIds, 0.85),
          private: random.chance(0.08),
          hasAgenda: random.chance(0.7),
          source: "sim",
          ...behaviour(random, start, end, organizer.id, room),
          cancelledAt: null,
        });
        // Half the time, leave a 15 or 30 minute gap before the next possible booking
        cursor = end + random.pick([0, 0, 15, 30]);
      }
    }
  }

  return bookings.sort((earlier, later) => earlier.start - later.start);
}

/** The seed every new sandbox uses, so the demo week is the same for every visitor. */
export const DEMO_SEED = 20261202;
