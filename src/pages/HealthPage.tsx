import { useCallback, useEffect, useState } from "react";
import type { CalendarMeeting, PersonalHealth, Recurring, TeamHealth } from "../../shared/health";
import { DAY_START, DAYS, hhmm, minuteOfDay } from "../../shared/time";
import type { Session } from "../lib/session";
import type { Office } from "../lib/useOffice";

type Health = { me: PersonalHealth; standIn: boolean; team: TeamHealth | null };

const REFRESH_MS = 5000;
/** The first column of the team heat map is 08:00. */
const FIRST_HOUR = 8;
/** The week calendar shows 08:00-17:00, in a column CAL_HEIGHT pixels tall. */
const CAL_START = DAY_START;
const CAL_END = 17 * 60;
const CAL_HEIGHT = 360;
/** Pixel offset from the top of a day column for a minute of the day. */
const topOffset = (minute: number) => ((minute - CAL_START) / (CAL_END - CAL_START)) * CAL_HEIGHT;

const kroner = (value: number) => `${Math.round(value).toLocaleString("da-DK")} kr`;
/** "2 h 05", or "2 h" on the hour. */
const duration = (totalMinutes: number) => {
  const wholeHours = Math.floor(totalMinutes / 60);
  const minutes = Math.round(totalMinutes % 60);
  return minutes ? `${wholeHours} h ${String(minutes).padStart(2, "0")}` : `${wholeHours} h`;
};
const percent = (share: number) => `${Math.round(share * 100)}%`;

/**
 * Meeting health. Your own numbers (only ever yours), and for team leads the team's totals. The server
 * decides what you may see; this page only asks for it.
 */
export function HealthPage({ office, session }: { office: Office; session: Session }) {
  const [view, setView] = useState<"me" | "team">("me");
  const [data, setData] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isLead = session.role === "teamlead";

  const load = useCallback(async () => {
    const response = await fetch(`/api/health?view=${view}`);
    const body = (await response.json()) as Health & { reason?: string };
    if (!response.ok) setError(body.reason ?? "Couldn't load your meetings.");
    else {
      setData(body);
      setError(null);
    }
  }, [view]);

  // Same polling as the facilities page: on a timer, and again when the view or the bookings change
  useEffect(() => {
    void load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load, office.bookings.length]);

  if (error)
    return (
      <main className="page">
        <p className="card">{error}</p>
      </main>
    );
  if (!data)
    return (
      <main className="page">
        <p className="muted">Looking at the calendar…</p>
      </main>
    );

  // data.team is null unless the server lets this person see team numbers
  const team = view === "team" ? data.team : null;
  return (
    <main className="page facilities">
      <div className="page-head">
        <div>
          <h1 style={{ fontSize: 26 }}>{team ? `${team.team} team, this week` : "Your week in meetings"}</h1>
          <p className="muted" style={{ margin: 0 }}>
            {team
              ? `${team.people} people · totals and averages only, never anyone's calendar`
              : data.standIn
                ? "Your account isn't in the demo office's calendar, so this is Maja Holm's week."
                : `${data.me.name} · the whole week, including what's still to come`}
          </p>
        </div>
        {isLead && (
          <div className="segmented" role="group" aria-label="Whose numbers">
            <button type="button" aria-pressed={view === "me"} onClick={() => setView("me")}>
              Me
            </button>
            <button type="button" aria-pressed={view === "team"} onClick={() => setView("team")}>
              My team (totals)
            </button>
          </div>
        )}
      </div>

      {team ? <TeamView team={team} /> : <PersonalView me={data.me} />}

      <p className="card privacy" style={{ flexDirection: "row", alignItems: "center", gap: 10, margin: 0 }}>
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <rect x="4" y="10" width="16" height="11" rx="2" />
          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
        </svg>
        {team
          ? "Team view shows totals and averages for the whole team, and only for teams of 5 or more, so no one can be picked out."
          : "Only you can see your own numbers. Team leads see team totals, never your calendar."}
      </p>
    </main>
  );
}

function PersonalView({ me }: { me: PersonalHealth }) {
  const backToBack = me.longestBackToBack;
  return (
    <>
      <ul className="kpis">
        <li className="card kpi">
          <span className="muted">In meetings</span>
          <strong>{duration(me.meetingMinutes)}</strong>
          <span>
            {percent(me.shareOfWeek)} of a 37-hour week · {me.meetings} meetings
          </span>
        </li>
        <li className="card kpi">
          <span className="muted">What your meetings cost</span>
          <strong>{kroner(me.cost)}</strong>
          <span>hours × people in the room × hourly cost</span>
        </li>
        <li className="card kpi">
          <span className="muted">Longest back-to-back</span>
          <strong>{backToBack ? duration(backToBack.minutes) : "None"}</strong>
          {/* Three hours or more without a break is worth a warning */}
          <span className={backToBack && backToBack.minutes >= 180 ? "warn-text" : undefined}>
            {backToBack
              ? `${DAYS[backToBack.day]} ${hhmm(backToBack.from)}–${hhmm(backToBack.to)}, no break`
              : "Every meeting has a gap after it"}
          </span>
        </li>
        <li className="card kpi">
          <span className="muted">Focus blocks (2 h+)</span>
          <strong>{me.focusBlocks}</strong>
          <span>{me.bestFocusDay !== null ? `${DAYS[me.bestFocusDay]} is your best day for deep work` : ""}</span>
        </li>
      </ul>

      <div className="facilities-grid">
        <section className="card" aria-labelledby="week-title">
          <div className="card-head">
            <h2 id="week-title" style={{ fontSize: 18 }}>
              Your week
            </h2>
            <span className="legend">
              <span className="legend-item">
                <span className="swatch cal-meeting" aria-hidden="true" />
                Meeting
              </span>
              <span className="legend-item">
                <span className="swatch cal-b2b" aria-hidden="true" />
                Back-to-back
              </span>
            </span>
          </div>
          <WeekCalendar days={me.days} />
        </section>
        <RecurringList items={me.recurring} title="Your recurring meetings" />
      </div>
      {me.withoutAgenda > 0 && (
        <p className="muted" style={{ margin: 0 }}>
          {me.withoutAgenda} of your {me.meetings} meetings this week have no agenda.
        </p>
      )}
    </>
  );
}

