import { describe, expect, it } from "vitest";
import { applyActions, check, type StoredAction } from "./actions";
import { ROOMS } from "./office";
import { DEMO_SEED, generateWeek, type Booking } from "./schedule";
import { effectiveEnd, roomStatus } from "./status";
import { DAY_END, DAY_START, weekMinuteFromWork, workFromWeekMinute, workNow, withSpeed } from "./time";

const week = generateWeek(DEMO_SEED);
/** Week minute for a weekday (0 = Monday) and "HH:MM". */
const at = (day: number, hhmm: string) => day * 1440 + Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** A hand-made booking, so each rule can be tested on its own. */
const booking = (overrides: Partial<Booking> = {}): Booking => ({
  id: "b1",
  roomId: "india",
  organizerId: "lars-mikkelsen",
  title: "Test",
  start: at(1, "10:00"),
  end: at(1, "11:00"),
  invitedIds: ["lars-mikkelsen"],
  attendeeIds: ["lars-mikkelsen"],
  private: false,
  hasAgenda: true,
  source: "sim",
  checkInAt: null,
  endedAt: null,
  cancelledAt: null,
  ...overrides,
});

describe("office time", () => {
  it("skips nights: 18:00 Monday is followed by 08:00 Tuesday", () => {
    expect(weekMinuteFromWork(599)).toBe(at(0, "17:59"));
    expect(weekMinuteFromWork(600)).toBe(at(1, "08:00"));
    expect(workFromWeekMinute(at(1, "09:52"))).toBe(600 + 112);
  });

  it("runs at its speed and changing speed doesn't make the time jump", () => {
    const clock = { anchorRealMs: 0, anchorWork: 100, speed: 10 };
    expect(workNow(clock, 60_000)).toBe(110); // 1 real minute at 10x = 10 office minutes
    const paused = withSpeed(clock, 0, 60_000);
    expect(workNow(paused, 600_000)).toBe(110);
  });
});

describe("the simulated week", () => {
  it("is the same for the same seed", () => {
    expect(generateWeek(DEMO_SEED)).toEqual(week);
    expect(generateWeek(DEMO_SEED + 1)).not.toEqual(week);
  });

  it("never double-books a room and stays within office hours", () => {
    for (const room of ROOMS) {
      const roomBookings = week.filter((candidate) => candidate.roomId === room.id);
      // The week is sorted by start, so each booking must start after the previous one ends
      for (let index = 1; index < roomBookings.length; index++)
        expect(roomBookings[index].start).toBeGreaterThanOrEqual(roomBookings[index - 1].end);
      for (const roomBooking of roomBookings) {
        expect(roomBooking.start % 1440).toBeGreaterThanOrEqual(DAY_START);
        // A meeting ending exactly at midnight would give 0, so treat that as 1440
        expect(roomBooking.end % 1440 || 1440).toBeLessThanOrEqual(DAY_END);
      }
    }
  });

  it("has some no-shows, but most meetings happen", () => {
    const ghostShare = week.filter((candidate) => candidate.checkInAt === null).length / week.length;
    expect(ghostShare).toBeGreaterThan(0.05);
    expect(ghostShare).toBeLessThan(0.3);
  });

  it("invites no more people than a room holds, and attendees were invited", () => {
    for (const weekBooking of week) {
      const room = ROOMS.find((candidate) => candidate.id === weekBooking.roomId)!;
      expect(weekBooking.invitedIds.length).toBeLessThanOrEqual(room.capacity);
      for (const id of weekBooking.attendeeIds) expect(weekBooking.invitedIds).toContain(id);
    }
  });
});

