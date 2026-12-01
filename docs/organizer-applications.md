# Organizer applications

How someone becomes an organizer: they apply with their Cheche account, and platform staff decide.

## Flow

1. The person signs in (or signs up) with the guest sign-in: a mobile confirmed by SMS code.
2. `POST /v1/customer/organizer-application` sends the application. Name and mobile come from the account.
3. Platform staff list and read applications (`/v1/platform/organizer-applications`).
4. **Approve** creates the organization (hidden MAIN branch, OWNER and VIEWER roles) and makes the applicant its
   Owner, in one transaction. **Reject** records a reason the applicant reads; they may apply again.
5. The new Owner signs in on the staff side with the same mobile and password.

## Business licence

Optional. `PUT /v1/customer/organizer-application/document` (PDF, JPEG or PNG, up to 5 MB, checked by contents) before
applying, then `document_id` in the application. The bytes are kept in `organizer_document`, not in the uploads folder,
which is public. Only platform staff download it (`…/organizer-applications/{id}/document`, as an attachment). Files
uploaded and never sent stay until the person uploads again.

## Rules

- One waiting application per person (`uq_organizer_application_pending_user`).
- Anyone with a staff assignment (inactive ones count) can't apply: one person belongs to one organization.
- A decision is final. Both writes take the same per-person lock as staff assignments.
- Approving and rejecting need `ORGANIZATIONS` create at platform scope; reading needs view.

## Data

`organizer_application` holds personal and, optionally, bank details. Bank details are returned only by the single
application read. They are not connected to payments: Cheche Pay credentials are still set per organization.

## SMS on a decision

Each decision queues one SMS to the applicant's mobile in `message_outbox`, in the same transaction, so the usual
worker sends and retries it (same daily and per-number limits).

- Approved (`ORGANIZER_APPROVED`): the three steps to start: open sign-in, use Team sign-in, create an event.
- Rejected (`ORGANIZER_REJECTED`): the reason (cut at 200 characters) and where to apply again.
- Links need `WEB_APP_URL`. Without it the text says what to do, with no link.

## Not decided yet

- The terms text and its version are set by the website; they need legal wording.
- How long rejected applications are kept.
