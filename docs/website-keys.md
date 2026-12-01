# Website keys

How an organizer's own website (the web builder) reads that organizer's events, and only that organizer's.

## Flow

1. Someone who may update the organization (the Owner by default; never a Viewer) makes a key and chooses what it
   shares. The key (`evw_…`) is in that one reply and is never shown again.
2. They paste it into their website's settings. The website's server asks `GET /v1/integrations/website/context`
   whose key it is, shows the organizer's name, and saves the key once the person confirms.
3. The website reads events and totals with the key. Changing what is shared, or cancelling the key, applies to the
   next read.

## Managing the key

`/v1/organizations/:organizationId/website-key`, staff token, `ORGANIZATIONS` update on that organization for every
method.

| Method | Does |
|---|---|
| GET | The key in use (`key_last4`, `sharing`, `last_read_at`, `created_at`), or `null` |
| POST | Makes it; `201` with `website_key`. `409 website_key_exists` while one is in use |
| PATCH | Changes `sharing`: `events`, `registration_totals`, `check_in_totals` |
| DELETE | Cancels it (`204`) |

## Reading with a key

`/v1/integrations/website`, `Authorization: Bearer evw_…`, server to server, read only.

| Request | Returns | Needs |
|---|---|---|
| `GET /context` | organizer id, name and slug; what is shared | any key |
| `GET /events` | upcoming and live public events: the public catalog card plus `description`, `doors_open_at`, `registration_opens_at`, `registration_closes_at` | `events` |
| `GET /event-totals` | per event: `registration` (`capacity`, `confirmed`, `remaining`) and `check_in` (`checked_in`), each `null` when not shared; 25 events a page at most | one of the totals |

Totals cover published and closed events (any visibility) that haven't ended more than 30 days ago. Cancelled events
and drafts are left out.

Errors: `401 invalid_website_key` (unknown or cancelled: indistinguishable), `403 not_shared`,
`409 organization_inactive`, `429 rate_limited`.

## Rules

- The organization comes from the key. No request takes an organization id or slug.
- Only the key's SHA-256 is stored; the key is redacted from logs and error details.
- One key per organization is in use. Cancelled keys keep their row and never work again.
- Numbers only: nothing about a person, and no money taken.
- Sharing controls this connection only. Public events stay readable on the public catalog.
- Limits: 60 reads a minute per key; 30 refused keys a minute per IP. The IP limit also blocks good keys from that
  address while it lasts, and one web builder server may serve many websites, so a website must stop using a refused
  key.
