# API reference

Every response uses one of two shapes:

```json
{ "success": true, "data": {} }
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "...", "fields": { "mobile": ["..."] } } }
```

**Admin** routes need the session cookie. Admin POST requests also need an `Origin` header matching the host. They can return 401 `UNAUTHENTICATED`, 403 `FORBIDDEN` or 403 `CROSS_ORIGIN`.

Any route can return 500 `INTERNAL_ERROR`. Routes with a JSON body can return 400 `BAD_REQUEST`, 413 `PAYLOAD_TOO_LARGE` or 422 `VALIDATION_ERROR`.

## Public

### `POST /api/leads`

```json
{ "customerName": "Asha", "mobile": "98765 43210", "city": "Pune", "serviceId": 1, "description": "Need a quote" }
```

201 when saved, whether allocated or pending:

```json
{ "success": true, "data": { "leadId": "…", "status": "ALLOCATED", "providerIds": [1, 2, 3] } }
{ "success": true, "data": { "leadId": "…", "status": "PENDING_ALLOCATION", "pendingReason": "MANDATORY_PROVIDER_INACTIVE" } }
```

Pending reasons: `MANDATORY_PROVIDER_INACTIVE`, `MANDATORY_PROVIDER_SUBSCRIPTION_INACTIVE`, `MANDATORY_PROVIDER_QUOTA_EXHAUSTED`, `INSUFFICIENT_ELIGIBLE_PROVIDERS`, `ALLOCATION_ERROR`.

Errors: 409 `DUPLICATE_ENQUIRY`, 429 `RATE_LIMITED`.

### `GET /api/health`

200 `{ "database": "up" }` or 503 `DATABASE_UNAVAILABLE`.

### `POST /api/auth/demo`, `POST /api/auth/login`, `POST /api/auth/logout`

`POST /api/auth/demo` takes no credentials and starts an admin session. It exists for this demo only, and the login page uses it. Errors: 403 `CROSS_ORIGIN`, 429 `RATE_LIMITED`.

Login body: `{ "email": "…", "password": "…" }`. Sets the session cookie. Errors: 401 `INVALID_CREDENTIALS`, 403 `CROSS_ORIGIN`, 429 `RATE_LIMITED`.

## Payments

### `POST /api/subscribe` (admin)

Body: `{ "providerId": 1, "plan": "MONTHLY" }`. Creates a pending payment and activates nothing. The server sets the price, in paise. 201:

```json
{ "paymentId": "…", "reference": "pay_…", "amount": 99900, "currency": "INR", "status": "PENDING" }
```

### `POST /api/webhook/payment-success` (signed)

Handles both outcomes. Headers and signature are described in [ARCHITECTURE.md](ARCHITECTURE.md#payment-webhook).

```json
{ "type": "payment.succeeded", "data": { "reference": "pay_…", "providerId": 1, "amount": 99900, "currency": "INR" } }
```

`type` is `payment.succeeded` or `payment.failed`. 200 returns `{ "duplicate": false, "outcome": "PAYMENT_SUCCEEDED" }`. Other outcomes are `PAYMENT_FAILED` and `IGNORED_PAYMENT_FINAL`.

Errors: 401 `INVALID_SIGNATURE` or `STALE_TIMESTAMP`, 404 `UNKNOWN_PAYMENT`, 409 `EVENT_ID_REUSED`, 422 `PAYMENT_MISMATCH`.

## Dashboard (admin)

Invalid queries return 400 `INVALID_QUERY`. `pageSize` is 1 to 50, default 5.

| Route | Query | Returns |
| --- | --- | --- |
| `GET /api/dashboard/providers` | none | Eight providers with quota, plus pending counts by reason |
| `GET /api/dashboard/leads` | `providerId`, `search`, `serviceId`, `page`, `pageSize` | `items`, `total`, `page`, `pageSize`, `hasNextPage` |
| `GET /api/dashboard/updates` | `search`, `serviceId`, `pageSize`, `pages=1,1,1,1,1,1,1,1` | Both of the above from one database snapshot. The dashboard polls this. |

## Test tools (admin)

| Route | Body | Effect |
| --- | --- | --- |
| `POST /api/test-tools/generate-batch` | `count` (1, 10, 20), `service` (1, 2, 3, `"mixed"`), `duplicates`, `simulateNotificationFailure` | Sends leads at once, then runs the database checks |
| `POST /api/test-tools/simulate-webhook` | `providerId`, `mode` (`success`, `failed`, `duplicate`, `invalid-signature`) | Creates a payment and delivers a signed event to the webhook handler |
| `POST /api/test-tools/provider-state` | `providerId` with `isActive` or `subscriptionStatus: "EXPIRED"` | Changes a provider. Cannot activate a subscription. |
| `POST /api/test-tools/retry-allocation` | optional `leadId` | Retries up to 50 pending leads, oldest first |
| `POST /api/test-tools/retry-notifications` | optional `id`, `simulateFailure` | Retries failed jobs |
| `GET /api/test-tools/invariants` | none | Database checks with counts and PASS or FAIL |
| `GET /api/test-tools/state` | none | Providers, pending leads, unsent notifications, recent payments |

## Scheduler

`GET /api/internal/notifications/process` with `Authorization: Bearer <CRON_SECRET>` processes due notifications. An admin can `POST` to the same path.
