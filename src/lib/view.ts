import { personById, ROOMS, type Equipment, type Room } from "../../shared/office";
import type { Booking } from "../../shared/schedule";
import { bookingsFor, effectiveEnd, isCancelled, releasedAt, roomStatus, type RoomStatus } from "../../shared/status";
import { countdown, dayOf, hhmm } from "../../shared/time";

/**
 * Turns the engine's room status into what the screens show: a state for the colour, and short lines of
 * text. Kept apart from the components so the wording is in one place.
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

const title = (b: Booking) => (b.private ? "Private" : b.title);

export function viewRoom(room: Room, bookings: Booking[], now: number): RoomView {
  const own = bookingsFor(bookings, room.id);
  const status = roomStatus(own, now);
  switch (status.kind) {
    case "busy":
      return {
        room,
        status,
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
    .filter((v) => (v.look === "free" || v.look === "released") && v.freeFor >= 15)
    .filter((v) => v.room.capacity >= people && needs.every((n) => v.room.equipment.includes(n)))
    .sort(
      (a, b) =>
        Number(b.freeFor >= 30) - Number(a.freeFor >= 30) || a.room.capacity - b.room.capacity || b.freeFor - a.freeFor,
    );
}

/** What happened (or will) to a booking, for the day's timeline. */
export function bookingNote(b: Booking, now: number): string {
  if (isCancelled(b)) return "cancelled";
  const released = releasedAt(b);
  if (released !== null && released <= now)
    return b.endedAt === released ? "freed early, not used" : "released, nobody came";
  if (b.start > now) return b.series ? "recurring" : "";
  if (b.checkInAt !== null && b.checkInAt <= now) {
    const end = effectiveEnd(b);
    if (end <= now) return b.endedAt !== null && b.endedAt < b.end ? `ended early at ${hhmm(b.endedAt)}` : "done";
    return `checked in ${hhmm(b.checkInAt)}`;
  }
  return "waiting for check-in";
}

/** A room's bookings for the day `now` falls in. */
export const todayFor = (bookings: Booking[], roomId: string, now: number) =>
  bookingsFor(bookings, roomId).filter((b) => dayOf(b.start) === dayOf(now) && !isCancelled(b));

export const organizerName = (b: Booking) =>
  b.private ? "" : (b.organizerName ?? personById(b.organizerId)?.name ?? "");
