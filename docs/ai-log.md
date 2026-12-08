# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 1
## Build 1

### Prompt 1: run the starter project (docs/build-1.md)
- **What I asked:** I cloned the starter project, ran npm run demo and npm run benchmark, and read errors.js, ids.js, inventory.js, waitlistQueue.js and demo.js.
- **What came back:** The demo showed Ada booking 2 of 3 seats, Bayo refused with SOLD_OUT, two people joining the waitlist, a booking found by its reference, and Chidi named as next in line after Ada cancelled. The benchmark showed Array.find taking 848 ms and Map.get 0.63 ms for 500 lookups among 100,000 bookings, and 2,678 ms against 0.94 ms at 200,000 bookings.
- **What was wrong (or "nothing"):** Nothing was wrong. Array.find grew when I doubled the data (O(n)) and Map.get stayed flat (O(1) on average).


## Build 2
### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** I started Build 2 from the starter project and ran the Build 2 checks: search, filter and sort events, a merge sort written by hand, tests for S02 to S06, and an `npm test` script.
- **What came back:** The search, sorting and test files already existed. `npm test` ran 194 tests with 0 failures, covering S02 to S07 for both the memory and SQLite repositories.
- **What was wrong (or "nothing"):** I checked that `sorting.js` does not call the built-in `.sort(` (nothing found), and that sorting does not change the original list (tests pass). The S04 criteria were missing from `docs/build-2.md`, so I wrote three: publish and unpublish, no tiers gives `INVALID_STATE`, and a non-organizer gets `FORBIDDEN`.



## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.

### Prompt 2: review the Build 3 starter code
- **What I asked:** I ran npm test and npm start on the starter code and read bookingStateMachine.js, docs/architecture.md and the HTTP files against the Build 3 prompt.
- **What came back:** npm test passed (194 tests, 0 failures), including the state machine, router and HTTP app tests. /health returned {"status":"ok"}. docs/architecture.md has the layers, data model and booking life cycle diagrams, with a sentence for each layer.
- **What was wrong (or "nothing"):** In bookingStateMachine.js, `refunded` was listed as a state but had no entry in BOOKING_TRANSITIONS, although the prompt says it is final. It worked only because unknown states were refused by default. I added `refunded: Object.freeze([])` so the table matches the diagram and Build 8 can rely on it.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** The Build 4 prompt: an in-memory repository, event and booking services, a mock payment gateway, the API routes, `docs/api-examples.md` and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, wiring in `src/server.js`, an error-code-to-status map in `src/http/app.js`, `docs/api-examples.md` and `test/api.test.js`.
- **What was wrong (or "nothing"):** In the Build 3 code, every DomainError came back as 400, so `SOLD_OUT` and `NOT_FOUND` would have had the wrong status; added one code-to-status map in `app.js`. The validation helpers lived privately inside `inventory.js`, so reusing them meant moving them to `src/domain/validation.js` rather than copying. Known gap left on purpose: two bookings at the same moment can both take the last seat (Build 5). *(My own review: add what you find when you read the code.)*
- **Rules I was unsure about:** whether `venue` is required (kept optional, as in Build 2); whether a stranger paying someone else's booking should get 403 or 404 (chose 403 `FORBIDDEN`); added `unpublish`, `GET /api/events/:id` and `GET /api/bookings/:reference`, which the prompt did not list but S04 and the curl examples need.


### Prompt 2: review the Build 4 starter code
- **What I asked:** I started the server, opened /docs, ran npm test, and checked docs/api-examples.md against the real routes. I then called the API myself with PowerShell: sign up, create an event, add a tier, publish, book, pay and cancel.
- **What came back:** The API tests passed and /docs listed every route. The flow worked: a declined card gave PAYMENT_DECLINED and left the booking pending, a valid card made it paid, paying twice gave INVALID_TRANSITION, cancelling a paid booking gave INVALID_STATE, and booking past the last seat gave SOLD_OUT.
- **What was wrong (or "nothing"):** api-examples.md still described the x-user-id header from the original Build 4 prompt, and a call with that header returned 401 UNAUTHENTICATED, because login with Bearer tokens was added in Build 7. I rewrote the file to sign up first and send the token, and added limit and offset and GET /api/bookings. The examples also use bash syntax, so in Windows PowerShell I used curl.exe or Invoke-RestMethod instead.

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

