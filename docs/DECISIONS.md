# Why it's built this way

## The office is calculated, not simulated

**Decision:** a seeded generator makes the whole week up front, including how each meeting will go (check-in time or no-show, ending early). The state at any moment is a function of the week, the visitor's own actions and the time.

**Why:** there's no loop to run on a server, so an idle sandbox costs nothing and hosting stays free. Every screen works the office out for itself from the same inputs, so they always agree. And tests can ask about any moment ("at 10:11 is this room released?") without waiting for it.

**Cost:** what's going to happen is known in advance, so every calculation has to be careful to only count what has happened by "now" (a no-show isn't a no-show until the release time has passed). The tests cover that.

## One sandbox per visitor

**Decision:** each visitor gets their own Durable Object, named by a random id in a cookie, holding only their actions and the clock. It resets after a day.

**Why:** two people trying the demo at the same moment shouldn't see each other's bookings, and nobody can fill a shared demo with junk. It's also what Durable Objects are good at: lots of small, separate pieces of state.

## Live updates over WebSockets, with hibernation

**Why:** the point of the door panel is that it changes the moment something happens. The sockets use Cloudflare's hibernation API, so a sandbox with screens open but nothing happening uses no CPU.

## Roles and privacy enforced on the server

**Decision:** the API decides what each role may see: facilities numbers and settings for facilities managers, team totals for team leads (teams of five or more, totals only), your own meeting numbers for you.

**Why:** hiding a button isn't access control. And meeting data is personal: a tool that lets a manager read someone's calendar wouldn't be accepted in a Danish workplace, and shouldn't be.

**Honest caveat:** in this demo the simulated week is generated in the browser too (that's how the map works without a server loop), so the raw demo calendar is in the page's code. In a real deployment calendars would only live on the server, and the same API rules would be the only way to see them.

## Accounts without a library

**Why:** the Workers runtime has Web Crypto built in. PBKDF2 at the runtime's maximum of 100 000 iterations with a salt per user, session tokens stored only as a SHA-256 hash, constant-time comparison, a lockout after five failures from one IP address (per address, so nobody can lock someone else out on purpose), and answers on both sign-in and sign-up that don't reveal whether an email has an account. Small enough to read in one sitting.

## Rooms named after countries

Big countries for big rooms (Canada seats 14), small countries for phone booths (Malta, Fiji, Monaco). Easy to remember, and it hints at the size.

## Rate limits and short-lived accounts

**Decision:** per-IP rate limits (10 sign-in or sign-up attempts a minute, 120 bookings and other changes a minute, 20 new sandboxes a minute, 300 signed-in reads a minute) using Cloudflare's rate-limiting binding, and accounts deleted after 30 days.

**Why:** the code is public, so anyone can see that each sign-in runs a deliberately slow hash. Without a limit, a script could burn through the free plan or fill the accounts database. And a demo has no business keeping strangers' email addresses for good, so the sign-up form says what happens to them and the server makes it true.
