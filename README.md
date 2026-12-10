# Quorum

[![CI](https://github.com/owendeguzman/quorum/actions/workflows/ci.yml/badge.svg)](https://github.com/owendeguzman/quorum/actions/workflows/ci.yml)

A live demo office for the problem nobody solves well: **rooms and time that are booked, but wasted.**

One simulated office, three ways of looking at it: the employee who needs a room now, the tablet by the room's door, and the people who want to know where space and time go.

![The office map: Floor 3 live, with free, busy and starting-soon rooms, your own booking, and Find a room now](docs/screenshots/office.png)

## Try it

Open the demo and pick who to be. No sign-up; you get your own copy of the office.

| As                                  | You can                                                                      |
| ----------------------------------- | ---------------------------------------------------------------------------- |
| **Employee** (Maja Holm)            | find a free room for your group and book it in two taps, check in, end early |
| **Team lead** (Lars Mikkelsen)      | all of that, plus your team's meeting totals                                 |
| **Facilities manager** (Jonas Berg) | all of that, plus where booked room time goes unused                         |

1. Book a room with **Find a room now**. It turns blue on the map: it's yours.
2. Open **Door panels** in another tab and pick that room. Check in there, or don't: after 10 minutes the room is released for others.
3. Speed the clock up to **60×** and watch the morning fill up. Rooms nobody turns up to are released and marked on the map.
4. As facilities, open **Facilities** and watch the numbers grow as the day goes on.

## The screens

### Door panel

![The door panel for India: waiting for check-in, a ring counting down to the release, Check in and We're not using it](docs/screenshots/door-panel.png)

The tablet by each room. Big and calm, readable from a few metres, with only the buttons that make sense right now. When a booking is waiting for check-in, the ring counts down to the moment the room is given back. It fits phones, 7" panels, portrait and landscape tablets and wall displays.

### Facilities

![Facilities: booked hours, share actually used, no-show rate, hours given back, booked vs used per room, busiest hours and right-sizing](docs/screenshots/facilities.png)

Booked time compared with time someone was actually in the room: no-shows, time given back by auto-release (and how much of it was rebooked), the busiest hours of the week, and **right-sizing** ("Usually 4 people in 14 seats"). Facilities managers only, checked on the server.

### Meeting health

| Your week                                                                                                                                                  | Team totals (team leads)                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Your week: hours in meetings, cost, longest back-to-back run, focus blocks, a week calendar and recurring meetings](docs/screenshots/meeting-health.png) | ![Team totals: average time in meetings, team meeting cost, meetings without an agenda, when the team is in meetings, recurring meetings](docs/screenshots/team-totals.png) |

How much of the week goes to meetings, what they cost (hours × people × an hourly cost facilities sets), the longest stretch without a break, two-hour focus blocks, and recurring meetings that half the invitees skip. **Your numbers are only shown to you**; a team lead sees totals and averages, never anyone's calendar, and only for teams of five or more.

### On a phone

<img src="docs/screenshots/phone.png" alt="Quorum on a phone: your booking and Find a room now come first" width="300">

Finding a room is the main thing on a phone, so it comes first, and the floor is a list that's easy to tap.

## How it works

- **The office is a pure function of time.** A seeded generator creates a whole week of bookings, including how each meeting goes: who checks in, who never shows up, who ends early. No one is in two meetings at once. Every room's state at any moment is calculated from that, so there's no simulation loop to run, and tests can check any moment of the week exactly.
- **Each visitor gets their own sandbox**: a Cloudflare Durable Object with SQLite, named by a random id in a cookie, that stores only what that visitor did and the office clock. It's deleted after a day, even if the visitor never comes back.
- **Live updates over WebSockets**: every open screen is connected to the sandbox, and every change is pushed to all of them. Book on the map and the door panel in another tab updates within a second.
- **Accounts and roles, checked on the server.** Passwords are hashed with PBKDF2 and a salt each; sessions are HttpOnly cookies stored only as a hash; five wrong passwords from one IP address lock that email out for that address for 15 minutes. Sign-in, sign-up, bookings and new sandboxes are rate-limited per IP address, request bodies are capped at 8 KB, and accounts are deleted after 30 days. Facilities numbers, settings and team totals are only sent to the roles allowed to see them.
- **Strict headers and a privacy page.** `public/_headers` sets a Content-Security-Policy that allows only this site's own scripts, styles, fonts and connections (no inline styles, Trusted Types required), plus clickjacking, cross-origin and Permissions-Policy headers. [/privacy](public/privacy.html) lists exactly what is stored and for how long, and is linked from the sign-in form and the app's footer.
- **The clock runs fast** (pause, 1×, 10×, 60×) and skips nights, so a morning plays out in a minute.

The reasoning behind these choices is in [docs/DECISIONS.md](docs/DECISIONS.md).

```
shared/        the office engine, used by both the server and the browser
  time.ts      office time and the clock
  office.ts    rooms (named after countries: big countries for big rooms) and people
  schedule.ts  the seeded week
  status.ts    what a room is doing at a moment
  actions.ts   what a visitor can do, and the rules for it
  stats.ts     facilities numbers
  health.ts    meeting health, personal and team totals
worker/        Cloudflare Worker (API), the Sandbox and Accounts Durable Objects, password hashing
src/           React app: sign in, office map, door panels, facilities, meeting health
```

## Run it

```bash
npm install
npm run dev      # http://localhost:5195
npm run check    # formatting, typecheck, 35 tests and the build
```

Built by Owen De Guzman.