describe("room status", () => {
  it("waits for check-in, then releases the room 10 minutes after the start", () => {
    const ghost = booking();
    expect(roomStatus([ghost], at(1, "09:50")).kind).toBe("soon");
    const waiting = roomStatus([ghost], at(1, "10:04"));
    expect(waiting).toMatchObject({ kind: "waiting", releasesAt: at(1, "10:10") });
    const after = roomStatus([ghost], at(1, "10:15"));
    expect(after).toMatchObject({ kind: "free", recentlyReleased: ghost });
  });

  it("is busy once someone checks in, until the meeting ends", () => {
    const meeting = booking({ checkInAt: at(1, "10:03") });
    expect(roomStatus([meeting], at(1, "10:02")).kind).toBe("waiting");
    expect(roomStatus([meeting], at(1, "10:30"))).toMatchObject({ kind: "busy", until: at(1, "11:00") });
    expect(roomStatus([meeting], at(1, "11:00")).kind).toBe("free");
  });

  it("a check-in after the release deadline is too late: the room was already released", () => {
    expect(effectiveEnd(booking({ checkInAt: at(1, "10:12") }))).toBe(at(1, "10:10"));
  });
});

describe("visitor actions", () => {
  const ghost = booking();

  it("books a free room from now, and refuses one that's taken", () => {
    expect(check({ type: "book", roomId: "india", minutes: 30 }, [ghost], at(1, "11:00"))).toEqual({ ok: true });
    const refused = check({ type: "book", roomId: "india", minutes: 30 }, [ghost], at(1, "09:45"));
    expect(refused).toEqual({ ok: false, reason: "It's booked from 10:00." });
  });

  it("can book a ghost-booked room once it's been released", () => {
    expect(check({ type: "book", roomId: "india", minutes: 30 }, [ghost], at(1, "10:10")).ok).toBe(true);
  });

  it("checks in during the window only", () => {
    const action = { type: "checkIn", bookingId: "b1" } as const;
    expect(check(action, [ghost], at(1, "09:50")).ok).toBe(false);
    expect(check(action, [ghost], at(1, "09:56")).ok).toBe(true);
    expect(check(action, [ghost], at(1, "10:11"))).toEqual({ ok: false, reason: "Too late: the room was released." });
  });

  it("applies a check-in, so the room turns busy and isn't released", () => {
    const actions: StoredAction[] = [{ type: "checkIn", bookingId: "b1", at: at(1, "10:02") }];
    const [checkedIn] = applyActions([ghost], actions);
    expect(roomStatus([checkedIn], at(1, "10:30")).kind).toBe("busy");
  });

  it("extends only into free time", () => {
    const current = booking({ checkInAt: at(1, "10:00") });
    const next = booking({ id: "b2", start: at(1, "11:00"), end: at(1, "11:30") });
    expect(check({ type: "extend", bookingId: "b1" }, [current], at(1, "10:30")).ok).toBe(true);
    expect(check({ type: "extend", bookingId: "b1" }, [current, next], at(1, "10:30")).ok).toBe(false);
  });

  it("ending early frees the room straight away, and a later simulated check-in no longer happens", () => {
    const later = booking({ checkInAt: at(1, "10:06") });
    const [released] = applyActions([later], [{ type: "release", bookingId: "b1", at: at(1, "10:02") }]);
    expect(released.checkInAt).toBeNull();
    expect(roomStatus([released], at(1, "10:03")).kind).toBe("free");
  });

  it("only lets you cancel your own bookings, before they start", () => {
    const [mine] = applyActions([], [{ type: "book", roomId: "fiji", minutes: 30, at: at(1, "12:00"), id: "y1" }]);
    expect(check({ type: "cancel", bookingId: "y1" }, [mine], at(1, "11:50")).ok).toBe(true);
    expect(check({ type: "cancel", bookingId: "b1" }, [ghost], at(1, "09:00")).ok).toBe(false);
  });
});

describe("people in the simulated week", () => {
  it("are never invited to two meetings at the same time", () => {
    const byPerson = new Map<string, Booking[]>();
    for (const weekBooking of week)
      for (const id of weekBooking.invitedIds) byPerson.set(id, [...(byPerson.get(id) ?? []), weekBooking]);
    for (const meetings of byPerson.values()) {
      const sorted = meetings.sort((earlier, later) => earlier.start - later.start);
      for (let index = 1; index < sorted.length; index++)
        expect(sorted[index].start).toBeGreaterThanOrEqual(sorted[index - 1].end);
    }
  });
});
