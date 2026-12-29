export const PLATFORM_MANIFEST = Object.freeze({
  name: "ECHO Cloud",
  version: "0.2.0",
  operatingPolicy: "free-only",
  deploymentModel: "independent-control-plane",
  services: Object.freeze([
    { id: "control-plane", status: "implemented", scope: "health, status, capabilities, and service manifest" },
    { id: "assistant", status: "health-bridge-integrated", scope: "read-only health checks through a Cloudflare service binding; existing ECHO Worker remains authoritative" },
    { id: "model-router", status: "planned", scope: "task classification and provider selection; no inference calls yet" },
    { id: "quota-guard", status: "planned", scope: "shared daily quotas and concurrency-safe fail-closed enforcement" },
    { id: "memory", status: "existing-integration", scope: "existing consent-aware storage; untouched" },
    { id: "conversations", status: "existing-integration", scope: "existing owner-scoped persistence; untouched" },
    { id: "files", status: "existing-integration", scope: "existing file integration; untouched" },
    { id: "voice", status: "experimental", scope: "separate engine proposal; no free permanent GPU host configured" },
    { id: "background-jobs", status: "planned", scope: "bounded idempotent jobs with retry budgets" },
    { id: "observability", status: "partial", scope: "privacy-safe telemetry exists elsewhere; not connected here" },
    { id: "admin-control", status: "planned", scope: "future authenticated operator-only interface" }
  ]),
  invariants: Object.freeze([
    "No paid provider or automatic paid fallback",
    "No production database or secret access from this control plane",
    "No inference until free-tier quota enforcement is verified",
    "No automatic production deployment"
  ])
});
