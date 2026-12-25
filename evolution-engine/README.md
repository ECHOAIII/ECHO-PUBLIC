# ECHO Evolution Engine

An isolated Cloudflare Worker for the first phase of ECHO self-maintenance.

## Current phase: diagnostic-only

- Accepts authenticated diagnostic reports at `POST /diagnose`.
- Uses the Workers AI binding to analyze a report.
- Returns a proposed diagnosis; it does not modify source code or deploy.
- Reads no application database and has no database binding.

## Hard safety boundary

This Worker intentionally has **no D1, R2, KV, or Durable Object bindings**. Do not add database bindings. The engine must never execute SQL or modify database schemas, records, indexes, or triggers.

## Configure

Set secrets with Wrangler; never commit them:

```sh
npx wrangler secret put EVOLUTION_SECRET
npx wrangler secret put GITHUB_TOKEN
```

The GitHub token should initially be read-only and limited to `ECHOAIII/ECHO-PUBLIC`. The next phase will add a reviewed patch workflow and automated tests. It must create changes only on `echo-evolution` and open a pull request for human review. No automatic merge or production deployment.

## Deploy

From this directory:

```sh
npx wrangler deploy
```

Do not deploy until secrets and the Cloudflare account are configured and the worker has been reviewed.
