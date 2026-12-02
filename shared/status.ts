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

/** When a booking will be released automatically (if nobody checks in in time), else null. */
export function releaseDeadline(b: Booking): number | null {
  const deadline = b.start + RELEASE_AFTER;
  return b.checkInAt === null || b.checkInAt > deadline ? deadline : null;
}

/** When the room actually becomes free from this booking: its end, or earlier if ended or released. */
export function effectiveEnd(b: Booking): number {
  return Math.min(b.end, b.endedAt ?? Infinity, releaseDeadline(b) ?? Infinity);
}

export const isCancelled = (b: Booking) => b.cancelledAt !== null && b.cancelledAt <= b.start;

/** Whether the booking holds the room at time `t`. */
export const isActiveAt = (b: Booking, t: number) => !isCancelled(b) && b.start <= t && t < effectiveEnd(b);

/** Whether the booking was released for a no-show, and if so when. */
export function releasedAt(b: Booking): number | null {
  if (isCancelled(b)) return null;
  const deadline = releaseDeadline(b);
  if (deadline !== null && deadline <= (b.endedAt ?? Infinity)) return deadline;
  // "We're not using it" on the panel: ended before anyone checked in
  if (b.endedAt !== null && (b.checkInAt === null || b.checkInAt > b.endedAt)) return b.endedAt;
  return null;
}

export type RoomStatus =
  | { kind: "busy"; booking: Booking; until: number }
  | { kind: "waiting"; booking: Booking; releasesAt: number }
  | { kind: "soon"; next: Booking }
  | { kind: "free"; until: number; next: Booking | null; recentlyReleased: Booking | null };

/** What a room is doing at time `t`. */
export function roomStatus(roomBookings: Booking[], t: number): RoomStatus {
  const current = roomBookings.find((b) => isActiveAt(b, t));
  if (current) {
    const checkedIn = current.checkInAt !== null && current.checkInAt <= t;
    return checkedIn
      ? { kind: "busy", booking: current, until: effectiveEnd(current) }
      : { kind: "waiting", booking: current, releasesAt: current.start + RELEASE_AFTER };
  }

  const next = roomBookings.filter((b) => !isCancelled(b) && b.start > t).sort((a, b) => a.start - b.start)[0] ?? null;
  if (next && next.start - t <= SOON) return { kind: "soon", next };

  const dayEnd = Math.floor(t / 1440) * 1440 + DAY_END;
  const sameDayNext = next && Math.floor(next.start / 1440) === Math.floor(t / 1440) ? next : null;
  const recentlyReleased =
    roomBookings.find((b) => {
      const at = releasedAt(b);
      return at !== null && at <= t && t - at < RELEASED_NOTICE;
    }) ?? null;
  return { kind: "free", until: sameDayNext?.start ?? dayEnd, next: sameDayNext, recentlyReleased };
}

/** Bookings for one room, in time order. */
export const bookingsFor = (bookings: Booking[], roomId: string) => bookings.filter((b) => b.roomId === roomId);
