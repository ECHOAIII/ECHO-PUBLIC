# ECHO 12.7 — Remaining Services Activation

## What changed

- Worker health checks inspect the file_objects table in the primary D1 database and all nine shards. B2 storage is reported ready only when all ten metadata tables exist and the three B2 credentials are present.
- Health checks probe the deployed isolated Evolution Worker at its read-only /ping endpoint. Report and dependency URLs are configured in wrangler.jsonc; the HMAC ingestion secret remains a Cloudflare secret.
- CLOUDFLARE_ACCOUNT_ID is supplied as a Worker variable for Browser Run.
- Audio storage is not claimed as enabled. Image/file storage is reported ready only after B2 metadata prerequisites are met.

## Activate remaining services

From the repository root, run:

    powershell -ExecutionPolicy Bypass -File .\scripts\activate-remaining-services.ps1

The script exports all ten remote D1 databases to a timestamped folder under your home directory before changing schema. It offers the additive 002_b2_file_objects.sql migration, which creates only file_objects and its indexes. It optionally prompts for ElevenLabs and Browser Run secrets using hidden input. It requires a separate DEPLOY confirmation before deploying the Worker.

If any backup fails, the script stops before migration. The migration runs only if you type APPLY. The Worker deploys only if you type DEPLOY.

## Required B2 bucket CORS

In the Backblaze B2 private bucket settings, configure browser CORS:
- Allowed origin: https://echoaiii.github.io
- Operations: s3_put, s3_head, s3_get
- Allowed request header: Content-Type
- Exposed response headers: ETag, Content-Length

Keep the bucket private. The application uses short-lived signed URLs and owner-scoped metadata. Do not paste B2 keys into GitHub or browser code.

## Credentials still requiring an account owner

- ElevenLabs: ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID. The service may be paid or quota-limited.
- Browser Run: BROWSER_RUN_API_TOKEN with Browser Run - Edit permission.
- Evolution self-repair requires a valid GitHub token on the Evolution Worker with repository contents and pull-request permissions. The read-only liveness probe does not prove that the shared HMAC secret matches or that GitHub writes are configured. Inspect https://echo-evolution.khaled-alsawey-77.workers.dev/health after setup.

## Safety

- No database tables are dropped or rewritten by this activation.
- Backups are stored outside the repository.
- No database contents are sent to Workers AI by this script.
- It deploys the ECHO API Worker only; GitHub Pages is not deployed.
- A successful deployment and health response do not replace real upload, download, voice, or browser-crawl tests.


## Evolution credentials and HMAC connection

The activation script can optionally configure GITHUB_TOKEN and EVOLUTION_DB_ADMIN_SECRET on the isolated echo-evolution Worker. The GitHub token must be a fine-grained token scoped to this repository with contents and pull-request permissions. If the repository Actions secret ECHO_AUTOMATION_TOKEN is configured, the Evolution deployment workflow also synchronizes it to the Worker as GITHUB_TOKEN.

The script can rotate EVOLUTION_INGEST_SECRET to one newly generated random value and set the same value on both echo-evolution and echo-api. Type ROTATE only if you want to replace the current shared secret. This value is never displayed. Do not rotate it in parallel with other manual secret changes.

After deployment, inspect the main Worker health response:
- evolutionHealth.reachable: Evolution /health endpoint responds.
- evolutionHealth.ready: Evolution reports all required services and database bindings configured.
- errorReportingConfigured: both sides report the ingestion secret is configured; a real signed report is still needed to verify the key matches.
- autonomousRepairReady: Evolution reports Workers AI, ingestion secret, and GitHub write token configured.
- evolutionDatabaseAdminReady: Evolution reports its separate database-admin secret and all ten D1 bindings configured.
