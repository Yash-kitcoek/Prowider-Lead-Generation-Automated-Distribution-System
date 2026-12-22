<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Prowider rules

- A lead has exactly three assignments or none. Never replace a mandatory provider and never assign partially.
- All allocation goes through `src/lib/allocation/allocate.ts`. Keep its lock order: RotationState, Lead, Provider, ProviderQuotaPeriod.
- Payments lock Payment, Provider, ProviderQuotaPeriod. Only the signed webhook may activate a subscription.
- No network calls inside a transaction. Retrying a notification must never touch `LeadAssignment`.
- Every admin route calls `requireAdmin`. `/api/auth/demo` is deliberately open for this demo. Never log full mobile numbers, signatures or secrets.
- Before finishing: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`.