### Prompt 3: review the Build 5 starter code
- **What I asked:** I ran npm run seed and npm run oversell, read the UPDATE statement in src/repositories/sqlite.js, and ran test/oversell.test.js with the fix removed and with it back.
- **What came back:** The old way let all 50 bookings through (59 bookings for 10 seats) while the sold column still said 10 of 10. The atomic UPDATE gave 1 success and 49 SOLD_OUT, with 10 bookings for 10 seats.
- **What was wrong (or "nothing"):** Nothing was wrong with the final code. The CHECK on sold did not catch the Build 4 bug, because every racing request saved sold = 9 + 1, so only counting rows in bookings showed it (a lost update). To prove the test guards the fix, I changed the WHERE condition to capacity + 1000. Three SQLite tests failed with "CHECK constraint failed", because the CHECK stopped the oversell but the request crashed instead of returning SOLD_OUT. I restored the fix with git restore and the tests passed again. The restart test passed too.


## Build 6

### Prompt 1: review the Build 6 starter code
- **What I asked:** I opened the site, read home.js, event.js, index.html and event.html, and checked them against the Build 6 prompt and the "Done when" list.
- **What came back:** The pages and the mock data existed, but home.js and event.js imported ../ui.js and both HTML files linked /css/styles.css. Neither file was in the repo, so the site could not load.
- **What was wrong (or "nothing"):** I wrote public/js/ui.js (el, clear, formatMoney, formatDate, formatCountdown) and public/css/styles.css to match what the pages import. ui.js builds nodes with textContent and never innerHTML. I then checked in the browser: the events list showed prices like ₦5,000, and I tested the filters and sort, a sold-out tier with a disabled button, booking with a countdown, a declined card that allows a retry, and the quantity limit.

## Build 7

### Prompt 1: review the Build 7 starter code and connect the website
- **What I asked:** I checked the Build 7 backend (npm test: 35 login and roles tests passed) and compared the website with the real API. I replaced the mock api.js with one that uses fetch and added session.js, nav.js, login, My tickets and My events pages.
- **What came back:** The backend for signup, login, tokens, roles and private data already existed. The website still ran on mockData.js, and the login, tickets and organizer pages did not exist.
- **What was wrong (or "nothing"):** The real event list returns summaries (tierCount, minPriceCents, seatsLeft) with no tiers array, so home.js cards would have broken; I changed them to use minPriceCents and seatsLeft. The real booking has no holdUntil yet (Build 8), so I only start the checkout countdown when holdUntil exists. I tested in the browser: organizer creates, adds tiers and publishes; attendee books and pays; a second attendee sees no bookings; an attendee cannot use the organizer page.



## Build 8

### Prompt 1: refunds, cancelling and the waitlist (docs/build-8.md)
- **What I asked:** The Build 8 prompt: a clock, a refund policy, cancelling paid bookings with the seats released exactly once, and a waitlist with timed offers, each with tests.
- **What came back:** `src/lib/clock.js`, `src/domain/refundPolicy.js`, an idempotent refund in the mock gateway, `claimBookingStatus` (a compare-and-set on the booking status), paid cancellation in `bookingService.js`, `waitlistService.js`, and tests for every refund boundary (exactly 7 days, 6 days 23 hours, exactly 2 days, 1 day 23 hours), cancelling twice, two cancels at the same moment, waitlist order, an offer expiring and passing on, and `OFFER_EXPIRED`.
- **What was wrong (or "nothing"):** The branch was built before my Build 6 and 7 website work, so merging it into a new `build-8` branch from `main` was the safe way to combine them. It had no unpaid-hold expiry (S10), no maintenance job, no waitlist routes, and the real server never created the waitlist service or ran any timer, so the waitlist and expiry rules were only reachable from tests.

