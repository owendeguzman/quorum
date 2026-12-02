# Quorum

A live demo office for the problem nobody solves well: rooms and time that are booked but wasted.

One simulated office, shown three ways:

| Screen                                                                                   | Status     |
| ---------------------------------------------------------------------------------------- | ---------- |
| **Office**: live floor plan, find a room now, book, check in                             | built      |
| **Door panel**: the tablet by each room, with check-in and automatic release of no-shows | built      |
| **Facilities**: booked vs used, no-show rate, right-sizing, busiest hours                | next       |
| **Meeting health**: time and cost in meetings, with privacy by design                    | after that |

## How it works

- **The office is a pure function of time.** A seeded generator creates a whole week of bookings, including how each meeting goes (who checks in, who never shows up, who ends early). The state of every room at any moment is calculated from that, so there's no simulation loop to run, and tests can check any moment of the week exactly.
- **Each visitor gets their own sandbox**: a Cloudflare Durable Object, named by a random id in a cookie, that stores only what that visitor did and the office clock. It's wiped after a day.
- **Live updates over WebSockets**: every open screen (the map, a door panel in another tab) is connected to the sandbox, and every change is pushed to all of them.
- **Accounts and roles, checked on the server**: passwords hashed with PBKDF2 and a salt each, sessions as HttpOnly cookies stored only as a hash, five wrong passwords lock an email out for 15 minutes. Only the facilities role can read the facilities numbers or change settings.
- **The clock runs fast** (pause, 1×, 10×, 60×) and skips nights, so a morning plays out in a minute.

```
shared/        the office engine, used by both the server and the browser
  time.ts      office time and the clock
  office.ts    rooms (named after countries) and people
  schedule.ts  the seeded week
  status.ts    what a room is doing at a moment: free, starting soon, busy, waiting for check-in
  actions.ts   what a visitor can do, and the rules for it
  stats.ts     facilities numbers: booked vs used, no-shows, given back, right-sizing, busiest hours
worker/        Cloudflare Worker (API), the Sandbox and Accounts Durable Objects, password hashing
src/           React app: sign in, office map, door panels, facilities
```

## Run it

```bash
npm install
npm run dev      # http://localhost:5195
npm run check    # formatting, typecheck, tests and build
```

Built by Owen De Guzman.
