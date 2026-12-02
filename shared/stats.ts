import { ROOMS } from "./office";
import type { Booking } from "./schedule";
import { effectiveEnd, isCancelled, releasedAt } from "./status";
import { DAY_END, DAY_START, dayOf, DAYS } from "./time";

/**
 * Facilities numbers: where booked room time goes. Everything counts only what has happened up to `now`,
 * so the numbers grow as the office clock runs.
 *
 * - booked: time rooms were booked for (the part that has passed)
 * - used: time someone was actually in the room (from check-in until the meeting ended)
 * - ghost: a booking nobody checked into, released automatically or by "We're not using it"
 * - given back: booked time that came free because of a release, and how much of it was rebooked
 */

export type Period = "today" | "week";

export interface RoomStats {
  roomId: string;
  name: string;
  capacity: number;
  bookedMinutes: number;
  usedMinutes: number;
  bookings: number;
  ghosts: number;
  /** Middle value of how many people came. */
  typicalGroup: number;
  /** Share of bookings where at most half the seats were used. */
  underHalfShare: number;
  suggestion: string;
}

export interface FacilitiesStats {
  period: Period;
  now: number;
  bookedMinutes: number;
  usedMinutes: number;
  bookings: number;
  ghosts: number;
  givenBackMinutes: number;
  rebookedMinutes: number;
  rooms: RoomStats[];
  /** Share of rooms in use, by weekday (0–4) and hour (8–17). Null where that time hasn't happened yet. */
  heat: (number | null)[][];
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Minutes someone was in the room, up to `now`. */
export function usedMinutes(b: Booking, now: number): number {
  if (b.checkInAt === null || b.checkInAt > now) return 0;
  const from = Math.max(b.start, b.checkInAt);
  return Math.max(0, Math.min(effectiveEnd(b), now) - from);
}

const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

function suggest(capacity: number, typical: number, underHalf: number, ghostShare: number, count: number): string {
  if (count < 3) return "Not enough meetings yet to say.";
  if (ghostShare >= 0.25) return "Often booked and never used. Remind people to check in, or shorten the release time.";
  if (capacity >= 6 && underHalf >= 0.5)
    return `Usually ${typical} people in ${capacity} seats. Nudge small groups to smaller rooms, or split it.`;
  if (capacity <= 2 && typical >= 2) return "Right size, well used.";
  if (underHalf <= 0.2) return "Right size: groups fill it.";
  return "About right.";
}

export function facilitiesStats(bookings: Booking[], now: number, period: Period): FacilitiesStats {
  const fromDay = period === "today" ? dayOf(now) : 0;
  const inPeriod = bookings.filter((b) => !isCancelled(b) && dayOf(b.start) >= fromDay && b.start < now);

  const rooms: RoomStats[] = ROOMS.map((room) => {
    const own = inPeriod.filter((b) => b.roomId === room.id);
    const ghosts = own.filter((b) => {
      const at = releasedAt(b);
      return at !== null && at <= now;
    });
    const held = own.filter((b) => !ghosts.includes(b));
    const groups = held.map((b) => b.attendeeIds.length);
    const typical = median(groups);
    const underHalf = groups.length ? groups.filter((n) => n <= room.capacity / 2).length / groups.length : 0;
    return {
      roomId: room.id,
      name: room.name,
      capacity: room.capacity,
      bookedMinutes: own.reduce((sum, b) => sum + (Math.min(b.end, now) - b.start), 0),
      usedMinutes: own.reduce((sum, b) => sum + usedMinutes(b, now), 0),
      bookings: own.length,
      ghosts: ghosts.length,
      typicalGroup: typical,
      underHalfShare: underHalf,
      suggestion: suggest(room.capacity, typical, underHalf, own.length ? ghosts.length / own.length : 0, own.length),
    };
  });

  // Time given back by releases, and how much of it someone else then used
  let givenBack = 0;
  let rebooked = 0;
  for (const b of inPeriod) {
    const at = releasedAt(b);
    if (at === null || at > now) continue;
    const freedUntil = Math.min(b.end, now);
    givenBack += Math.max(0, freedUntil - at);
    for (const other of inPeriod) {
      if (other.roomId !== b.roomId || other.id === b.id) continue;
      rebooked += overlap(at, freedUntil, other.start, Math.min(effectiveEnd(other), now));
    }
  }

  // Occupancy heat map: for each hour that has passed, the share of room-minutes someone was in a room
  const heat = DAYS.map((_, day) =>
    Array.from({ length: (DAY_END - DAY_START) / 60 }, (_, h) => {
      const from = day * 1440 + DAY_START + h * 60;
      const to = Math.min(from + 60, now);
      if (to <= from) return null;
      const roomMinutes = (to - from) * ROOMS.length;
      let occupied = 0;
      for (const b of bookings) {
        if (isCancelled(b) || b.checkInAt === null || b.checkInAt > now) continue;
        occupied += overlap(from, to, Math.max(b.start, b.checkInAt), Math.min(effectiveEnd(b), now));
      }
      return occupied / roomMinutes;
    }),
  );

  const sum = (pick: (r: RoomStats) => number) => rooms.reduce((total, r) => total + pick(r), 0);
  return {
    period,
    now,
    bookedMinutes: sum((r) => r.bookedMinutes),
    usedMinutes: sum((r) => r.usedMinutes),
    bookings: sum((r) => r.bookings),
    ghosts: sum((r) => r.ghosts),
    givenBackMinutes: givenBack,
    rebookedMinutes: rebooked,
    rooms,
    heat,
  };
}
