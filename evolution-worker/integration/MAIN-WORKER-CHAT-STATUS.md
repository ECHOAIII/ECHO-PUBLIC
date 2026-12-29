# ECHO main chat repair-status integration

This is the integration contract for the main `echo-api` Worker and the ECHO web client.
It is intentionally staged on `echo-evolution`; it does not deploy or modify the production main Worker.

## 1. Add the helper import to the main Worker

The helper is in `evolution-worker/src/echo-api-repair-bridge.js`:

```js
import { fetchRepairStatusFromEvolution } from "./evolution-worker/src/echo-api-repair-bridge.js";
```

The main Worker must be deployed with this module included. Do not replace the currently deployed Worker with an older source snapshot just to add this import.

## 2. Add an authenticated read-only status route

Add `/evolution/repair-status` to both the main Worker allowlist and its GET-route allowlist. After the existing session authentication and account database selection, add:

```js
if (path === "/evolution/repair-status") {
  const commitSha = url.searchParams.get("commitSha") || "";
  const repairStatus = await fetchRepairStatusFromEvolution(env, commitSha);
  return json({
    service: "ECHO",
    version: VERSION,
    repairStatus
  }, 200, origin);
}
```

This route must remain session-authenticated. It is read-only and does not access or modify D1.

## 3. Return repair tracking metadata from the error-report helper

In `reportErrorToEchoEvolution`, after Evolution confirms `data.accepted === true`, return the validated tracking metadata:

```js
const repairTracking = data.repairTracking &&
  /^[a-f0-9]{40}$/.test(data.repairTracking.commitSha || "") &&
  /^inc_[a-f0-9]{20}$/.test(data.repairTracking.incidentKey || "")
    ? {
        commitSha: data.repairTracking.commitSha,
        incidentKey: data.repairTracking.incidentKey
      }
    : null;

return {
  accepted: true,
  httpStatus: response.status,
  nextStep: data.nextStep || "diagnosis_completed",
  repairAccepted: data.repair?.accepted === true,
  repairTracking
};
```

## 4. Include the tracking result in the original server-error response

The existing catch handler currently schedules reporting with `ctx.waitUntil`, which means the browser never receives the commit SHA. For server errors only, await the bounded report call and include its safe result:

```js
let evolutionRepair = null;
if (status >= 500) {
  evolutionRepair = await reportErrorToEchoEvolution(env, {
    status,
    route: path
  });
}

return json({
  error: error?.message || "حدث خطأ غير متوقع.",
  evolutionRepair
}, status, origin);
```

Keep this operation bounded by the existing 5-second timeout. Do not include raw report data, signatures, secrets, stack traces, session tokens, or user conversation text.

## 5. Client behavior

The ECHO web client on this branch now:
- Saves only the validated commit SHA and incident key in local storage.
- Sends the commit SHA only to the authenticated main Worker status route.
- Polls the status route with a bounded retry window.
- Shows Arabic status messages only when the state changes.
- Never says the original incident is fixed merely because CI and deployment succeeded.

## Verification semantics

- `pending`: CI/deployment is still running or not yet visible.
- `failed`: CI or deployment failed.
- `deployment_verified`: CI and deployment succeeded and the live Evolution health check is ready.
- `symptomResolution` remains `not_measured`. A successful deployment is not proof that the original incident disappeared.

## Deployment boundary

The main Worker source currently visible in the repository is not confirmed to match the deployed main Worker version 12.7. Apply these changes only after reconciling them against the current deployed source. Do not deploy or merge this integration automatically. No database schema, records, or secrets are changed by this bridge.
