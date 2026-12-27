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

## Strict database and production boundary

This Worker has only the Workers AI binding. It has no D1, R2, KV, Durable Object, queue, or `echo-api` service binding. It cannot read or write ECHO user databases, memories, conversations, files, or production API data.

The automated editor cannot modify the Worker runtime, security boundary, package manifest, workflows, deployment configuration, tests, secrets, or database files. It cannot deploy the main ECHO application. No automated process may modify database schemas or records.

The dependency proposal route may open a draft pull request for review, but does not merge it or install packages.

## Cloudflare configuration

The Worker requires:

- Workers AI binding named `AI`.
- Secret `EVOLUTION_INGEST_SECRET`: a random value of at least 32 bytes, shared only with the server-side `echo-api` Worker.
- Secret `GITHUB_TOKEN`: a fine-grained GitHub token scoped to this repository with only the contents and pull-request permissions needed by the extension editor and draft dependency proposals.

Never put either secret in browser JavaScript, GitHub source, logs, or chat messages.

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
