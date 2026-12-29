# ECHO Cloud — Free-only operating policy

Status: mandatory project constraint.

## Rules

1. No Workers Paid upgrade.
2. No paid GPU host, paid model API, prepaid credits, or paid add-on.
3. No billing method setup or change.
4. No automatic provider fallback that can incur charges.
5. No paid resource creation by CI/CD.
6. No inference until an authoritative free-quota guard and provider integration are implemented and tested.
7. If a free quota is exhausted or cannot be verified, fail closed with temporary unavailability.

## Deployment gate

The manual deployment workflow requires:
- `ECHO_CLOUDFLARE_PLAN=FREE` repository variable, set only after checking the account's actual plan.
- Cloudflare account ID variable.
- A narrowly scoped Worker-deploy API token secret.
- An exact confirmation entered during manual workflow dispatch.

The workflow never runs on push or pull request. It does not create paid resources, configure billing, attach production routes, or bind databases.

## Free tier is finite

Free provider quotas can change and are not an unlimited compute guarantee. The control plane cannot independently verify account billing state from inside the Worker. The deployment gate therefore requires an explicit operator declaration.

A permanently available GPU service is not feasible to promise at zero cost without a real free/donated GPU allocation.
