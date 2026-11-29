# Printed ticket batches

Paper tickets for physical events. The organizer picks an event, one ticket type, a quantity and a face value. The
batch is set aside and printed straight away, and the tickets can be handed out or sold anywhere. Each guest enters
with one scan. Unsold tickets can be returned by their codes. Each batch shows how many tickets were issued, returned
and scanned.

**The pilot has no shops, sellers or sales locations.** There are no tables, fields or free text for them, and no
outlet reports. Stock is tracked per batch only.

**Needs migrations `20261213000000` to `20261213000003`** (see "Tables" below). Run them before starting this
code. Until they have run, almost every endpoint answers 500, because every event read selects `event.online_sales`
and every ticket read selects `registration.batch_id`.

## How it works

- **A printed ticket is an ordinary ticket** (a `registration` row). It is `CONFIRMED` from the start, and its code
  comes from the same platform-wide code space as online tickets. It belongs to its batch instead of an order, and
  has no holder.
- **It takes its place once.** Every count of places taken (checkout, the public page's "open" flag, capacity edits,
  the staff summary) reads ticket rows by status. So a batch of 30 leaves 30 fewer places for online sales and staff
  orders. Reprinting changes nothing, and a returned ticket gives its place back once.
- **The gate admits it under the usual rules.** The code must belong to this event and the event must be
  `PUBLISHED`. The admission window applies, and each ticket gets one admission for the whole event. The original
  sheet and a reprint therefore admit at most one guest. Cancelling the event voids unused printed tickets, like any
  other ticket.
- **No buyer, no order.** Issuing a batch records no buyer, order, payment, receipt or SMS. The per-mobile purchase
  limit counts tickets of orders only, so printed tickets never use up a buyer's allowance. Public checkout and staff
  orders keep sharing it as before.
- **The face value is fixed per batch.** Leave `price_amount` out to use the price a new order pays right now (a
  scheduled price window counts), or give your own; `"0"` is free. Later price changes and later batches don't touch
  it, and the print view always shows the batch's price.
- **Attendee details.** Blank tickets are allowed only when every attendee detail is optional: a `QUICK` event, or a
  `DETAILED` event with nothing `REQUIRED`. Otherwise the request fails with 409 `holder_details_required`
  (`details.required` lists the details). Register each guest instead, through a staff order. Their tickets print
  from the order, with or without the name as the ticket design's `show_guest` decides.
- **When:** `DRAFT` and `PUBLISHED` events that haven't ended. The online sales window doesn't apply to paper.

### Paper-only events: `event.online_sales`

`online_sales: false` closes new public checkout and the public sign-up form (409 `online_sales_closed`), even after a
hold expires or printed tickets come back. The public page keeps its normal visibility rules and shows
`online_sales: false` with `registration_open: false`. Staff orders and printed batches still work. A payment
already in progress can still complete, and a retry of an earlier order still gets its original answer. The default
is `true`. Set it with the event create and update endpoints.

## Endpoints

All of them are under `/v1/organizations/{organizationId}/events/{eventId}/ticket-batches` and use the Guests module.

| Method and path | Permission | Does |
|---|---|---|
| `POST /` | Guests › create | issues a batch (header `Idempotency-Key` required) |
| `GET /` | Guests › view | the event's batches, newest first, with counts |
| `GET /{batchId}` | Guests › view | one batch with its counts |
| `GET /{batchId}/print` | Guests › create | everything needed to print or reprint, **including the codes** |
| `POST /{batchId}/returns` | Guests › update | gives back unsold tickets by their codes |

Issuing a batch and reading its codes need the same right as issuing tickets. Returning needs the right the door
uses. The list and the batch reads never carry codes, so a viewer can follow the counts without seeing live tickets.
Branch-limited staff get 403, as on every event route for now.

### Issue: `POST /`

```json
{ "ticket_type_id": "…", "quantity": 30, "price_amount": "500" }
```

- `quantity`: 1 to 500. `price_amount`: optional, in the ticket type's currency.
- **201** with the batch (below). The same `Idempotency-Key` and body again returns the original batch with **200**
  and issues nothing new. The same key with another body is 409 `idempotency_key_reused`.
- Errors:
  - 400 `validation_error`
  - 404: unknown event or ticket type
  - 409 `holder_details_required`
  - 409 `invalid_event_state`: CLOSED, CANCELLED or ended
  - 409 `ticket_type_inactive`
  - 409 `capacity_reached`: `details.scope` is `EVENT` or `TICKET_TYPE`, plus `details.remaining`

### The batch (issue, list, one batch)

```json
{
  "id": "…", "event_id": "…", "number": 1,
  "ticket_type": { "id": "…", "code": "GA", "name": "General Admission" },
  "price": { "amount": "500.00", "currency": "ETB" },
  "quantity": 30, "issued_by": "…", "issued_at": "2026-11-29T08:00:00.000Z",
  "counts": { "issued": 30, "returned": 5, "scanned": 12, "outstanding": 13 }
}
```

- `issued`: tickets printed. This number never changes.
- `returned`: unsold tickets given back. Tickets voided by an event cancellation don't count here.
- `scanned`: tickets admitted at the door (first admissions).
- `outstanding`: neither returned nor scanned yet. Such a ticket may still be for sale, or already with a guest who
  hasn't arrived.

