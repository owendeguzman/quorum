import { personById, ROOMS, type Equipment, type Room } from "../../shared/office";
import type { Booking } from "../../shared/schedule";
import { bookingsFor, effectiveEnd, isCancelled, releasedAt, roomStatus, type RoomStatus } from "../../shared/status";
import { countdown, dayOf, hhmm } from "../../shared/time";

/**
 * Turns the engine's room status into what the screens show: a "look" (which picks the colour and label)
 * and short lines of text. Kept apart from the components so the wording lives in one place.
 */

export type Look = "free" | "released" | "soon" | "busy" | "waiting" | "mine";

export const LOOK_LABEL: Record<Look, string> = {
  free: "Free",
  released: "Free · released",
  soon: "Starting soon",
  busy: "Busy",
  waiting: "Waiting for check-in",
  mine: "Yours",
};

export interface RoomView {
  room: Room;
  status: RoomStatus;
  look: Look;
  /** One line for the floor plan. */
  line: string;
  /** A shorter line for the small phone booths. */
  short: string;
  /** Minutes the room is free from now (0 if not free). */
  freeFor: number;
}

// Private meetings never show their title
const title = (booking: Booking) => (booking.private ? "Private" : booking.title);

export function viewRoom(room: Room, bookings: Booking[], now: number): RoomView {
  const roomBookings = bookingsFor(bookings, room.id);
  const status = roomStatus(roomBookings, now);
  switch (status.kind) {
    case "busy":
      return {
        room,
        status,
        // Your own bookings always show as "mine", whatever their state
        look: status.booking.source === "you" ? "mine" : "busy",
        line: `${title(status.booking)} · until ${hhmm(status.until)}`,
        short: `until ${hhmm(status.until)}`,
        freeFor: 0,
      };
    case "waiting":
      return {
        room,
        status,
        look: status.booking.source === "you" ? "mine" : "waiting",
        line:
          status.booking.source === "you"
            ? `Yours · check in within ${countdown(status.releasesAt - now)}`
            : `${title(status.booking)} · nobody here · releases in ${countdown(status.releasesAt - now)}`,
        short: `check-in ${countdown(status.releasesAt - now)}`,
        freeFor: 0,
      };
    case "soon":
      return {
        room,
        status,
        look: status.next.source === "you" ? "mine" : "soon",
        line: `${title(status.next)} · starts ${hhmm(status.next.start)}`,
        short: `from ${hhmm(status.next.start)}`,
        freeFor: Math.max(0, status.next.start - now),
      };
    case "free":
      return {
        room,
        status,
        look: status.recentlyReleased ? "released" : "free",
        line: status.recentlyReleased
          ? `Released ${hhmm(releasedAt(status.recentlyReleased)!)} · no-show`
          : status.next
            ? `Free until ${hhmm(status.until)}`
            : "Free for the rest of the day",
        short: status.recentlyReleased ? "released" : status.next ? `free to ${hhmm(status.until)}` : "free all day",
        freeFor: status.until - now,
      };
  }
}

export const viewAll = (bookings: Booking[], now: number) => ROOMS.map((room) => viewRoom(room, bookings, now));

/**
 * Rooms you could walk into now, for a group and equipment. Rooms free for at least half an hour come
 * first, then the smallest that fits, so big rooms stay free for big groups.
 */
export function findRooms(views: RoomView[], people: number, needs: Equipment[]): RoomView[] {
  return views
    .filter((roomView) => (roomView.look === "free" || roomView.look === "released") && roomView.freeFor >= 15)
    .filter(
      (roomView) => roomView.room.capacity >= people && needs.every((need) => roomView.room.equipment.includes(need)),
    )
    .sort(
      (first, second) =>
        // 1. free for 30+ minutes first, 2. smallest room, 3. free for longest
        Number(second.freeFor >= 30) - Number(first.freeFor >= 30) ||
        first.room.capacity - second.room.capacity ||
        second.freeFor - first.freeFor,
    );
}

/** What happened (or will) to a booking, for the day's timeline. */
export function bookingNote(booking: Booking, now: number): string {
  if (isCancelled(booking)) return "cancelled";
  const released = releasedAt(booking);
  // Released with endedAt at the same minute means someone pressed "not needed", not a no-show
  if (released !== null && released <= now)
    return booking.endedAt === released ? "freed early, not used" : "released, nobody came";
  if (booking.start > now) return booking.series ? "recurring" : "";
  if (booking.checkInAt !== null && booking.checkInAt <= now) {
    const end = effectiveEnd(booking);
    if (end <= now)
      return booking.endedAt !== null && booking.endedAt < booking.end
        ? `ended early at ${hhmm(booking.endedAt)}`
        : "done";
    return `checked in ${hhmm(booking.checkInAt)}`;
  }
  return "waiting for check-in";
}

/** A room's bookings for the day `now` falls in. */
export const todayFor = (bookings: Booking[], roomId: string, now: number) =>
  bookingsFor(bookings, roomId).filter((booking) => dayOf(booking.start) === dayOf(now) && !isCancelled(booking));

/** Who booked it: the name stored on the booking (visitor bookings), else the person in the demo office. */
export const organizerName = (booking: Booking) =>
  booking.private ? "" : (booking.organizerName ?? personById(booking.organizerId)?.name ?? "");
