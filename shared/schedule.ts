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

/** Share of rooms in use by weekday × hour (08–17): Tuesday and Thursday mornings are the crunch. */
const BUSY: number[][] = [
  [0.2, 0.45, 0.7, 0.62, 0.4, 0.35, 0.55, 0.48, 0.25, 0.1],
  [0.3, 0.6, 0.92, 0.85, 0.5, 0.45, 0.72, 0.64, 0.3, 0.12],
  [0.25, 0.5, 0.66, 0.58, 0.38, 0.36, 0.6, 0.5, 0.22, 0.1],
  [0.32, 0.62, 0.95, 0.8, 0.48, 0.44, 0.7, 0.6, 0.28, 0.12],
  [0.18, 0.4, 0.52, 0.44, 0.3, 0.22, 0.35, 0.25, 0.1, 0.05],
];

/** People who book rooms and often don't show up. Every office has a few. */
const NO_SHOW_HABIT = new Set(["mathias-bruun", "ida-krogh", "peter-ravn"]);

interface Recurring {
  series: string;
  roomId: string;
  days: number[];
  start: string;
  minutes: number;
  team: Team;
  invited: number;
  attendance: number;
  hasAgenda: boolean;
}

const RECURRING: Recurring[] = [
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
const teamMembers = (team: Team) => PEOPLE.filter((p) => p.team === team);

/** Picks who's invited: the organizer, mostly their own team, sometimes someone from elsewhere. */
function invite(rng: Random, organizer: Person, count: number, isFree: (id: string) => boolean): string[] {
  const ids = [organizer.id];
  const own = teamMembers(organizer.team).filter((p) => p.id !== organizer.id);
  // Nobody is invited to two meetings at once; give up on a seat after a few tries rather than loop
  for (let tries = 0; ids.length < count && tries < 60; tries++) {
    const pool = rng.chance(0.7) && own.length ? own : PEOPLE;
    const candidate = rng.pick(pool).id;
    if (!ids.includes(candidate) && isFree(candidate)) ids.push(candidate);
  }
  return ids;
}

function attendees(rng: Random, invitedIds: string[], attendance: number): string[] {
  // The organizer always comes; each other invitee comes with the given probability
  return invitedIds.filter((_, i) => i === 0 || rng.chance(attendance));
}

/** How a meeting will go: when someone checks in (or nobody does), and whether it ends early. */
function behaviour(rng: Random, start: number, end: number, organizerId: string, room: Room) {
  const ghostChance = NO_SHOW_HABIT.has(organizerId) ? 0.55 : room.id === "brazil" ? 0.3 : 0.1;
  const ghost = rng.chance(ghostChance);
  const checkInAt = ghost ? null : start + rng.int(-3, 7);
  const endsEarly = !ghost && end - start >= 30 && rng.chance(0.2);
  return { checkInAt, endedAt: endsEarly ? end - rng.pick([5, 10, 15, 20]) : null };
}

/** A typical group size for a room: usually smaller than the room, which is what right-sizing is about. */
function groupSize(rng: Random, room: Room): number {
  if (room.capacity <= 2) return rng.pick([1, 2, 2]);
  const sizes = [2, 2, 3, 3, 4, 4, 5, 6, 8].filter((n) => n <= room.capacity);
  return rng.pick(sizes);
}

/** Generates the whole demo week. The same seed always gives the same week. */
export function generateWeek(seed: number): Booking[] {
  const rng = seeded(seed);
  const bookings: Booking[] = [];

  // Everyone's calendar, so no one is booked into two meetings at the same time
  const calendars = new Map<string, Array<[number, number]>>();
  const freeBetween = (start: number, end: number) => (id: string) =>
    !(calendars.get(id) ?? []).some(([from, to]) => from < end && start < to);
  const reserve = (ids: string[], start: number, end: number) =>
    ids.forEach((id) => calendars.set(id, [...(calendars.get(id) ?? []), [start, end]]));

  for (const r of RECURRING) {
    const room = ROOMS.find((x) => x.id === r.roomId)!;
    const organizer = teamMembers(r.team)[1];
    for (const day of r.days) {
      const start = day * 1440 + toMinute(r.start);
      const end = start + r.minutes;
      const invitedIds = invite(rng, organizer, Math.min(r.invited, room.capacity), freeBetween(start, end));
      reserve(invitedIds, start, end);
      bookings.push({
        id: `r-${day}-${r.roomId}-${toMinute(r.start)}`,
        roomId: r.roomId,
        organizerId: organizer.id,
        title: r.series,
        start,
        end,
        invitedIds,
        attendeeIds: attendees(rng, invitedIds, r.attendance),
        private: false,
        hasAgenda: r.hasAgenda,
        series: r.series,
        source: "sim",
        checkInAt: start + rng.int(-2, 3),
        endedAt: null,
        cancelledAt: null,
      });
    }
  }

  for (let day = 0; day < DAYS.length; day++) {
    for (const room of ROOMS) {
      const taken = bookings.filter((b) => b.roomId === room.id && Math.floor(b.start / 1440) === day);
      const isBooth = room.capacity <= 2;
      let cursor = day * 1440 + DAY_START;
      const dayEnd = day * 1440 + DAY_END;

      while (cursor < dayEnd - 15) {
        const clash = taken.find((b) => b.start <= cursor && cursor < b.end);
        if (clash) {
          cursor = clash.end;
          continue;
        }
        const hour = Math.floor((cursor % 1440) / 60) - 8;
        const busy = BUSY[day][Math.min(hour, 9)] * (isBooth ? 0.9 : 0.75);
        if (!rng.chance(busy * 0.5)) {
          cursor += 15;
          continue;
        }

        const nextTaken = taken.filter((b) => b.start > cursor).sort((a, b) => a.start - b.start)[0];
        const limit = Math.min(nextTaken?.start ?? dayEnd, dayEnd);
        const minutes = rng.pick(isBooth ? [15, 30, 30, 45, 60] : [30, 30, 45, 60, 60, 90]);
        const end = Math.min(cursor + minutes, limit);
        if (end - cursor < 15) {
          cursor += 15;
          continue;
        }

        const start = cursor;
        const isFree = freeBetween(start, end);
        const available = PEOPLE.filter((p) => isFree(p.id));
        if (!available.length) {
          cursor += 15;
          continue;
        }
        const organizer = rng.pick(available);
        const invitedIds = invite(rng, organizer, groupSize(rng, room), isFree);
        reserve(invitedIds, start, end);
        bookings.push({
          id: `s-${day}-${room.id}-${start % 1440}`,
          roomId: room.id,
          organizerId: organizer.id,
          title: invitedIds.length === 2 && rng.chance(0.5) ? "1:1" : rng.pick(TITLES[organizer.team]),
          start,
          end,
          invitedIds,
          attendeeIds: attendees(rng, invitedIds, 0.85),
          private: rng.chance(0.08),
          hasAgenda: rng.chance(0.7),
          source: "sim",
          ...behaviour(rng, start, end, organizer.id, room),
          cancelledAt: null,
        });
        cursor = end + rng.pick([0, 0, 15, 30]);
      }
    }
  }

  return bookings.sort((a, b) => a.start - b.start);
}

/** The seed every new sandbox uses, so the demo week is the same for every visitor. */
export const DEMO_SEED = 20261202;