### Print view: `GET /{batchId}/print`

This is the exact response the website prints from.

```json
{
  "batch": { "…": "the batch, as above" },
  "event": {
    "name": "Coffee Festival",
    "starts_at": "2027-03-12T06:00:00.000Z", "ends_at": "2027-03-12T14:00:00.000Z", "doors_open_at": null,
    "timezone": "Africa/Addis_Ababa",
    "venue": { "name": "Millennium Hall", "city": "Addis Ababa" },
    "organization": { "name": "Selam Events" }
  },
  "design": null,
  "tickets": [
    { "code": "K7M2Q9XP", "position": 1, "state": "AVAILABLE" },
    { "code": "M2Q9XPK7", "position": 2, "state": "RETURNED" }
  ]
}
```

- `design`: the event's ticket design, the same shape as `GET …/ticket-design`. `null` means the standard designs.
  It's included so staff without Events › view still print with the event's look.
- `state`:
  - `AVAILABLE`: valid at the door.
  - `ADMITTED`: already used.
  - `RETURNED`: given back, void.
  - `CANCELLED`: voided with the event.
  - Print `AVAILABLE` tickets.
- **Each QR holds its ticket's code and nothing else.** Draw it black on white with its quiet zone, and print the
  readable code next to it on every ticket. These tickets have no name, so leave the name line out. The face value
  is `batch.price`; it is hidden when it's free or the design's `show_price` is false.
- Reading never writes anything. Calling it again to reprint returns the original codes and takes no place.

### Return: `POST /{batchId}/returns`

```json
{ "codes": ["K7M2Q9XP", "m2q9 xpk7"] }
```

- 1 to 100 codes, scanned or typed. Lower case and spaces are fine, and duplicates count once.
- **200** `{ results: [{ code, outcome }], batch }`. Each `outcome` is one of:
  - `RETURNED`: voided now. The code no longer admits anyone and its place is free.
  - `ALREADY_RETURNED`: a retry. Nothing changes.
  - `ALREADY_ADMITTED`: the ticket already let a guest in, so it can't come back.
  - `NOT_RETURNABLE`: voided with a cancelled event.
  - `NOT_IN_BATCH`: not a code of this batch (another batch's, an online ticket's, or a typo).
- No refund case is opened, because issuing a batch recorded no payment.
- 409 `invalid_event_state` for a cancelled event.

**A return and a gate scan of the same ticket never both succeed.** A return locks the event `FOR UPDATE`, then the
ticket type, then the tickets. A gate key-share locks the event, then the ticket, so the two run one after the other.
Whichever goes second sees the first: an admitted ticket is `ALREADY_ADMITTED`, and a returned one is refused at the
door (409 `ticket_not_admissible`).

### Printed tickets elsewhere

- **Guest list:** printed tickets appear with `order: null` and `batch { id, number }`. The CSV shows "Printed" as the
  source and "Printed batch N" instead of an order reference.
- **Return from the guest list** (`POST …/registrations/{id}/return`, or the status route's `CANCELLED`): the same as
  a batch return. The ticket is voided and counted as returned, with no refund case.
- *Bring back* and *Change ticket type* are refused for printed tickets with 409 `batch_ticket_not_changeable`.
- **Check-in reply:** `ticket.order` is `null` and `ticket.batch { number }` names the batch.
- **Receipts** are unchanged and cover only the buyer's own order. A batch's codes are only ever in the print view.

## Tables

- `ticket_batch` (`20261213000000`):
  - columns: `organization_id`, `event_id`, `ticket_type_id`, `number` (per event), `quantity` (1 to 500),
    `price_amount`, `currency`, `issued_by`, `issued_at`, `idempotency_key`, `request_hash`;
  - unique keys: `(event_id, number)` and `(organization_id, idempotency_key)`;
  - tenant composite foreign keys to the event and the ticket type.
- `registration.batch_id` (`20261213000001`):
  - `order_id` becomes optional, and `ck_registration_order_or_batch` requires exactly one of the two;
  - composite foreign key `(organization_id, event_id, batch_id)`;
  - `down()` refuses while printed tickets exist.
- `ticket_batch_return` (`20261213000002`):
  - one row per returned ticket (`uq_ticket_batch_return_registration`), with `returned_by` and `returned_at`.
- `event.online_sales` (`20261213000003`): boolean, default `true`.

## Proof

- **Unit tests** (on fakes): `tests/ticket-batch.service.test.ts` and `tests/ticket-batches.route.test.ts`.
- **PostgreSQL rows 116–120** in `tests/integration/authorization.test.ts`, one per acceptance example:

| Row | Covers |
|---|---|
| 116 | 100 → 70 → 70 (reprint) → 75 (5 returns) → 75 (retried return, 12 entries); counts 30 / 5 / 12 |
| 117 | names required: no blank batch, but a registered guest's ticket; names optional: a blank batch next to Hana's named ticket |
| 118 | a 500 batch while online is 700; Hana's allowance is untouched; no order, SMS, payment or case |
| 119 | two gates admit one guest; a scan racing a return has one winner; paper-only stays closed online |
| 120 | a buyer's receipt shows only their order; the codes need staff with Guests › create |

- **Still to check:** the print sheet in a browser, and real printing and scanning.

