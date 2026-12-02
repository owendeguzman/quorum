import { describe, expect, it } from "vitest";
import { MIN_TEAM_SIZE, personalHealth, teamHealth } from "./health";
import { PEOPLE } from "./office";
import { DEMO_SEED, generateWeek, type Booking } from "./schedule";

/** Week minute for a weekday (0 = Monday) and "HH:MM". */
const at = (day: number, hhmm: string) => day * 1440 + Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const ME = "maja-holm";
const END_OF_WEEK = at(4, "17:59");

const meeting = (id: string, day: number, from: string, to: string, overrides: Partial<Booking> = {}): Booking => ({
  id,
  roomId: "india",
  organizerId: ME,
  title: id,
  start: at(day, from),
  end: at(day, to),
  invitedIds: [ME, "lars-mikkelsen"],
  attendeeIds: [ME, "lars-mikkelsen"],
  private: false,
  hasAgenda: true,
  source: "sim",
  checkInAt: at(day, from),
  endedAt: null,
  cancelledAt: null,
  ...overrides,
});

describe("meeting health for one person", () => {
  const week = [
    meeting("a", 1, "10:00", "11:00"),
    meeting("b", 1, "11:00", "12:00"),
    meeting("c", 1, "12:05", "12:30", { hasAgenda: false }),
    meeting("d", 1, "15:00", "15:30"),
  ];
  const health = personalHealth(week, ME, 400, END_OF_WEEK);

  it("adds up time and cost (hours x people x hourly cost)", () => {
    expect(health.meetingMinutes).toBe(60 + 60 + 25 + 30);
    expect(health.cost).toBe(Math.round((175 / 60) * 2 * 400));
    expect(health.withoutAgenda).toBe(1);
  });

  it("finds the longest back-to-back run, allowing a 5-minute gap", () => {
    expect(health.longestBackToBack).toEqual({ minutes: 150, day: 1, from: at(1, "10:00"), to: at(1, "12:30") });
    expect(health.days[1].map((calendarMeeting) => calendarMeeting.backToBack)).toEqual([true, true, true, false]);
  });

  it("counts focus blocks of two hours or more", () => {
    // Tuesday: 08 to 10 free (2 h) and 12:30 to 15:00 (2.5 h); the other four days are free 08 to 17
    expect(health.focusBlocks).toBe(2 + 4);
  });

  it("drops no-shows that have happened, but not ones in the future it can't know about yet", () => {
    const ghost = meeting("g", 2, "09:00", "10:00", { checkInAt: null });
    expect(personalHealth([ghost], ME, 400, at(2, "12:00")).meetings).toBe(0);
    expect(personalHealth([ghost], ME, 400, at(1, "12:00")).meetings).toBe(1);
  });

  it("flags recurring meetings that many invitees skip", () => {
    const series = [0, 1, 2, 3, 4].map((day) =>
      meeting(`s${day}`, day, "09:00", "09:15", {
        series: "Standup",
        invitedIds: [ME, "a", "b", "c"],
        attendeeIds: [ME, "a"],
      }),
    );
    const [standup] = personalHealth(series, ME, 400, END_OF_WEEK).recurring;
    expect(standup).toMatchObject({ series: "Standup", when: "daily, 15 min", invited: 4, attending: 2 });
    expect(standup.tip).toContain("don't come");
  });
});

describe("team totals", () => {
  it("are given for real teams, and averages only", () => {
    const team = teamHealth(generateWeek(DEMO_SEED), "Product", 450, END_OF_WEEK)!;
    expect(team.people).toBe(PEOPLE.filter((person) => person.team === "Product").length);
    expect(team.people).toBeGreaterThanOrEqual(MIN_TEAM_SIZE);
    expect(team).not.toHaveProperty("members");
    expect(team.busy).toHaveLength(5);
    expect(team.busy.flat().every((share) => share >= 0 && share <= 1)).toBe(true);
  });
});
