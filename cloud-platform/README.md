# ECHO Cloud Platform

An isolated, free-only control-plane foundation for the ECHO project.

## Implemented

- Stateless Cloudflare Worker control plane.
- Read-only `/health`, `/v1/platform/status`, `/v1/platform/manifest`, `/v1/platform/capabilities`, and `/v1/platform/integrations/assistant` endpoints.
- Internal Cloudflare service binding to the existing `echo-api` Worker; the bridge calls only `GET /health` and returns a filtered health summary.
- Strict origin allowlist; wildcard and insecure non-local origins are rejected.
- Security headers, no-store responses, and GET/HEAD/OPTIONS-only contract.
- Runtime status reports unimplemented services honestly.
- Free-only policy that never enables inference merely because a plan is declared free.
- Node built-in contract tests.

## Not implemented yet

This is not a complete AI cloud and does not run inference. The assistant bridge is health-only: it does not proxy chat, read conversations or memory, access files, or invoke models. It does not yet host model routing, background jobs, voice, or GPU workloads. The existing ECHO production Worker and its databases remain authoritative and are not modified by this bridge.

## Local validation

Requires Node.js 20+.

```powershell
cd cloud-platform
npm test
node --check src/index.js
node --check src/manifest.js
node --check src/policy.js
```

## Deployment

A separate manual-only GitHub Actions workflow is provided. It requires:
- A GitHub repository variable `ECHO_CLOUDFLARE_PLAN` set to `FREE` after manually verifying the account plan.
- `CLOUDFLARE_ACCOUNT_ID` repository variable.
- `CLOUDFLARE_API_TOKEN` repository secret scoped only to deploy Workers.
- Exact manual confirmation in the workflow input.

The workflow has no push trigger. It deploys only this isolated Worker to its `workers.dev` address. It does not attach a custom domain, production route, database, AI binding, or paid product.

## Free-only policy

- Never upgrade a plan or enable paid products.
- Never configure a card, credits, paid GPU, or paid model API.
- No automatic paid fallback.
- When quota is exhausted, return temporary unavailability rather than retrying a billable provider.
- Free quotas are finite and may change. This service is intentionally stateless and read-only.

A free plan is not unlimited compute. A permanent GPU voice host cannot be promised at zero cost without an actual donated/free GPU allocation.
