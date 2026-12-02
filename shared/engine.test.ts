import { describe, expect, it } from "vitest";
import { applyActions, check, type StoredAction } from "./actions";
import { ROOMS } from "./office";
import { DEMO_SEED, generateWeek, type Booking } from "./schedule";
import { effectiveEnd, roomStatus } from "./status";
import { DAY_END, DAY_START, weekMinuteFromWork, workFromWeekMinute, workNow, withSpeed } from "./time";

const week = generateWeek(DEMO_SEED);
const at = (day: number, hhmm: string) => day * 1440 + Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

/** A hand-made booking, so each rule can be tested on its own. */
const booking = (over: Partial<Booking> = {}): Booking => ({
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
  ...over,
});

describe("office time", () => {
  it("skips nights: 18:00 Monday is followed by 08:00 Tuesday", () => {
    expect(weekMinuteFromWork(599)).toBe(at(0, "17:59"));
    expect(weekMinuteFromWork(600)).toBe(at(1, "08:00"));
    expect(workFromWeekMinute(at(1, "09:52"))).toBe(600 + 112);
  });

  it("runs at its speed and changing speed doesn't make the time jump", () => {
    const clock = { anchorRealMs: 0, anchorWork: 100, speed: 10 };
    expect(workNow(clock, 60_000)).toBe(110); // 1 real minute at 10× = 10 office minutes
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
      const own = week.filter((b) => b.roomId === room.id);
      for (let i = 1; i < own.length; i++) expect(own[i].start).toBeGreaterThanOrEqual(own[i - 1].end);
      for (const b of own) {
        expect(b.start % 1440).toBeGreaterThanOrEqual(DAY_START);
        expect(b.end % 1440 || 1440).toBeLessThanOrEqual(DAY_END);
      }
    }
  });

  it("has some no-shows, but most meetings happen", () => {
    const ghosts = week.filter((b) => b.checkInAt === null).length / week.length;
    expect(ghosts).toBeGreaterThan(0.05);
    expect(ghosts).toBeLessThan(0.3);
  });

  it("invites no more people than a room holds, and attendees were invited", () => {
    for (const b of week) {
      const room = ROOMS.find((r) => r.id === b.roomId)!;
      expect(b.invitedIds.length).toBeLessThanOrEqual(room.capacity);
      for (const id of b.attendeeIds) expect(b.invitedIds).toContain(id);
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
    const b = booking({ checkInAt: at(1, "10:03") });
    expect(roomStatus([b], at(1, "10:02")).kind).toBe("waiting");
    expect(roomStatus([b], at(1, "10:30"))).toMatchObject({ kind: "busy", until: at(1, "11:00") });
    expect(roomStatus([b], at(1, "11:00")).kind).toBe("free");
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
    const [b] = applyActions([ghost], actions);
    expect(roomStatus([b], at(1, "10:30")).kind).toBe("busy");
  });

  it("extends only into free time", () => {
    const now = booking({ checkInAt: at(1, "10:00") });
    const next = booking({ id: "b2", start: at(1, "11:00"), end: at(1, "11:30") });
    expect(check({ type: "extend", bookingId: "b1" }, [now], at(1, "10:30")).ok).toBe(true);
    expect(check({ type: "extend", bookingId: "b1" }, [now, next], at(1, "10:30")).ok).toBe(false);
  });

  it("ending early frees the room straight away, and a later simulated check-in no longer happens", () => {
    const later = booking({ checkInAt: at(1, "10:06") });
    const [b] = applyActions([later], [{ type: "release", bookingId: "b1", at: at(1, "10:02") }]);
    expect(b.checkInAt).toBeNull();
    expect(roomStatus([b], at(1, "10:03")).kind).toBe("free");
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
    for (const b of week) for (const id of b.invitedIds) byPerson.set(id, [...(byPerson.get(id) ?? []), b]);
    for (const meetings of byPerson.values()) {
      const sorted = meetings.sort((a, b) => a.start - b.start);
      for (let i = 1; i < sorted.length; i++) expect(sorted[i].start).toBeGreaterThanOrEqual(sorted[i - 1].end);
    }
  });
});
