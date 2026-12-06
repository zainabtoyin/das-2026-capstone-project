# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 1

### Prompt 1: run the starter project (docs/build-1.md)
- **What I asked:** I cloned the starter project, ran npm run demo and npm run benchmark, and read errors.js, ids.js, inventory.js, waitlistQueue.js and demo.js.
- **What came back:** The demo showed an event selling out, a SOLD_OUT refusal, two people joining the waitlist, a cancellation and the next person named. The benchmark showed Array.find taking 1494 ms and Map.get 0.52 ms for 100,000 bookings, and 3781 ms against 0.91 ms for 200,000.
- **What was wrong (or "nothing"):** Nothing was wrong. Array.find grew when I doubled the data (O(n)) and Map.get stayed flat (O(1)).

## Build 2

### Prompt 1: read and check the starter code (docs/build-2.md)
- **What I asked:** I did not write a prompt for this build. I read docs/build-2.md and src/domain/eventSearch.js, and ran the tests for search, filtering, sorting and mergeSort.
- **What came back:** The search code is made of pure functions that never change the original list. filterEvents handles text, city, date range, maximum price and "only available". sortEvents sorts by date, price or availability with our own mergeSort and breaks ties by title and then id. searchEvents filters first and then sorts. The event search and mergeSort tests pass.
- **What was wrong (or "nothing"):** The acceptance criteria for S04 (publish and unpublish) are still blank in docs/build-2.md, although the Done when list says every story needs criteria. A date-only filter such as 2026-12-05 is read as midnight UTC, and Nigeria is one hour ahead, so an event just after midnight in Lagos could land on the wrong day.
## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). *(My own review: add what you find when you read the code.)*
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** `src/db/schema.sql` and `src/db/connection.js` on `node:sqlite`, a SQLite repository with the same methods as `memory.js`, `scripts/seed.js`, and `scripts/oversell-demo.js` firing 50 bookings at the last seat with `Promise.all`.
- **What came back:** The schema (users, events, ticket_tiers, bookings with PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK, including `CHECK (sold >= 0 AND sold <= capacity)`), `src/repositories/sqlite.js` with prepared `?` statements, the seed and oversell scripts, and `seed`/`oversell` in `package.json`.
- **What was wrong (or "nothing"):** The CHECK on `sold` did **not** catch the bug: every racing request saved `sold = 9 + 1 = 10`, so the column looked right while 50 bookings existed for 1 seat (a lost update). The demo had to count rows in `bookings`, not just read `sold`. SQLite also ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on every connection. There is no signup yet, so bookings would fail their FOREIGN KEY on `users`; the repository inserts a bare user row the first time an id is seen (`INSERT OR IGNORE`).
- **Rules I was unsure about:** whether `users` should exist before Build 7 (kept it, with name, email and role empty for now).

### Prompt 2: fix it
- **What I asked:** Reserve seats with one atomic UPDATE and use the changed-row count; add `test/oversell.test.js`; show the demo before and after.
- **What came back:** `reserveSeats` and `releaseSeats` in both repositories, `bookingService.book` using `reserveSeats` instead of read-check-write, `cancel` using `releaseSeats`, and the oversell test. Demo before: 50 succeeded, 59 bookings for 10 seats. After: 1 succeeded, 49 `SOLD_OUT`, 10 bookings for 10 seats.
- **Why a lock variable or a second check does not work:** A second check reads the same stale number, because every request can read before any of them writes; checking twice only makes the gap smaller, not gone. A lock variable lives in one Node process, so a second server process (or a script writing to the same database) never sees it, and a forgotten unlock after an error blocks every later booking.
- **What was wrong (or "nothing"):** If saving the booking failed after the seat was taken, the seat stayed taken forever; added a `releaseSeats` in a `catch`. I checked that the test fails without the fix by putting the Build 4 lines back: all 4 oversell tests failed, then passed again with the fix. Known gap for Build 8: two cancel requests at the same moment could both pass the status check (refunds must release seats exactly once).

## Build 8

### Prompt 1: refunds and cancelling a paid booking (docs/build-8.md)
- **What I asked:** A refund policy based on time to the event, cancelling a paid booking with a refund, and seats released exactly once.
- **What came back:** `src/lib/clock.js`, `src/domain/refundPolicy.js`, an idempotent `refund` on the mock gateway, `claimBookingStatus` (one atomic UPDATE that changes the row only if the status is still what we expect) in both repositories, and a new `cancel` and `refundPreview` in `bookingService.js`. Tests: `test/refundPolicy.test.js` (every boundary) and `test/refunds.test.js` (100%, 50%, 0%, cancelling twice, two cancels at the same moment, a started event).
- **What was wrong (or "nothing"):** The old API test used an event date of 5 Dec 2026, which had already passed, so the new cancel threw `EVENT_STARTED` and the API answered 400 because that code had no status. I mapped `EVENT_STARTED` to 409 and made the API tests compute their dates from the real clock. `chargeCount` in the mock gateway is never increased, so its comment is wrong.
- **Rules I was unsure about:** an exact boundary (exactly 7 days, exactly 2 days) gets the better tier; an event that starts at this exact moment counts as started.

