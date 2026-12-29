# ECHO Cloud Platform — Foundation

This directory starts the independently deployable ECHO Cloud control-plane foundation.

## What exists in this first slice

- A stateless Cloudflare Worker control plane.
- Health and platform-manifest endpoints.
- Explicit free-only policy metadata.
- Strict origin allowlisting and security headers.
- Contract tests using Node's built-in test runner.
- No database bindings, queues, object-storage bindings, GPU host, secrets, paid provider, or production route.

## Endpoints

- `GET /health` — control-plane process health only.
- `GET /v1/platform/status` — honest deployment and inference status.
- `GET /v1/platform/manifest` — service inventory and implementation stages.

This service does **not** proxy chat, execute model inference, read or write user data, or replace the existing ECHO Worker. Inference is deliberately disabled until a free-tier-safe quota guard and provider integration are separately reviewed and tested.

## Local tests

Requires Node.js 20 or newer.

```powershell
cd cloud-platform
npm test
```

## Optional manual deployment (not performed)

Only after reviewing the account's Cloudflare plan and confirming it is the Free plan:

```powershell
cd cloud-platform
npx wrangler deploy
```

No deployment is triggered by this repository workflow. The Worker uses the default `workers.dev` hostname and has no production custom route.

## Zero-invoice policy

The project policy is fail-closed:

- Never select a paid plan or paid add-on.
- Never configure a card, prepaid credit, or paid inference provider as part of this project.
- Do not enable inference until the account plan and quota behavior are confirmed.
- Treat quota exhaustion as service unavailability; never silently upgrade or fall back to a billable provider.
- Static Pages hosting and Free Worker usage are subject to provider limits and terms. Free quotas are not an unlimited compute guarantee.

The control plane cannot inspect Cloudflare account billing state from inside a Worker. Account-level plan verification remains a manual prerequisite before deployment.
