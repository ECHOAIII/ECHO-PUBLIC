# ECHO Cloud — Free-only operating policy

Status: mandatory design constraint.

## Allowed baseline

The first deployment target is Cloudflare's Free developer platform only. As of the documentation checked on 2026-12-29:

- Workers Free: 100,000 requests per account per UTC day across Worker scripts, 10 ms CPU per invocation, and 128 MB memory.
- Workers AI: 10,000 Neurons per day on the Free plan. Requests beyond the free allowance fail on Workers Free. On Workers Paid, usage above the included allowance is billable.
- Static Pages assets are free; Pages Functions consume Workers request allowance.

Official references:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers-ai/platform/pricing/
- https://developers.cloudflare.com/pages/platform/limits/
- https://developers.cloudflare.com/pages/functions/pricing/

These quotas can change. Re-check provider documentation before deployment or changing runtime policy.

## Hard prohibitions

1. No Workers Paid upgrade.
2. No paid GPU host, paid model API, prepaid credits, or paid add-on.
3. No billing method setup or change.
4. No automatic provider fallback that can incur charges.
5. No paid resource creation by CI/CD.
6. No inference endpoint is enabled until the account plan is confirmed Free and a quota guard is independently verified.

## Fail-closed behavior

When a free quota is exhausted, ECHO should return a clear temporary-capacity response. It must not retry through another paid provider, queue an unbounded backlog, or silently change plans.

The current control-plane foundation reports inference as disabled. It does not claim to meter the account's actual daily Workers AI usage. A future quota guard must use an authoritative usage source or a conservative hard cap and be tested against concurrent requests before inference is enabled.

## Reality check

Free Workers are suitable for a small stateless gateway and lightweight coordination, within limits. They are not a permanent GPU machine. A fully self-hosted speech model with always-on GPU compute cannot be promised at zero cost without a donated/free compute allocation that actually supports the workload.