### Prompt 2: unpaid bookings expire (S10)
- **What I asked:** Give each pending booking a hold time, cancel old pending bookings and release their seats once, and refuse payment after the hold with `BOOKING_EXPIRED`.
- **What came back:** `holdUntil` (10 minutes after `createdAt`, computed and not stored), `expirePending()` in `bookingService.js`, `listStalePendingBookings` in both repositories, `src/jobs/maintenance.js`, and `test/expiry.test.js` with 6 tests using a controlled clock. An expired booking is marked cancelled with `cancelledAt` set to the hold time, so `pay` can tell "expired" from "cancelled by the user".
- **What was wrong (or "nothing"):** An edit of mine deleted the `refundFor` helper from `bookingService.js`. 25 tests failed with "refundFor is not defined", which is how I found it, and I put the function back. A second edit put the new `listWaitlistForUser` method inside `close()` in `sqlite.js`, which would have stopped the server from loading, and I moved it out. Both were caught by `node --check` and `npm test` before I committed. The pay path also checks the hold itself, because the job might not have run yet when someone pays.

### Prompt 3: wire it into the server and the website
- **What I asked:** Routes for the waitlist, the accept step and a refund preview, documented in OpenAPI; the waitlist service and the maintenance timer created in `server.js`; and a website that shows the refund before cancelling, offers "Join waitlist" on sold-out tiers, and shows offers with a countdown.
- **What came back:** `GET /api/bookings/:reference/refund`, `POST` and `GET /api/waitlist`, `POST /api/waitlist/:id/accept`, `onSeatsFreed` so freed seats are offered to the waitlist, a maintenance timer every 30 seconds, `test/waitlistApi.test.js`, and the website changes in `api.js`, `event.js` and `tickets.js`. The full suite passes with 232 tests.
- **What was wrong (or "nothing"):** `test/openapi.test.js` failed because its list of expected routes did not include the four new ones, and I had to add them. there was offer countdown and the refund confirmation worked as described.



## Build 9

### Prompt 1: review the Build 9 starter code and bring it into my project
- **What I asked:** I checked the old `build-9` starter branch against my merged Build 8 work, then ran the tests and the full path in the browser: signed tickets, staff check-in, forged and repeated scans, security headers, rate limiting and CI.
- **What came back:** A check-in service with an atomic "insert if absent" (`recordCheckin`), signed ticket tokens, security headers, a rate limiter, a CI workflow, and tests for forged, duplicate, cancelled, wrong-event and simultaneous scans.
- **What was wrong (or "nothing"):** A trial merge of the old branch conflicted in 9 files (the expiry job, repositories, `server.js`, `bookingService.js`, the OpenAPI files and the log), because it repeated work I had already done in Build 8. I did not merge it. I copied only the 7 new files and wired them in by hand. Three of those files were broken: `ticketToken.js` used `signToken` and `verifyToken` without importing them, `ci.yml` had no `on:` trigger so GitHub would never have run the tests, and `rateLimit.js` had an empty cleanup block, so its map could grow forever. The test file also called the refund preview `/refund-preview`, while my website and Build 8 tests use `/refund`, so I kept my name and changed the test.
- **What I checked:** `npm test` passes with 251 tests, including a forged code (`INVALID_TICKET`), a duplicate scan (`ALREADY_CHECKED_IN`), a cancelled booking's code, an attendee trying to scan (403) and two simultaneous scans where exactly one is admitted. CI run #4 on GitHub went red when the routes were not wired yet, and run #5 went green after I wired them. In the browser I booked and paid as an attendee, showed the ticket code, and checked it in as staff. A second scan was rejected with the time of the first, and a code with one character changed was rejected as not valid.
- **Rules I was unsure about / known gaps:** `public/js/qr.js` was not in the repo, so the ticket shows its signed code as text and the QR image is not done. `TICKET_SECRET` falls back to a key derived from `AUTH_SECRET` when it is not set, which is fine for development but should be set separately in real use.
