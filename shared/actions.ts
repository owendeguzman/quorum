import { roomById, YOU } from "./office";
import type { Booking } from "./schedule";
import { CHECK_IN_OPENS, effectiveEnd, isActiveAt, isCancelled, RELEASE_AFTER } from "./status";
import { DAY_END, hhmm } from "./time";

/**
 * What a visitor can do. The browser sends one of these; the server checks it against the rules at the
 * current office time, stamps the time on it and stores it. Every screen then applies the stored list of
 * actions to the simulated week, so they all see the same office.
 */
export type Action =
  | { type: "book"; roomId: string; minutes: number; title?: string }
  | { type: "checkIn"; bookingId: string }
  | { type: "extend"; bookingId: string }
  | { type: "end"; bookingId: string }
  | { type: "release"; bookingId: string }
  | { type: "cancel"; bookingId: string };

/** An action as stored: stamped with the office time it happened (week minutes) and, for a booking, its id. */
export type StoredAction = Action & { at: number; id?: string; by?: string };

export const BOOKING_LENGTHS = [15, 30, 60];
const EXTEND_BY = 15;
const MAX_OWN_BOOKINGS = 3;

export type Check = { ok: true } | { ok: false; reason: string };
const refuse = (reason: string): Check => ({ ok: false, reason });
const allowed: Check = { ok: true };

/**
 * Is the room taken at any point in [from, to)? Future bookings count in full; current ones until their
 * effective end, so a released ghost booking no longer blocks the room.
 */
function clashes(
  bookings: Booking[],
  roomId: string,
  from: number,
  to: number,
  ignoreId?: string,
): Booking | undefined {
  return bookings.find(
    (booking) =>
      booking.roomId === roomId &&
      booking.id !== ignoreId &&
      !isCancelled(booking) &&
      booking.start < to &&
      from < effectiveEnd(booking),
  );
}

/** Checks an action against the rules at office time `now`. */
export function check(action: Action, bookings: Booking[], now: number): Check {
  // A new booking starts on the whole minute, so "book now" at 10:04:30 starts at 10:04
  const startMinute = Math.floor(now);
  const dayEnd = Math.floor(now / 1440) * 1440 + DAY_END;

  if (action.type === "book") {
    if (!roomById(action.roomId)) return refuse("That room doesn't exist.");
    if (!BOOKING_LENGTHS.includes(action.minutes)) return refuse("Book 15, 30 or 60 minutes.");
    const end = startMinute + action.minutes;
    if (end > dayEnd) return refuse("The office closes at 18:00.");
    const clash = clashes(bookings, action.roomId, startMinute, end);
    if (clash) return refuse(`It's booked from ${hhmm(clash.start)}.`);
    // Only bookings that haven't finished yet count towards the limit
    const ownActive = bookings.filter(
      (booking) => booking.source === "you" && !isCancelled(booking) && effectiveEnd(booking) > now,
    );
    if (ownActive.length >= MAX_OWN_BOOKINGS)
      return refuse(`You can hold at most ${MAX_OWN_BOOKINGS} bookings at a time.`);
    return allowed;
  }

  const booking = bookings.find((candidate) => candidate.id === action.bookingId);
  if (!booking || isCancelled(booking)) return refuse("That booking no longer exists.");

  switch (action.type) {
    case "checkIn": {
      if (booking.checkInAt !== null && booking.checkInAt <= now) return refuse("Already checked in.");
      if (now < booking.start - CHECK_IN_OPENS)
        return refuse(`Check-in opens at ${hhmm(booking.start - CHECK_IN_OPENS)}.`);
      // Too late once the release deadline has passed, or if the meeting was already ended or released.
      // Checking in early (before the start) is judged as if it were the start time.
      if (now >= booking.start + RELEASE_AFTER || !isActiveAt(booking, Math.max(now, booking.start)))
        return refuse("Too late: the room was released.");
      return allowed;
    }
    case "extend": {
      if (!isActiveAt(booking, now)) return refuse("Only a meeting that's on now can be extended.");
      const newEnd = booking.end + EXTEND_BY;
      if (newEnd > dayEnd) return refuse("The office closes at 18:00.");
      const clash = clashes(bookings, booking.roomId, booking.end, newEnd, booking.id);
      if (clash) return refuse(`The room is booked from ${hhmm(clash.start)}.`);
      return allowed;
    }
    case "end":
    case "release":
      return isActiveAt(booking, now) ? allowed : refuse("Only a meeting that's on now can be ended.");
    case "cancel":
      if (booking.source !== "you") return refuse("You can only cancel your own bookings.");
      return now < booking.start ? allowed : refuse("It has started. End it instead.");
  }
}

/**
 * Applies stored actions to the simulated week, giving the bookings as they are now.
 * Actions were already checked by the server when they happened, so they are applied without checking again.
 */
export function applyActions(week: Booking[], actions: StoredAction[]): Booking[] {
  // Copy the bookings so the generated week itself is never changed
  const bookings = week.map((booking) => ({ ...booking }));
  const byId = new Map(bookings.map((booking) => [booking.id, booking]));

  for (const action of actions) {
    if (action.type === "book") {
      const start = Math.floor(action.at);
      const booking: Booking = {
        id: action.id ?? `you-${start}-${action.roomId}`,
        roomId: action.roomId,
        organizerId: YOU.id,
        organizerName: action.by,
        title: action.title?.trim().slice(0, 60) || "Booked by you",
        start,
        end: start + action.minutes,
        invitedIds: [YOU.id],
        attendeeIds: [YOU.id],
        private: false,
        hasAgenda: false,
        source: "you",
        checkInAt: null,
        endedAt: null,
        cancelledAt: null,
      };
      bookings.push(booking);
      byId.set(booking.id, booking);
      continue;
    }
    const booking = byId.get(action.bookingId);
    if (!booking) continue;
    if (action.type === "checkIn") booking.checkInAt = action.at;
    if (action.type === "extend") booking.end += EXTEND_BY;
    if (action.type === "end" || action.type === "release") booking.endedAt = action.at;
    if (action.type === "cancel") booking.cancelledAt = action.at;
    // A meeting ended or released before its simulated check-in: nobody checks in after all
    const endsMeeting = action.type === "end" || action.type === "release";
    if (endsMeeting && booking.checkInAt !== null && booking.checkInAt > action.at) booking.checkInAt = null;
  }
  return bookings.sort((earlier, later) => earlier.start - later.start);
}

/**
 * Validates the shape of an action from the network. Returns null if it isn't one.
 * This only checks types and lengths; whether the action is allowed right now is up to `check`.
 */
export function parseAction(input: unknown): Action | null {
  if (typeof input !== "object" || input === null) return null;
  const fields = input as Record<string, unknown>;
  const isId = (value: unknown) => typeof value === "string" && value.length > 0 && value.length <= 80;
  switch (fields.type) {
    case "book":
      if (!isId(fields.roomId) || typeof fields.minutes !== "number") return null;
      if (fields.title !== undefined && (typeof fields.title !== "string" || fields.title.length > 60)) return null;
      return {
        type: "book",
        roomId: fields.roomId as string,
        minutes: fields.minutes,
        title: fields.title as string | undefined,
      };
    case "checkIn":
    case "extend":
    case "end":
    case "release":
    case "cancel":
      return isId(fields.bookingId) ? { type: fields.type, bookingId: fields.bookingId as string } : null;
    default:
      return null;
  }
}
