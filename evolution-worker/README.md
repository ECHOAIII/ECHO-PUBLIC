# ECHO Evolution Worker

The isolated cloud maintenance and self-repair service for ECHO.

## Current capabilities

- Authenticated, HMAC-SHA256 signed technical reports at `POST /report`.
- Read-only health endpoints: `GET /ping` and `GET /health`.
- Bounded streaming JSON intake (12 KiB maximum), strict JSON content type, UTF-8 validation, and request correlation IDs.
- Workers AI diagnosis with deterministic severity floors for HTTP 5xx failures.
- Automatic repair attempts only for high/critical server-side failures.
- Autonomous edits are restricted to three pure extension modules:
  - `evolution-worker/extensions/diagnostics.js`
  - `evolution-worker/extensions/prompt-library.js`
  - `evolution-worker/extensions/tool-registry.js`
- Extension source is checked for network, storage, dynamic-code, async, timer, loop, and direct-recursion capabilities before a write.
- A successful extension edit commits only to `echo-evolution`. GitHub Actions runs syntax checks, security tests, database-isolation checks, dependency audit, and a Wrangler dry-run build before deploying this Worker.
- Dependency requests are limited to exact npm versions, verified against the official registry, and submitted as draft pull requests. They are never installed automatically.
- ECHO self-improvement diagnostics can create a separate draft PR against `cloudflare-dashboard-build`. The first repair phase is restricted to `src/brain/self-improvement-engine.mjs`; required PR checks run before human review. No automatic merge or production deployment is performed.

## D1 administration

Evolution is bound to exactly ten D1 databases:
- `DB_MAIN` → `echo-public-memory`
- `DB_SHARD_01` through `DB_SHARD_09` → the corresponding ECHO shards.

Database administration is server-to-server only. Every `POST /database/*` request must be HMAC-SHA256 signed with the separate Cloudflare secret `EVOLUTION_DB_ADMIN_SECRET` (at least 32 bytes), using the same timestamp/signature headers as the report API. Browser-origin requests are rejected.

Routes:
- `POST /database/inspect`: inspect schema objects and optional table columns, indexes, and foreign keys.
- `POST /database/query`: bounded read-only SELECT (maximum 100 returned rows).
- `POST /database/execute`: parameterized CRUD and additive schema operations.
- `POST /database/migrate`: apply up to 20 statements as one D1 batch and record the migration ID in `__echo_evolution_migrations`.
- `POST /database/agent`: ask the Workers AI database agent to inspect the schema and perform up to five bounded query/repair steps. Set `allowWrites: true` to permit safe writes. Set `allowDataToModel: true` only when query rows may be sent to Workers AI. Destructive SQL still requires the explicit confirmation string.

Safety boundaries:
- SQL comments and multiple statements per operation are rejected.
- UPDATE and DELETE require WHERE; DELETE and DROP INDEX require the explicit confirmation string `ECHO_CONFIRM_DESTRUCTIVE`.
- DROP TABLE, destructive ALTER operations, ATTACH, DETACH, VACUUM, and transaction-control statements are blocked.
- SQL parameters are bound, not interpolated. Query results are capped.
- Sanitized operation metadata and SQL hashes are logged; SQL values and row contents are not logged.
- This Worker does not yet provide automatic exports/backups. Use D1 Time Travel or a verified `wrangler d1 export --remote` backup before schema migrations.

Set the secret from the `evolution-worker` directory:
```sh
npx wrangler secret put EVOLUTION_DB_ADMIN_SECRET
```
Do not reuse the ingestion secret. Never expose this secret to the browser.

## PowerShell administration client

A local Windows PowerShell client is provided at `scripts/database-admin.ps1`. It prompts for the admin secret as a secure input and signs the exact request body locally; the secret is never included in the request body or printed.

Run from the `evolution-worker` folder after configuring the Cloudflare secret:

```powershell
# Inspect the primary database
.\scripts\database-admin.ps1 -Action inspect -Target primary

# Inspect one shard
.\scripts\database-admin.ps1 -Action inspect -Target shard-03

# Ask the AI agent to review a database without writing
.\scripts\database-admin.ps1 -Action agent -Target primary -Goal "افحص بنية الجداول واكتشف مشاكل المخطط"

# Allow bounded writes, but do not send database rows to Workers AI
.\scripts\database-admin.ps1 -Action agent -Target shard-01 -Goal "راجع الفهارس واقترح تحسينات آمنة" -AllowWrites
```

For a read query or direct mutation, pass `-Sql`; optional bound values use `-Params`. For an agent that must analyze returned rows, add `-AllowDataToModel` only after deciding that those rows may be processed by Workers AI. Destructive DELETE or DROP INDEX also requires `-Confirmation ECHO_CONFIRM_DESTRUCTIVE`.

## Strict database and production boundary

The Worker has exactly ten allowlisted D1 bindings and no R2, KV, Durable Object, queue, or `echo-api` service binding. Database access is available only through the signed administration routes described above.

The autonomous extension editor remains unable to modify the Worker runtime, security boundary, package manifest, workflows, deployment configuration, tests, secrets, or database files. Signed database administration requests are handled separately by the allowlisted D1 administration module. Evolution cannot deploy the main ECHO application.

The dependency proposal route may open a draft pull request for review, but does not merge it or install packages.

## Cloudflare configuration

The Worker requires:

- Workers AI binding named `AI`.
- Secret `EVOLUTION_INGEST_SECRET`: a random value of at least 32 bytes, shared only with the server-side `echo-api` Worker.
- Secret `GITHUB_TOKEN`: a fine-grained GitHub token scoped to this repository with Contents read/write, Pull requests read/write, and Checks read permissions. It is used for the Evolution extension editor, dependency draft proposals, and the constrained ECHO self-repair draft-PR flow.
- Secret `EVOLUTION_DB_ADMIN_SECRET`: a separate random value of at least 32 bytes for signed D1 administration. Do not reuse the ingestion secret.

Never put any secret in browser JavaScript, GitHub source, logs, or chat messages.

The Wrangler configuration enables Workers Logs and Issues, redacts query strings, and samples 5% of traces to limit telemetry volume.

## Connect from echo-api

Configure on the server-side `echo-api` Worker:

- Variable `EVOLUTION_REPORT_URL`: the deployed Evolution URL ending in `/report`.
- Secret `EVOLUTION_INGEST_SECRET`: exactly the same random value configured on Evolution.

Use `integration/echo-api-reporter.js` only in trusted server-side error handling. It constructs a fresh allowlisted report object. Never forward raw request bodies, chat text, stack traces, cookies, authorization headers, session IDs, recovery codes, image bytes, or attachments.

The sender signs the exact JSON bytes using HMAC-SHA256 over:
`<unix_timestamp>.<raw_json_body>`.
The receiver enforces a five-minute timestamp window and rejects weak secrets. The report helper is best-effort and must never delay or fail the user's primary ECHO request.

## Routes

- `GET /ping`: read-only liveness check.
- `GET /health`: configuration and capability status, without exposing secret values.
- `POST /report`: diagnose a sanitized report; may attempt an allowlisted extension repair for high/critical HTTP 5xx.
- `POST /repair` and `POST /extend`: request a constrained extension edit.
- `POST /report` with a validated `diagnostic.repairProtocol`: create a draft ECHO self-repair PR against `cloudflare-dashboard-build`; this path cannot merge or deploy.
- `POST /repair/status` with `{ "pullRequestNumber": 123 }`: read the required PR validation status. The existing `{ "commitSha": "..." }` form remains for legacy Evolution deployment tracking.
- `POST /dependencies`: request a verified dependency draft PR.

All POST routes require the shared HMAC signature headers:
`X-Echo-Timestamp` and `X-Echo-Signature`.

## Local validation

```sh
npm install --ignore-scripts
npm run check
npm test
npm run build:check
```

The production deployment workflow repeats these checks and deploys only after they pass.
