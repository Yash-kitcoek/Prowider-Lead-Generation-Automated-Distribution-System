# Architecture

```mermaid
flowchart LR
  Visitor -->|POST /api/leads| Leads[Lead service]
  Leads -->|1. save lead| DB[(PostgreSQL)]
  Leads -->|2. allocate| Engine[Allocation engine]
  Engine -->|assignments, quota, cursor and outbox in one transaction| DB
  Gateway[Payment gateway or simulator] -->|signed webhook| Hook[Webhook handler]
  Hook -->|payment, subscription, new quota period| DB
  Worker[Outbox worker] -->|claim, then record result| DB
  Worker -->|send outside any transaction| Email[Email or simulator]
  Dashboard -->|poll every 4 s| DB
```

Route handlers only authorize, validate and call a service in `src/lib`.

## Data model

```mermaid
erDiagram
  Service ||--o{ ProviderService : ""
  Provider ||--o{ ProviderService : offers
  Service ||--|| RotationState : "has cursor"
  Service ||--o{ Lead : "requested in"
  Lead ||--o{ LeadAssignment : "0 or 3"
  Provider ||--o{ LeadAssignment : receives
  Provider ||--o{ ProviderQuotaPeriod : has
  ProviderQuotaPeriod ||--o{ LeadAssignment : counts
  LeadAssignment ||--|| NotificationOutbox : notifies
  Provider ||--o{ Payment : makes
  Payment ||--o{ PaymentEvent : receives
  Payment |o--o| ProviderQuotaPeriod : opens
```

`User`, `AuditLog` and `RateLimit` stand alone. No foreign key cascades, so history cannot disappear by accident.

| Guarantee | Enforced by PostgreSQL |
| --- | --- |
| One enquiry per mobile and service | `UNIQUE (mobileNormalized, serviceId)` |
| A provider gets a lead once | `UNIQUE (leadId, providerId)` |
| Never more than the quota | `CHECK (leadsUsed <= quotaLimit)` |
| A payment event applies once | `UNIQUE (eventId)` |
| A payment opens one quota period | `UNIQUE (paymentId)` |
| One notification job per assignment | `UNIQUE (assignmentId, channel)` |

"Exactly three or zero" is guaranteed by the allocation transaction and verified by the database checks. It is not a database constraint.

Timestamps are `timestamptz`. The first migration sets the database time zone to UTC, because the Prisma driver adapter sends timestamps without an offset.

## Allocation

The lead is saved first, in its own transaction. Allocation then runs at READ COMMITTED with explicit row locks:

1. Lock the service's `RotationState` row, then the lead. This puts leads for one service in a queue.
2. Lock every mandatory and pool `Provider` row in ascending id.
3. Lock their current `ProviderQuotaPeriod` rows in the same order.
4. Check the mandatory providers: active, offering the service, subscribed, below quota.
5. Scan the pool from the cursor, wrap around once and skip ineligible providers.
6. If a place is empty, save the reason and commit with no other change.
7. Otherwise increment three counters (`WHERE leadsUsed < quotaLimit`, and exactly three rows must change), insert three assignments and three outbox jobs, mark the lead allocated and move the cursor. Commit it all together.

**Why both kinds of lock?** Providers 1 and 4 serve Service 1 and Service 3. The rotation lock covers one service only, so the provider locks protect quotas shared between services. One fixed lock order prevents circular waits.

**Fairness** is round-robin over the providers eligible at that moment. The cursor lands just after the last provider picked, and moves only when an allocation commits. It lives in PostgreSQL, so restarts and multiple servers do not affect it.

**Failures.** Deadlocks and serialization conflicts are retried up to four attempts with a short random delay. Any other error rolls back and leaves the lead pending as `ALLOCATION_ERROR` for an admin to retry.

## Quota periods

A period starts when a payment succeeds and lasts one calendar month in UTC, start included and end excluded. A renewal closes the running period and opens a new one with a limit of 10, so earlier usage stays on record. Unused leads do not carry over. When a period ends without renewal, the provider counts as unsubscribed.

`leadsUsed` is a counter that changes in the same transaction as the assignments. The database checks compare it with the actual rows.

## Payment webhook

| Header | Value |
| --- | --- |
| `x-prowider-event-id` | Unique event id |
| `x-prowider-timestamp` | Unix seconds |
| `x-prowider-signature` | Hex HMAC-SHA256 of `<event id>.<timestamp>.<raw body>` |

The handler verifies the signature over the exact raw body in constant time, then requires the timestamp to be within five minutes. Only then does it parse JSON or write anything.

In one transaction it locks the payment, inserts the event, and compares provider, amount and currency.

- Same id and same payload: acknowledged as a duplicate, no effect.
- Same id, different payload: 409 and an audit entry.
- New event for a finished payment: recorded and ignored.

Events with a bad signature are not stored. Otherwise an attacker could reserve an event id and block the genuine delivery.

## Notification outbox

A worker claims due jobs with `FOR UPDATE SKIP LOCKED` and a 60-second lease, commits, sends, then records the result. If it crashes, the lease expires and another run picks the job up. A lease token stops a slow worker from overwriting the new owner's result.

Failed jobs wait 30 s, 60 s, 120 s and so on, plus up to 20% jitter. After five attempts a job is `FAILED` until an admin retries it. Retries update the same row and never touch assignments.

## Security

- **Demo login.** `/api/auth/demo` gives any visitor an admin session, so evaluators need no credentials. Remove it before real use; the password login behind it stays.
- Passwords use scrypt. The session cookie is signed, `HttpOnly`, `SameSite=Lax`, `Secure` in production, and lasts 8 hours. The role is read from the database on each request.
- Every admin API checks the session on the server. Mutations must also have a matching `Origin` header.
- Public enquiries are limited to 60 per minute per IP address and logins to 10, counted in PostgreSQL. Only a keyed hash of the address is stored.
- Bodies are limited to 16 KB and validated with Zod.
- Logs and audit entries contain ids and masked mobile numbers only.
