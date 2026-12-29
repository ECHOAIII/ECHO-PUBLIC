export const PLATFORM_MANIFEST = Object.freeze({
  name: "ECHO Cloud",
  version: "0.1.0",
  operatingPolicy: "free-only",
  services: Object.freeze([
    { id: "control-plane", status: "implemented", scope: "health and service manifest only" },
    { id: "assistant", status: "existing-integration", scope: "existing ECHO Worker; not replaced" },
    { id: "memory", status: "existing-integration", scope: "existing consent-aware storage; untouched" },
    { id: "conversations", status: "existing-integration", scope: "existing owner-scoped persistence; untouched" },
    { id: "files", status: "existing-integration", scope: "existing file and object-storage integration; untouched" },
    { id: "voice", status: "experimental", scope: "separate engine proposal; no cloud GPU host configured" },
    { id: "model-runtime", status: "planned", scope: "provider adapters and free-quota enforcement" },
    { id: "background-jobs", status: "planned", scope: "bounded idempotent jobs; no queue binding" },
    { id: "observability", status: "partial", scope: "privacy-safe telemetry exists elsewhere; not connected here" },
    { id: "admin-control", status: "planned", scope: "no privileged control endpoint in this release" }
  ])
});
