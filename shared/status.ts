import type { Booking } from "./schedule";
import { DAY_END } from "./time";

/** A booking nobody has checked into is released this many minutes after it starts. */
export const RELEASE_AFTER = 10;
/** Check-in opens this many minutes before the start. */
export const CHECK_IN_OPENS = 5;
/** A room counts as "starting soon" this many minutes before its next booking. */
export const SOON = 15;
/** A released room is marked as such for this long, so people notice it came free. */
const RELEASED_NOTICE = 30;

/**
 * When a booking will be released automatically, else null.
 * Auto-release rule: if nobody has checked in by RELEASE_AFTER minutes after the start, the room is given
 * back. A check-in that is planned for later than that deadline is too late, so it counts as no check-in.
 */
export function releaseDeadline(booking: Booking): number | null {
  const deadline = booking.start + RELEASE_AFTER;
  return booking.checkInAt === null || booking.checkInAt > deadline ? deadline : null;
}

/** When the room actually becomes free from this booking: its end, or earlier if ended or released. */
export function effectiveEnd(booking: Booking): number {
  return Math.min(booking.end, booking.endedAt ?? Infinity, releaseDeadline(booking) ?? Infinity);
}

/** Only a cancellation made before the start counts; a meeting that has started is ended, not cancelled. */
export const isCancelled = (booking: Booking) => booking.cancelledAt !== null && booking.cancelledAt <= booking.start;

/** Whether the booking holds the room at office time `time`. */
export const isActiveAt = (booking: Booking, time: number) =>
  !isCancelled(booking) && booking.start <= time && time < effectiveEnd(booking);

/** Whether the booking was released for a no-show, and if so when. */
export function releasedAt(booking: Booking): number | null {
  if (isCancelled(booking)) return null;
  const deadline = releaseDeadline(booking);
  // Released automatically, unless someone ended the meeting before the deadline came
  if (deadline !== null && deadline <= (booking.endedAt ?? Infinity)) return deadline;
  // "We're not using it" on the panel: ended before anyone checked in
  if (booking.endedAt !== null && (booking.checkInAt === null || booking.checkInAt > booking.endedAt))
    return booking.endedAt;
  return null;
}

export type RoomStatus =
  | { kind: "busy"; booking: Booking; until: number }
  | { kind: "waiting"; booking: Booking; releasesAt: number }
  | { kind: "soon"; next: Booking }
  | { kind: "free"; until: number; next: Booking | null; recentlyReleased: Booking | null };

/**
 * What a room is doing at office time `now`, in order of priority:
 * busy (someone checked in), waiting (booked but nobody here yet), soon (next booking within SOON minutes),
 * otherwise free until the next booking today or closing time.
 */
export function roomStatus(roomBookings: Booking[], now: number): RoomStatus {
  const current = roomBookings.find((booking) => isActiveAt(booking, now));
  if (current) {
    const checkedIn = current.checkInAt !== null && current.checkInAt <= now;
    return checkedIn
      ? { kind: "busy", booking: current, until: effectiveEnd(current) }
      : { kind: "waiting", booking: current, releasesAt: current.start + RELEASE_AFTER };
  }

  const next =
    roomBookings
      .filter((booking) => !isCancelled(booking) && booking.start > now)
      .sort((earlier, later) => earlier.start - later.start)[0] ?? null;
  if (next && next.start - now <= SOON) return { kind: "soon", next };

  const dayEnd = Math.floor(now / 1440) * 1440 + DAY_END;
  // A booking tomorrow doesn't limit how long the room is free today
  const sameDayNext = next && Math.floor(next.start / 1440) === Math.floor(now / 1440) ? next : null;
  const recentlyReleased =
    roomBookings.find((booking) => {
      const releaseTime = releasedAt(booking);
      return releaseTime !== null && releaseTime <= now && now - releaseTime < RELEASED_NOTICE;
    }) ?? null;
  return { kind: "free", until: sameDayNext?.start ?? dayEnd, next: sameDayNext, recentlyReleased };
}

/** Bookings for one room, in the order given (the week is kept sorted by start time). */
export const bookingsFor = (bookings: Booking[], roomId: string) =>
  bookings.filter((booking) => booking.roomId === roomId);
