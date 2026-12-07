# API examples (Build 4)

Every call the API supports, with `curl`, in the order you would use them:
sign up, create, publish, book, pay. Start the server first:

```bash
npm start          # listens on http://localhost:3000
```

The full reference, where you can also try each call, is at http://localhost:3000/docs.

Data is stored in SQLite (`data/ticketing.db`) and survives a restart. Run
`npm run seed` once for a few sample events, or delete the `data/` folder to
start empty. Ids and booking references are new each time: copy them from each
response into the variables below.

Calls that change data need a token. Sign up (or log in) to get one, then send
it as `Authorization: Bearer <token>`. Roles: `attendee` books and pays,
`organizer` creates and publishes events, `staff` does neither.

## Errors

Every error has the same shape:

```json
{ "error": { "code": "SOLD_OUT", "message": "Only 1 ticket(s) left in General" } }
```

| Code | Status | When |
|---|---|---|
| `VALIDATION`, `INVALID_JSON` | 400 | The input is missing or wrong |
| `UNAUTHENTICATED` | 401 | No token, or a bad or expired token |
| `PAYMENT_DECLINED` | 402 | The mock card was declined. The booking stays pending |
| `FORBIDDEN` | 403 | Wrong role, or not your event or booking |
| `NOT_FOUND` | 404 | No such event, tier, booking or route |
| `EMAIL_TAKEN`, `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION` | 409 | The request clashes with the current state |

## 1. Sign up (organizer and attendee)

```bash
curl -s -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"name":"Org One","email":"org1@example.com","password":"correct horse battery","role":"organizer"}'

curl -s -X POST http://localhost:3000/api/auth/signup \
  -H 'content-type: application/json' \
  -d '{"name":"Ada Obi","email":"ada@example.com","password":"correct horse battery"}'
```

`201` with `{"token":"...","user":{...}}`. Attendee is the default role. Use a new
email each time, or log in again with `POST /api/auth/login` (same body without
`name` and `role`). Copy each token:

```bash
ORG_TOKEN=paste-the-organizer-token-here
ADA_TOKEN=paste-the-attendee-token-here
```

## 2. Create an event (organizer)

```bash
curl -s -X POST http://localhost:3000/api/events \
  -H 'content-type: application/json' -H "Authorization: Bearer $ORG_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Landmark Centre","startsAt":"2027-03-20T17:00:00Z"}'
```

`201` with the new draft event. Copy its id:

```bash
EVENT_ID=paste-the-id-here
```

## 3. Add a ticket tier (organizer)

`priceCents` is whole cents (or kobo): 500000 is 5,000.00.

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/tiers \
  -H 'content-type: application/json' -H "Authorization: Bearer $ORG_TOKEN" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

`201` with the tier, `sold: 0` and `seatsLeft: 100`. Copy its id:

```bash
TIER_ID=paste-the-id-here
```

## 4. Publish the event (organizer)

```bash
curl -s -X POST http://localhost:3000/api/events/$EVENT_ID/publish \
  -H "Authorization: Bearer $ORG_TOKEN"
```

`200` with `"status":"published"`. An event with no tiers gets `409 INVALID_STATE`.
To take it off the public list again, call `/unpublish` the same way (publish it
again before you carry on).

## 5. Search published events (anyone)

All query parameters are optional: `q` (title or venue), `city`, `from`, `to`
(a date-only `to` includes the whole day), `maxPriceCents`, `onlyAvailable=true`,
`sort` = `date` (default), `price` or `availability`, and `limit` and `offset`
for paging.

```bash
curl -s 'http://localhost:3000/api/events?city=lagos&maxPriceCents=600000&sort=price'
```

`200` with the matching events. Drafts are never listed.

## 6. View one event (anyone)

```bash
curl -s http://localhost:3000/api/events/$EVENT_ID
```

`200` with the event and its tiers, including `seatsLeft` for each.

## 7. Book tickets (attendee)

```bash
curl -s -X POST http://localhost:3000/api/bookings \
  -H 'content-type: application/json' -H "Authorization: Bearer $ADA_TOKEN" \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}"
```

`201` with a `pending` booking, its `amountCents` and its `reference`. Copy the reference:

```bash
REF=paste-the-reference-here
```

## 8. View a booking (the attendee who made it)

```bash
curl -s http://localhost:3000/api/bookings/$REF -H "Authorization: Bearer $ADA_TOKEN"
```

`GET /api/bookings` lists all of your own bookings.

## 9. Pay for a booking (the attendee who made it)

The mock gateway never sees a card number. It takes a payment token instead:
`tok_success` pays, `tok_declined` is declined.

A declined card (`402 PAYMENT_DECLINED`, the booking stays pending):

```bash
curl -s -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H "Authorization: Bearer $ADA_TOKEN" \
  -d '{"paymentToken":"tok_declined"}'
```

A valid card (`200`, `"status":"paid"`):

```bash
curl -s -X POST http://localhost:3000/api/bookings/$REF/pay \
  -H 'content-type: application/json' -H "Authorization: Bearer $ADA_TOKEN" \
  -d '{"paymentToken":"tok_success"}'
```

Paying again gets `409 INVALID_TRANSITION`, and the card is not charged a second time.

## 10. Cancel an unpaid booking (the attendee who made it)

```bash
curl -s -X POST http://localhost:3000/api/bookings/$REF/cancel \
  -H "Authorization: Bearer $ADA_TOKEN"
```

`200` with `"status":"cancelled"`. A paid booking gets `409 INVALID_STATE`:
cancelling paid bookings means refunds, which arrive in Build 8.

## Health check

```bash
curl -s http://localhost:3000/health
```