# Security checklist

| What we protect | How |
|---|---|
| Passwords | Stored only as salted scrypt hashes, never returned or logged |
| Login sessions | Signed HS256 tokens that expire; edited, expired or "alg none" tokens are rejected |
| Who can do what | Roles are checked on the server for every route; people only see their own bookings |
| Ticket codes | Signed with HMAC-SHA256 using a separate TICKET_SECRET; a code holds only the booking reference, no name or email |
| Forged and repeated scans | A bad signature is rejected; each booking is checked in once with an atomic insert, so two simultaneous scans admit one |
| Cancelled or refunded tickets | The booking status is checked at the door |
| Overselling and double release of seats | One atomic UPDATE reserves seats; cancelling is a compare-and-set |
| SQL injection | Every query uses ? placeholders |
| Cross-site scripting | The pages use textContent, never innerHTML; the Content-Security-Policy allows only our own scripts |
| Browser hardening | X-Content-Type-Options, Referrer-Policy, X-Frame-Options and CSP on every response |
| Guessing and flooding | Login and check-in are rate limited per IP address |
| Secrets | Read from environment variables; .env is ignored by Git; .env.example has no real values |

## Known limits

- Without TICKET_SECRET the server derives the ticket key from AUTH_SECRET. Set both in real use.
- Without AUTH_SECRET, logins end when the server restarts.
- The rate limiter keeps counts in memory, so it resets on restart and is per server.
- The payment gateway is a mock: no real money moves.
- The ticket code is shown as text. The QR image needs the vendored public/js/qr.js, which was not available.