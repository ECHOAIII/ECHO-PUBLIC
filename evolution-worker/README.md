# ECHO Evolution Worker

An isolated, cloud-hosted diagnostic scaffold for ECHO.

## Current scope

- Accepts only authenticated, small, structured technical error reports.
- Uses a strict field allowlist; arbitrary text, conversation contents, request bodies,
  cookies, authorization headers, session tokens, recovery codes, files, and images are rejected by omission.
- Can classify a sanitized report with Workers AI.
- Does not store reports.
- Does not modify source code, create commits, merge pull requests, or deploy production.

## Absolute database boundary

This Worker has no D1 binding and must never receive database credentials,
a D1 identifier, SQL execution endpoint, or a service binding to the production API.
Do not add D1, R2, KV, Durable Objects, or database-related bindings here.
The evolution engine must never create or run SQL, migrations, schema changes,
or data mutations.

## Configure locally / in Cloudflare

Set the ingestion secret outside source control:

```sh
npx wrangler secret put EVOLUTION_INGEST_TOKEN
```

Bind Workers AI through the included `[ai]` configuration.

## Routes

- `GET /health` — reports scaffold status and confirms database access is disabled.
- `POST /report` — accepts a sanitized report with a Bearer token.

Allowed report fields:
`component`, `errorCode`, `status`, `route`, `appVersion`,
`requestId`, `occurredAt`.

## Current safety status

This is diagnosis-only. It is not connected to `echo-api` and does not receive
automatic error reports yet. No GitHub write credential is configured. Any future
source-code repair must happen on a separate branch, pass tests, and be presented
as a pull request for human approval. Production deployment and merging remain
manual approval steps.
