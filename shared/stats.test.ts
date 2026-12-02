import { describe, expect, it } from "vitest";
import { applyActions } from "./actions";
import { DEMO_SEED, generateWeek, type Booking } from "./schedule";
import { facilitiesStats, usedMinutes } from "./stats";

/** Week minute for a weekday (0 = Monday) and "HH:MM". */
const at = (day: number, hhmm: string) => day * 1440 + Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

const booking = (overrides: Partial<Booking> = {}): Booking => ({
  id: "b1",
  roomId: "canada",
  organizerId: "lars-mikkelsen",
  title: "Test",
  start: at(1, "10:00"),
  end: at(1, "11:00"),
  invitedIds: ["a", "b", "c"],
  attendeeIds: ["a", "b"],
  private: false,
  hasAgenda: true,
  source: "sim",
  checkInAt: at(1, "10:05"),
  endedAt: null,
  cancelledAt: null,
  ...overrides,
});

describe("facilities numbers", () => {
  it("counts used time from check-in to the end, and only what has happened", () => {
    expect(usedMinutes(booking(), at(1, "10:30"))).toBe(25);
    expect(usedMinutes(booking(), at(1, "12:00"))).toBe(55);
    expect(usedMinutes(booking({ endedAt: at(1, "10:40") }), at(1, "12:00"))).toBe(35);
  });

  it("counts a no-show as a ghost and the freed time as given back", () => {
    const ghost = booking({ checkInAt: null });
    const stats = facilitiesStats([ghost], at(1, "12:00"), "today");
    expect(stats.ghosts).toBe(1);
    expect(stats.usedMinutes).toBe(0);
    expect(stats.bookedMinutes).toBe(60);
    expect(stats.givenBackMinutes).toBe(50); // released 10:10, booked until 11:00
  });

  it("counts freed time someone else then used as rebooked", () => {
    const ghost = booking({ checkInAt: null });
    const after = applyActions(
      [ghost],
      [{ type: "book", roomId: "canada", minutes: 30, at: at(1, "10:15"), id: "y1" }],
    );
    const withCheckIn = applyActions(after, [{ type: "checkIn", bookingId: "y1", at: at(1, "10:15") }]);
    const stats = facilitiesStats(withCheckIn, at(1, "12:00"), "today");
    expect(stats.rebookedMinutes).toBe(30);
  });

  it("spots rooms that are too big for the groups using them", () => {
    // Four hourly half-hour meetings of two people in Canada, which seats 14
    const small = [0, 1, 2, 3].map((hourIndex) =>
      booking({
        id: `b${hourIndex}`,
        start: at(1, "08:00") + hourIndex * 60,
        end: at(1, "08:30") + hourIndex * 60,
        checkInAt: at(1, "08:00") + hourIndex * 60,
      }),
    );
    const canada = facilitiesStats(small, at(1, "13:00"), "today").rooms.find((room) => room.roomId === "canada")!;
    expect(canada.typicalGroup).toBe(2);
    expect(canada.underHalfShare).toBe(1);
    expect(canada.suggestion).toContain("Usually 2 people in 14 seats");
  });

  it("leaves hours that haven't happened yet empty in the heat map", () => {
    const stats = facilitiesStats(generateWeek(DEMO_SEED), at(1, "10:30"), "week");
    expect(stats.heat[0].every((share) => share !== null)).toBe(true); // all of Monday has passed
    expect(stats.heat[1][2]).not.toBeNull(); // Tuesday 10 to 11, partly
    expect(stats.heat[1][3]).toBeNull(); // Tuesday 11 to 12, not yet
    expect(stats.heat[4][0]).toBeNull(); // Friday
  });

  it("gives realistic numbers for the demo week", () => {
    const stats = facilitiesStats(generateWeek(DEMO_SEED), at(4, "17:59"), "week");
    const usedShare = stats.usedMinutes / stats.bookedMinutes;
    expect(usedShare).toBeGreaterThan(0.5);
    expect(usedShare).toBeLessThan(0.95);
    expect(stats.ghosts / stats.bookings).toBeGreaterThan(0.05);
    expect(stats.givenBackMinutes).toBeGreaterThan(0);
  });
});