### Prompt 2: waitlist and timed offers
- **What I asked:** Join a waitlist for a sold-out tier, offer a freed seat to the first person, hold it for them, and pass it on if the offer expires.
- **What came back:** `src/services/waitlistService.js`, a `waitlist_entries` table, waitlist methods in both repositories, and `test/waitlist.test.js` using a controllable clock. Freed seats are offered through an `onSeatsFreed` callback from `bookingService`.
- **What was wrong (or "nothing"):** I saved the test file as `waitlist.test` without `.js`, so node never ran it until I renamed it. Design choice: an offer really holds the seats (they stay counted as sold), so nobody else can book them while the offer is open.

### Prompt 3: unpaid bookings expire
- **What I asked:** Cancel pending bookings older than the hold time, release their seats once, and refuse payment with `BOOKING_EXPIRED`.
- **What came back:** `expireUnpaid` and an age check in `pay` in `bookingService.js`, `listPendingBookingsBefore` in both repositories, a timer in `server.js` that runs the expiry jobs every 30 seconds, and `test/expiry.test.js`.
- **What was wrong (or "nothing"):** Nothing failed in the tests. Known gap: the job runs every 30 seconds, so an expired booking can hold its seats up to 30 seconds longer than the hold time. `pay` checks the age itself, so a late payment is still refused.



## Build 6

### Prompt 1: read and run the frontend (docs/build-6.md)
- **What I asked:** I did not write a prompt for this build. I read docs/build-6.md, public/index.html and public/js/api.js, and ran the site with npm start.
- **What came back:** The pages in public/ show an event list with search, city, price and sort controls, and an event page with tiers and mock checkout. All data access is in public/js/api.js, so pages never call fetch, and ui.js builds elements without innerHTML.
- **What was wrong (or "nothing"):** api.js still reads from mockData.js. Its own comment says it should switch to fetch in Build 7, and it has not, so these pages do not use the real API, login, refunds, waitlist or tickets. Its sort uses Array.sort instead of our mergeSort, and the mock booking references (BK-0001) do not look like the real ones. The repo also has a separate event-ui folder with a React UI that I still need to check.

## Build 7

### Prompt 1: read the login and roles code (docs/build-7.md)
- **What I asked:** I did not write a prompt for this build. I read src/lib/token.js and src/http/routes.js and ran the tests for passwords, tokens, accounts and roles.
- **What came back:** Tokens are HS256 signed with node:crypto and are checked in constant time. A token with algorithm none, an edited payload, a different secret or an expired time is rejected. Passwords are stored as salted scrypt hashes. Every route calls requireRole or requireUser, so the server checks the role on each request. The tests run against both the memory and the SQLite repository and show that an attendee cannot create an event and one attendee cannot read another's booking.
- **What was wrong (or "nothing"):** The signup request accepts a role of attendee, organizer or staff, so anyone can sign up as staff and use check-in. If AUTH_SECRET is not set, the server makes a random secret on every start, so every login token stops working after a restart.

## Build 9

### Prompt 1: signed tickets, check-in, security, CI
- **What I asked:** Signed ticket codes for the QR, staff check-in that rejects forged, repeated and simultaneous scans, security headers, rate limiting and a CI workflow.
- **What came back:** `src/lib/ticketToken.js` (built on `token.js`, holding only the booking reference), `src/services/checkinService.js` with a `checkins` table whose PRIMARY KEY lets only one scan win, the routes for the ticket, check-in, refund preview and waitlist, `src/http/securityHeaders.js`, `src/lib/rateLimit.js`, `.github/workflows/ci.yml`, and tests in `test/checkin.test.js` and `test/http-build9.test.js`.
- **What was wrong (or "nothing"):** `test/openapi.test.js` has a hard-coded list of routes, so it failed until I added the new routes to it and regenerated `docs/openapi.json`. The ticket secret falls back to the login secret plus a suffix when `TICKET_SECRET` is not set, and the login secret is random on every start, so tickets issued before a restart stop working; the brief says there should be no default. The rate limiter uses the connection address, so behind a proxy everyone would share one address.