function WeekCalendar({ days }: { days: CalendarMeeting[][] }) {
  return (
    <div style={{ overflowX: "auto" }}>
      <div className="week">
        <div className="week-hours" aria-hidden="true">
          {[8, 10, 12, 14, 16].map((hour) => (
            <span key={hour} style={{ top: topOffset(hour * 60) }}>
              {String(hour).padStart(2, "0")}:00
            </span>
          ))}
        </div>
        {days.map((meetings, dayIndex) => (
          <div key={dayIndex} className="week-day">
            <span className="week-day-name">{DAYS[dayIndex]}</span>
            <ol className="week-col" aria-label={`${DAYS[dayIndex]}: ${meetings.length} meetings`}>
              {meetings
                // Meetings after 17:00 fall outside the calendar; ones that run past it are cut at 17:00
                .filter((meeting) => minuteOfDay(meeting.start) < CAL_END)
                .map((meeting, index) => {
                  const top = topOffset(minuteOfDay(meeting.start));
                  // At least 6px so short meetings stay visible, minus 2px for a gap between blocks
                  const height = Math.max(6, topOffset(Math.min(minuteOfDay(meeting.end), CAL_END)) - top - 2);
                  return (
                    <li
                      key={index}
                      className={`cal-block ${meeting.backToBack ? "cal-b2b" : "cal-meeting"}`}
                      style={{ top, height }}
                      title={`${meeting.title}, ${hhmm(meeting.start)}–${hhmm(meeting.end)}`}
                    >
                      {/* Only show the title when the block is tall enough for a line of text */}
                      {height > 18 ? meeting.title : ""}
                      <span className="visually-hidden">
                        {hhmm(meeting.start)}–{hhmm(meeting.end)}
                        {meeting.backToBack ? ", back-to-back" : ""}
                      </span>
                    </li>
                  );
                })}
            </ol>
          </div>
        ))}
      </div>
    </div>
  );
}

function RecurringList({ items, title }: { items: Recurring[]; title: string }) {
  return (
    <section className="card" aria-labelledby="rec-title">
      <h2 id="rec-title" style={{ fontSize: 18 }}>
        {title}
      </h2>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        Most expensive first. Attendance is who usually comes.
      </p>
      {items.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          None this week.
        </p>
      ) : (
        <ol className="recurring">
          {items.map((recurring) => {
            const share = recurring.attending / recurring.invited;
            return (
              <li key={recurring.series}>
                <div className="rec-head">
                  <strong>{recurring.series}</strong>
                  <span className="rec-cost">{kroner(recurring.costPerWeek)} / week</span>
                </div>
                <span className="muted" style={{ fontSize: 13 }}>
                  {recurring.when}
                </span>
                <span className="rec-att">
                  <span className="bar-track" role="img" aria-label={`${percent(share)} attendance`}>
                    <span className={share < 0.6 ? "bar-low" : "bar-used"} style={{ width: percent(share) }} />
                  </span>
                  {recurring.attending} of {recurring.invited} usually come
                </span>
                {recurring.tip && <span className="rec-tip">{recurring.tip}</span>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function TeamView({ team }: { team: TeamHealth }) {
  return (
    <>
      <ul className="kpis">
        <li className="card kpi">
          <span className="muted">Average in meetings</span>
          <strong>{duration(team.averageMeetingMinutes)}</strong>
          <span>per person · {percent(team.averageShareOfWeek)} of the week</span>
        </li>
        <li className="card kpi">
          <span className="muted">Team meeting cost</span>
          <strong>{kroner(team.cost)}</strong>
          <span>{team.meetings} meetings this week</span>
        </li>
        <li className="card kpi">
          <span className="muted">Without an agenda</span>
          <strong>
            {team.withoutAgenda} of {team.meetings}
          </strong>
          <span>meetings the team is in</span>
        </li>
        <li className="card kpi">
          <span className="muted">No-shows</span>
          <strong>{team.noShows}</strong>
          <span>rooms booked by the team that nobody came to</span>
        </li>
      </ul>
      <div className="facilities-grid">
        <section className="card" aria-labelledby="busy-title">
          <h2 id="busy-title" style={{ fontSize: 18 }}>
            When the team is in meetings
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Share of the team in a meeting each hour. Light hours are the best time for focus work or a team meeting.
          </p>
          <div style={{ overflowX: "auto" }}>
            <table className="heat">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="visually-hidden">Day</span>
                  </th>
                  {team.busy[0].map((_, hourIndex) => (
                    <th key={hourIndex} scope="col">
                      {String(FIRST_HOUR + hourIndex).padStart(2, "0")}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {team.busy.map((row, dayIndex) => (
                  <tr key={dayIndex}>
                    <th scope="row">{DAYS[dayIndex]}</th>
                    {row.map((share, hourIndex) => (
                      <td
                        key={hourIndex}
                        // Five shades, busy-0 to busy-4
                        className={`busy-${Math.min(4, Math.floor(share * 5))}`}
                        title={`${DAYS[dayIndex]} ${FIRST_HOUR + hourIndex}:00, ${percent(share)} of the team in a meeting`}
                      >
                        {Math.round(share * 100)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <RecurringList items={team.recurring} title="The team's recurring meetings" />
      </div>
    </>
  );
}
