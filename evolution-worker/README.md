# ECHO Evolution Worker

The single canonical cloud diagnostic Worker for ECHO.

## Current phase: authenticated diagnosis only

- Receives structured, sanitized error metadata at `POST /report`.
- Verifies an HMAC-SHA256 signature and a five-minute timestamp window.
- Uses Workers AI to classify the report when the AI binding is available.
- Does not store reports.
- Does not write code, create commits, merge pull requests, or deploy production.

## Absolute database boundary

This Worker has no D1, R2, KV, Durable Object, or production API service binding.
Never add database bindings, database credentials, SQL endpoints, or data access.
It must never modify database schemas, records, indexes, or triggers.

## Cloudflare setup

In this Worker directory:

```sh
npx wrangler secret put EVOLUTION_INGEST_SECRET
npx wrangler deploy
```

The secret must be a long random value shared only with the server-side `echo-api`
Worker. Do not place it in browser JavaScript, GitHub source, logs, or chat messages.

## Connect from echo-api

Add these server-side settings to the `echo-api` Worker:

- Variable `EVOLUTION_REPORT_URL`: the deployed Evolution Worker URL ending in `/report`.
- Secret `EVOLUTION_INGEST_SECRET`: exactly the same random value configured in the Evolution Worker.

Use the companion example `integration/echo-api-reporter.js` as a server-side helper.
Call it only from server-side error handling. Never call this endpoint directly from
the browser and never forward raw request bodies, chat text, stack traces, cookies,
authorization headers, session IDs, recovery codes, image bytes, or attachments.

The sender signs the exact JSON bytes with HMAC-SHA256 over:
`<unix_timestamp>.<raw_json_body>`.
The receiver rejects signatures outside a five-minute clock window. The endpoint is
diagnostic-only and read-only; replay within that short window cannot trigger a mutation.

## Tests

```sh
npm install
npm run check
npm test
```

## Future self-repair phase

Source-code repair must be a separate, later phase:
1. Read-only diagnosis and explicit file/line evidence.
2. Proposed patch on `echo-evolution` only.
3. Automated tests and security checks.
4. Pull request for human review.
5. No merge or production deployment without explicit human approval.

No automated step may change the production database.
