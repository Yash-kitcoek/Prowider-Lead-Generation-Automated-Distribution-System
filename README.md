# Prowider

Prowider is a transactional lead distribution demo built with Next.js, PostgreSQL and Prisma. Its allocation engine enforces mandatory recipients, persistent round-robin fairness, monthly quotas and all-or-nothing assignment. Payment webhooks are HMAC-verified and idempotent, and notifications go through a retryable outbox.

**Live demo:** https://prowider-lead-distribution-ashy.vercel.app

| Page | Access | Purpose |
| --- | --- | --- |
| `/request-service` | Public | Customer enquiry form |
| `/dashboard` | Demo admin | Quotas, subscriptions and leads of all eight providers, refreshed every 4 seconds |
| `/test-tools` | Demo admin | Concurrent leads, webhook simulation, retries and live database checks |

More detail: [architecture and design decisions](docs/ARCHITECTURE.md), [API reference](docs/API.md).

![Provider dashboard](docs/screenshots/dashboard.png)

## Assignment rules

| Service | Always receives the lead | Rotation pool |
| --- | --- | --- |
| Service 1 | Provider 1 | two of 2, 3, 4 |
| Service 2 | Provider 5 | two of 6, 7, 8 |
| Service 3 | Providers 1 and 4 | one of 2, 3, 5, 6, 7, 8 |

Providers 1 to 4 offer Services 1 and 3. Providers 5 to 8 offer Services 2 and 3. If any of the three places cannot be filled, the lead stays pending with a reason and gets **zero** assignments. A mandatory provider is never replaced.

## Run it locally

You need Node.js 22.12 or newer and any PostgreSQL server (tested on 18).

1. Create two databases, for example `prowider` and `prowider_test`. The second name must contain `test`.
2. Install and configure:

   ```bash
   npm install
   cp .env.example .env.local   # then fill in the values
   ```

3. Create the tables, add the demo data and start:

   ```bash
   npm run db:deploy
   npm run db:seed
   npm run dev
   ```

The seed creates 3 services and 8 providers. **All eight start active, with an active subscription and an empty 10-lead period that lasts one month.** When it ends, leads stay pending until the subscription is renewed through a payment webhook, which the test tools can simulate. Running the seed again adds only what is missing and never changes leads, payments or provider state.

### Environment variables

| Name | Purpose |
| --- | --- |
| `DATABASE_URL` | Runtime connection. A pooled URL is fine. |
| `DIRECT_URL` | Optional unpooled URL for migrations and the seed |
| `TEST_DATABASE_URL` | Tests only. The suites drop and recreate databases named after it with a suffix. |
| `SESSION_SECRET`, `PAYMENT_WEBHOOK_SECRET`, `CRON_SECRET` | At least 32 random characters each |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Read by the seed, which stores only a scrypt hash |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional real email. Without them, delivery is **simulated** and only logged. |

### Admin login

Open `/admin/login` and choose **Log in as demo admin**. No email or password is needed.

This is for testing only: it lets any visitor use the test tools and read submitted enquiries, so use made-up details. A real service would require credentials. The password login already exists as `POST /api/auth/login`, using the `ADMIN_EMAIL` and `ADMIN_PASSWORD` from the seed. To go live, delete `src/app/api/auth/demo` and put a password form on the login page.

Everything behind the button is still protected: pages and admin APIs refuse requests without a signed session, and only a correctly signed webhook can activate a subscription.

## Try the hard cases

In `/test-tools`:

1. **20 at once** sends 20 simultaneous leads, then checks the database. Once a mandatory provider reaches 10, further leads are pending.
2. **10 duplicates at once** creates one lead and rejects nine with 409.
3. **Deactivate provider** on Provider 1, then create a Service 1 lead: it stays pending. Activate it again and choose **Retry all pending leads**.
4. **Duplicate webhook** delivers one signed event twice at the same moment and once more later. The quota resets once.
5. **Invalid signature** returns 401 and changes nothing.
6. Tick **Make their notifications fail**, create a lead, then choose **Retry all failed**. Assignments do not change.

![Test tools after 20 concurrent leads](docs/screenshots/test-tools.png)

## Tests

```bash
npm run lint
npm run typecheck
npm test             # unit tests, plus integration tests on real PostgreSQL
npm run build
npm run test:e2e     # needs the build and an installed Google Chrome
```

Results on 22 December 2026 (Windows 11, Node.js 24.18, PostgreSQL 18, local):

| Check | Result |
| --- | --- |
| Lint, type check, production build | Passed |
| Unit and integration tests | 118 passed, 0 failed, 0 skipped |
| Browser tests against the production build | 5 passed, 0 failed, 0 skipped |

| Scenario covered | Observed |
| --- | --- |
| 10 and 20 mixed leads at once | Every database check passes |
| 25 leads at once for one mandatory provider | Exactly 10 allocated, 15 pending |
| 30 leads at once sharing Providers 1 and 4 | Neither provider exceeds 10 |
| 10 copies of one enquiry at once | 1 lead saved, 9 rejected |
| 10 copies of one webhook at once | 1 payment change, 1 new quota period |
| Failure late in an allocation | Everything rolled back, retry succeeds |
| New database client and reloaded modules | Rotation continues where it stopped |
| Failed notifications, then retry | Same 3 assignments, same 3 jobs, all sent |
| Six notification workers at once | Each job sent once |

Checked on the live site on 22 December 2026:

| Request | Result |
| --- | --- |
| Public pages and `/api/health` | 200, database up |
| First Service 1 enquiry | 201, sent to Providers 1, 2, 3 |
| Same enquiry again | 409 |
| Same mobile, Service 3 | 201, sent to Providers 1, 2, 4 |
| Empty enquiry | 422 with a message per field |
| `/dashboard` and `/test-tools` without login | Redirected to the login page |
| Nine admin and scheduler API calls without login | 401 |
| Webhook with a forged signature | 401 |
| 20 mixed leads at once | 15 allocated, 5 pending because Provider 1 reached 10. Every database check passed. |
| 10 duplicates at once | 1 saved, 9 rejected |
| Service 2 lead while Provider 5 is inactive | Pending with zero assignments |
| Failed payment | Quota unchanged |
| One successful webhook delivered three times | Applied once, Provider 1 went from 10 used to 0 |
| Retry of 7 pending leads | 6 allocated, 1 still pending because Provider 4 reached 10 |
| 3 failed notifications, then retry | All 3 sent, database checks still pass |

## Deployment

The app runs on any Next.js host with PostgreSQL. `vercel.json` is set up for Vercel.

1. Create a PostgreSQL database (Neon, for example) and choose a hosting region close to it.
2. Set the variables above on the host. Do not set `TEST_DATABASE_URL` or `ADMIN_PASSWORD` there.
3. From your machine, with `DIRECT_URL` pointing at the new database, run `npm run db:deploy` and then `npm run db:seed`.
4. Deploy, then open `/api/health`.

## Known limitations

- **Email is at-least-once.** If a worker dies after sending but before saving the result, the job is sent again. The Resend adapter passes an idempotency key to reduce this. The adapter has not been tested against the live service, and seeded providers use `example.com` addresses.
- **Automatic retries need a trigger.** Due jobs are processed after each new lead, by the daily cron job in `vercel.json`, or by hand in the test tools.
- **Only Indian mobile numbers** are accepted.
- **Rate limits trust `x-forwarded-for`.** Vercel sets it. Behind another proxy, make sure clients cannot.
- **Open demo login.** Anyone can become the demo admin. See [Admin login](#admin-login).
- **One admin role.** Providers have no login of their own.
- **Pending leads are retried by an admin**, not automatically after a renewal.
