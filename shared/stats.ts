import { ROOMS } from "./office";
import type { Booking } from "./schedule";
import { effectiveEnd, isCancelled, releasedAt } from "./status";
import { DAY_END, DAY_START, dayOf, DAYS } from "./time";

/**
 * Facilities numbers: where booked room time goes. Everything counts only what has happened up to `now`,
 * so the numbers grow as the office clock runs. The whole week is generated in advance, so counting
 * anything after `now` would show the future (no-shows that haven't happened yet, for example).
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
  /** Share of rooms in use, by weekday (0 to 4) and hour (8 to 17). Null where that time hasn't happened yet. */
  heat: (number | null)[][];
}

/** How many minutes the spans [firstStart, firstEnd) and [secondStart, secondEnd) have in common. */
const overlap = (firstStart: number, firstEnd: number, secondStart: number, secondEnd: number) =>
  Math.max(0, Math.min(firstEnd, secondEnd) - Math.max(firstStart, secondStart));

/** Minutes someone was in the room, up to `now`. An early check-in only counts from the booked start. */
export function usedMinutes(booking: Booking, now: number): number {
  if (booking.checkInAt === null || booking.checkInAt > now) return 0;
  const from = Math.max(booking.start, booking.checkInAt);
  return Math.max(0, Math.min(effectiveEnd(booking), now) - from);
}

/** The middle value (the upper one of the two middles for an even count), or 0 for no values. */
const median = (values: number[]) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((smaller, larger) => smaller - larger);
  return sorted[Math.floor(sorted.length / 2)];
};

/** A one-line tip for a room. The first rule that matches wins, so no-shows outrank right-sizing. */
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
  // Only bookings that have started by `now`
  const inPeriod = bookings.filter(
    (booking) => !isCancelled(booking) && dayOf(booking.start) >= fromDay && booking.start < now,
  );

  const rooms: RoomStats[] = ROOMS.map((room) => {
    const roomBookings = inPeriod.filter((booking) => booking.roomId === room.id);
    const ghosts = roomBookings.filter((booking) => {
      const releaseTime = releasedAt(booking);
      return releaseTime !== null && releaseTime <= now;
    });
    // Group sizes only from meetings that actually happened; a ghost tells us nothing about group size
    const held = roomBookings.filter((booking) => !ghosts.includes(booking));
    const groupSizes = held.map((booking) => booking.attendeeIds.length);
    const typical = median(groupSizes);
    const underHalf = groupSizes.length
      ? groupSizes.filter((size) => size <= room.capacity / 2).length / groupSizes.length
      : 0;
    const ghostShare = roomBookings.length ? ghosts.length / roomBookings.length : 0;
    return {
      roomId: room.id,
      name: room.name,
      capacity: room.capacity,
      // Booked time counts the full booking, even if it was released or ended early
      bookedMinutes: roomBookings.reduce((sum, booking) => sum + (Math.min(booking.end, now) - booking.start), 0),
      usedMinutes: roomBookings.reduce((sum, booking) => sum + usedMinutes(booking, now), 0),
      bookings: roomBookings.length,
      ghosts: ghosts.length,
      typicalGroup: typical,
      underHalfShare: underHalf,
      suggestion: suggest(room.capacity, typical, underHalf, ghostShare, roomBookings.length),
    };
  });

  // Time given back by releases, and how much of it someone else then used
  let givenBack = 0;
  let rebooked = 0;
  for (const released of inPeriod) {
    const releaseTime = releasedAt(released);
    if (releaseTime === null || releaseTime > now) continue;
    // The freed stretch runs from the release to the booked end (or to now, if that's earlier)
    const freedUntil = Math.min(released.end, now);
    givenBack += Math.max(0, freedUntil - releaseTime);
    // Rebooked: any other booking in the same room that overlaps the freed stretch
    for (const other of inPeriod) {
      if (other.roomId !== released.roomId || other.id === released.id) continue;
      rebooked += overlap(releaseTime, freedUntil, other.start, Math.min(effectiveEnd(other), now));
    }
  }

  // Occupancy heat map: for each hour that has passed, the share of room-minutes someone was in a room
  // The heat map always covers the whole week, whatever the period. The hour that is under way is measured
  // only up to `now`, so it isn't diluted by minutes that haven't happened.
  const heat = DAYS.map((_, dayIndex) =>
    Array.from({ length: (DAY_END - DAY_START) / 60 }, (_, hourIndex) => {
      const from = dayIndex * 1440 + DAY_START + hourIndex * 60;
      const to = Math.min(from + 60, now);
      if (to <= from) return null;
      const roomMinutes = (to - from) * ROOMS.length;
      let occupied = 0;
      for (const booking of bookings) {
        if (isCancelled(booking) || booking.checkInAt === null || booking.checkInAt > now) continue;
        const occupiedFrom = Math.max(booking.start, booking.checkInAt);
        occupied += overlap(from, to, occupiedFrom, Math.min(effectiveEnd(booking), now));
      }
      return occupied / roomMinutes;
    }),
  );

  const sumOverRooms = (pick: (room: RoomStats) => number) => rooms.reduce((total, room) => total + pick(room), 0);
  return {
    period,
    now,
    bookedMinutes: sumOverRooms((room) => room.bookedMinutes),
    usedMinutes: sumOverRooms((room) => room.usedMinutes),
    bookings: sumOverRooms((room) => room.bookings),
    ghosts: sumOverRooms((room) => room.ghosts),
    givenBackMinutes: givenBack,
    rebookedMinutes: rebooked,
    rooms,
    heat,
  };
}
