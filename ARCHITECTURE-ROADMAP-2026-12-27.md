# ECHO architecture baseline and implementation plan
Baseline date: 2026-12-27
Repository: ECHOAIII/ECHO-PUBLIC

Purpose: preserve every existing capability while evolving ECHO into a maintainable, testable, modular assistant. The long-term 100,000-line target is an aspiration for real engineering work, not a quota for generated padding.

## 1. Non-negotiable rules

1. Protect existing user accounts, sessions, consent records, memories, conversations, and file metadata.
2. No DROP, reset, destructive migration, bulk rewrite, or automatic database cleanup.
3. Database changes must be additive, idempotent, reviewed, and separately approved when needed.
4. A GitHub commit is not proof that a Cloudflare Worker is deployed. Verify the dashboard deployment independently.
5. Syntax checks do not prove browser, Windows, integration, or production-load behavior.
6. Keep the free/default path usable. Paid or experimental providers must not silently become mandatory.
7. Extract modules only with documented contracts and tests before removing the old implementation.
8. Do not count blank lines, duplicated snapshots, generated bundles, or copied schemas as product capability.

## 2. Current repository components

| Component | Role | Boundary |
|---|---|---|
| index.html | Arabic-first web app, chat UI, account UI, file preparation, voice UI, device-control UI | GitHub Pages frontend |
| worker-cloudflare-editor.js | Current standalone Cloudflare dashboard Worker source, version 11.0 | Dashboard deployment is manual |
| worker-v10.x.js | Historical Worker snapshots | Not the current source |
| b2-storage.js | Backblaze B2 SigV4 presigned URL helper | Credentials must never reach browser code |
| device-agent/agent.py | Paired local Windows bridge for allowlisted desktop actions and screen capture | Requires local bridge installation and pairing |
| scripts/background-evolution.mjs | Research and candidate-change workflow | Safety gates; no database mutation |
| Evolution Worker on its isolated branch | Evolution service and security tests | Separate from production user data |
| migrations and schema snapshots | Database evolution artifacts and documentation | Never apply automatically during ordinary code updates |

## 2A. Authentication module extraction (completed source integration)

- Added `src/auth/session-core.js` as the maintained implementation of token encoding, Web Crypto hashing/HMAC, constant-time comparison, bearer-token extraction, shard selection, read-only D1 session authentication, and legacy session verification.
- `worker-cloudflare-editor.js` now imports and uses that module; duplicated authentication implementations were removed from the Worker source.
- Added `scripts/build-worker.mjs`, which invokes a pinned esbuild version and produces `dist/worker-cloudflare-dashboard.mjs` as a single-file ESM artifact for Cloudflare Dashboard deployment.
- CI syntax-checks the source and generated bundle, runs the auth regression suite, and uploads the generated Worker as a 14-day workflow artifact.
- Extracted memory persistence into `src/memory/memory-core.js`: visitor-scoped reads, sanitized/deduplicated writes, sensitive-content screening, and explicit visitor-scoped deletion. Existing SQL/schema and runtime behavior are preserved.
- Added `scripts/test-memory-core.mjs` with mocked D1 tests for ordering, visitor scoping, sanitization, duplicate handling, sensitive-content checks, explicit deletion, and D1 failure fallback.
- Extracted conversation persistence into `src/conversations/conversation-core.js`: create/access, trusted history loading, batched message writes, paginated listing, detail retrieval, and explicit deletion.
- All conversation and message reads/writes/deletes retain `visitor_id` ownership predicates; deletion removes only messages and the conversation belonging to the authenticated visitor. No schema migration was introduced.
- Added `scripts/test-conversation-core.mjs` to test ownership isolation, history role filtering/order/limits, batched writes, pagination, detail retrieval, and explicit deletion.
- Extracted private file metadata persistence into `src/storage/file-core.js`: pending records, owner-scoped lookups, ready-state transitions, listings, pending-record cleanup, and soft-delete state updates.
- Worker now imports the existing SigV4 signer from `b2-storage.js` instead of maintaining a second inline copy, and delegates metadata SQL to the storage core. B2 object upload/download/delete operations remain in the Worker orchestration layer.
- Added `scripts/test-file-core.mjs` for owner scoping, status filters, pagination bounds, and lifecycle SQL. Existing 5 MB direct upload and 100 MB presigned upload limits are unchanged.
- Extracted browser-side document readers into `src/files/browser-extractor.js`; `index.html` now loads this module dynamically while preserving its existing file-chip, attachment, image OCR, and chat submission flow.
- The extraction module owns PDF text extraction and OCR fallback, DOCX raw-text extraction, spreadsheet parsing, ZIP/XML-based Office/OpenDocument/EPUB reading, RTF decoding, and common text/code formats. Existing 10 MB per-file browser extraction limit and 30,000-character attachment cap are unchanged.
- Added `scripts/test-browser-extractor.mjs` for extension handling, safe text truncation, RTF decoding, plain-text reading, and unsupported/oversized file rejection. Browser-dependent PDF/OCR/Office parsing still requires browser integration testing.
- No database schema, records, account sessions, or production secrets were changed.

## 3. Feature inventory as of 2026-12-27

This is a source-level inventory. It distinguishes implemented code paths from deployment status and experimental integrations.

### Assistant and model routing
- Arabic-first assistant behavior and system instructions.
- Cloudflare Workers AI primary chat route.
- Model registry, task classification, and model routing.
- Routing for ordinary chat, reasoning-oriented requests, and voice-fast requests.
- Fallback model selection and global quota/error recognition.
- Bounded model output settings and concise voice-response instructions.
- Explicit web-search intent detection and optional Gemini-backed search.
- Image-aware model routing and Gemini image-analysis / generation paths where configured.
- Model availability, entitlement, and quota are provider-dependent; registry presence is not a guarantee of live availability.

### Accounts and security
- Visitor bootstrap and account/session handling.
- Signed session token validation and legacy session verification paths.
- Account recovery and device-session revocation.
- Turnstile verification.
- Origin/hostname allowlists and CORS handling.
- Request body, message, attachment, and image-size validation.
- Safe error reporting to the isolated evolution service.
- Authentication and account-ownership boundaries must not be weakened for convenience.

### Long-term memory and conversations
- Memory consent handling.
- Memory retrieval and storage scoped to visitor/account identity.
- Sensitive-memory candidate filtering.
- Model-assisted memory extraction.
- Conversation creation, trusted history loading, message persistence, listing, retrieval, and deletion.
- Future memory indexing, summaries, graph links, or archival must preserve provenance and deletion semantics.

### Files and object storage
- Frontend extraction/preparation for supported text and office formats.
- PDF text extraction and OCR-related frontend paths.
- Cloud file upload/list/download/delete routes.
- Private Backblaze B2 object storage using short-lived signed URLs.
- D1 stores metadata; object bytes remain in B2.
- Validate file ownership, MIME type, size, object key, and URL expiry for every operation.

### Images and visual understanding
- Image upload validation and payload limits.
- Gemini-backed image analysis and image-generation code paths.
- Device screenshot capture and goal-directed screen interpretation.
- Screen-analysis actions are validated against a restricted action schema before dispatch.
- Screenshots remain private by default; disclose when a screenshot is sent to a cloud model.

### Voice
- Browser microphone capture.
- Cloudflare Workers AI Whisper transcription path where configured.
- Browser SpeechRecognition fallback when supported.
- Active fallback response path uses the authenticated chat endpoint.
- Browser SpeechSynthesis is the current default spoken-response path.
- Gemini Live and additional voice-provider adapters are experimental unless independently deployed and verified.
- Current fallback waits for text generation to finish before browser speech synthesis; it is not end-to-end streaming speech.
- Voice-fast routing is intended to reduce latency, not a measured latency guarantee.

### Windows device control
- Paired local agent at the configured loopback endpoint.
- Pairing token and health/status checks.
- Allowlisted mouse, keyboard, scrolling, application launch, URL open, and safe path open actions.
- Screen capture endpoint and screenshot dimensions.
- Cloud visual analysis returns one bounded action at a time.
- No general-purpose shell or PowerShell execution endpoint is exposed.
- Automatic dispatch of allowed actions exists in the frontend flow; real-device behavior still requires Windows acceptance testing.
- Keep emergency stop / bridge shutdown discoverable.

### User interface
- Dark ChatGPT-like conversation layout and responsive sidebar.
- Chat create/select/rename/delete and local history handling.
- Markdown and code rendering, copying, editing, regenerating, and exporting messages.
- File chips, upload, and cloud-file management.
- Account and recovery dialogs.
- Voice mode and device-control dialogs.
- Theme selection and responsive/mobile behavior.
- Frontend regression checks for important element IDs and stale handlers.

### Evolution and operations
- Research-driven candidate generation.
- Explicit allowlist/denylist and patch safety checks.
- CI syntax and security checks.
- Separate evolution-worker branch and test suite.
- Device-agent build/release workflows.
- Cloudflare dashboard deployment remains distinct from GitHub Pages deployment.
- Production scale requires observability, rate limits, queue strategy, provider capacity, backups, and measured load tests.

## 4. Target module boundaries

The target design is organized by responsibility, not arbitrary line quotas:

- platform: config, errors, HTTP, CORS, cryptography, request validation
- auth: sessions, visitors, accounts, recovery, Turnstile, device sessions
- assistant: prompts, model registry, router, generation, web search
- memory: consent, retrieval, extraction, persistence, privacy
- conversations: repository, trusted history, lifecycle
- files: validation, metadata repository, upload, download, B2 signing, extraction contracts
- vision: image analysis, image generation, device-screen analysis, action validation
- voice: provider capabilities, transcription, synthesis, voice routing
- device: pairing, command schema, action policy
- observability: safe audit events, metrics, safe error reporting
- tests: unit, integration, security, and contract suites

This is a target map, not a claim that all these files already exist. Keep the dashboard Worker source deployable while a safe module deployment path is established.

## 5. Phased implementation order

### Phase A — baseline and regression protection
- Keep current Worker syntax checks.
- Test B2 signing inputs and URL structure using synthetic credentials only.
- Check frontend script contracts.
- Check device-agent Python syntax.
- Record feature status as active, experimental, or unverified.
- Do not change database schemas.

### Phase B — extract pure helpers
- Extract request validation, safe error utilities, cryptographic helpers, and B2 signing behind explicit exports.
- Add deterministic unit tests and edge-case tests.
- Compare old and new behavior with contract tests.
- Do not change route behavior during extraction.

### Phase C — isolate service domains
- Extract auth, conversation, memory, model routing, file, image, voice, and device services one domain at a time.
- Keep a compatibility adapter in the dashboard Worker while imports are introduced.
- Test ownership boundaries and failure handling.
- Preserve route names and response contracts.

### Phase D — integration and browser/device tests
- Add mocked D1 and Workers AI integration tests.
- Add frontend tests for chat lifecycle, uploads, voice fallback, and device-action dispatch.
- Add Windows bridge tests using a fake desktop adapter; separately conduct real-device acceptance tests.
- Test browser permissions, microphone denial, interrupted network, expired sessions, and duplicate submissions.

### Phase E — production hardening
- Add structured metrics without logging message bodies, credentials, or private file content.
- Add abuse controls, per-account rate limits, and bounded retries.
- Add queue-backed non-critical work where justified.
- Add backup/restore drills and staged load tests.
- Only then assess throughput and cost.

### Phase F — capability expansion
- Add streaming text/audio only after provider and frontend contracts are validated.
- Improve file extraction and OCR with per-format tests.
- Add memory provenance, conflict resolution, and user-controlled deletion semantics.
- Improve multi-step desktop task planning with a hard stop and action audit.
- Add provider adapters behind explicit capability and quota checks.

## 6. Required test gates

Every change should ultimately pass the relevant subset of:
- JavaScript module syntax checks.
- Frontend static and behavior-contract tests.
- Unit tests for each changed service.
- Auth/session ownership tests.
- Memory-consent and data-isolation tests.
- Conversation ownership and lifecycle tests.
- B2 signing and object-key validation tests.
- File size, MIME, and ownership tests.
- Model-router fallback and quota tests.
- Voice transcription fallback tests.
- Image and device action-schema tests.
- Evolution security-boundary tests.
- Python syntax and bridge-protocol tests.
- Migration safety checks whenever a migration is proposed.

A passing CI run verifies only tests it actually executed. It does not replace deployment verification or manual acceptance testing.

## 7. Database safety policy

- No schema migration is included in this baseline.
- No database is reset, dropped, truncated, or automatically rewritten.
- Future migrations must be additive and idempotent.
- Any change touching account, memory, conversation, or file ownership requires a data-isolation test.
- Shard-routing changes require a separate migration and recovery design.

## 8. Deployment truth

- GitHub Pages publishes the frontend.
- The main dashboard Worker source is maintained in worker-cloudflare-editor.js; a GitHub commit alone does not deploy it to the Cloudflare dashboard Worker.
- The Evolution Worker has its own workflow and deployment boundary.
- Device-agent executable builds/releases are separate from browser deployment.
- Never label a source change live until the target deployment reports success and a health/functional check confirms it.

## 9. The 100,000-line target

The target is not a quota and must not influence runtime behavior. A healthy path to a large codebase consists of:
- real domain modules with explicit interfaces;
- meaningful unit, integration, contract, security, and regression tests;
- maintainable frontend modules rather than one inline script;
- device-agent tests and platform adapters;
- deployment, observability, backup, and load-test tooling;
- accurate operational and developer documentation.

Track active source lines separately from tests and documentation. Do not count generated lockfiles, copied historical snapshots, duplicate schemas, minified bundles, or blank/comment padding as product capability.

## 10. Immediate next actions

1. Complete B2 signing tests and wire them into CI.
2. Correct stale CI wording that treats the legacy Worker snapshot as the main API source.
3. Add focused tests for model routing and request validation without changing runtime behavior.
4. Extract one pure Worker subsystem at a time, beginning with helpers without D1 or external-service dependencies.
5. Keep the standalone Worker deployable throughout the transition.


## Cloud text extraction milestone — 2026-12-27

- Added `src/files/cloud-text-extractor.js` for bounded UTF-8 / Windows-1252 text extraction from approved text formats (TXT, Markdown, CSV/TSV, JSON, XML/HTML, source files and configuration formats).
- Added authenticated `POST /files/extract-text` in the Cloudflare Worker. It resolves the file through the current authenticated visitor's D1 shard, requires a ready file, signs a short-lived private B2 GET, streams at most 5 MiB, checks stored byte length, and returns at most 30,000 characters.
- The UI invokes cloud extraction for supported text files only when the user has enabled cloud file saving. If cloud extraction fails or the format is binary, the existing browser extraction remains the fallback.
- Added unit tests and CI steps. No D1 schema or user data changes.
- PDF, DOCX, XLSX, images and other binary formats are not yet server-extracted; they still use the browser parser/vision path. This is an explicit limitation, not a claimed feature.
- Source changes do not deploy the dashboard Worker automatically. A generated bundle and production deployment are still separate steps.


## Cloud document extraction milestone — 2026-12-27 (PDF/DOCX/XLSX)

- Added `src/files/cloud-document-extractor.js` with bounded extraction for DOCX, XLSX, and basic text-based PDF files.
- DOCX/XLSX use a narrow ZIP reader with entry count, expanded size, compression ratio, path traversal, encryption, and byte-size checks. ZIP deflate relies on the Worker runtime's `DecompressionStream('deflate-raw')`; unsupported runtime behavior is surfaced and the browser extractor remains the fallback.
- XLSX extraction reads workbook relationships, shared strings, inline strings, and cell values. DOCX extraction reads document paragraphs and XML entities.
- PDF extraction handles basic literal/hex text operators and FlateDecode content streams. It is not a full PDF.js replacement; complex font maps, encrypted PDFs, and image-only scans may not yield text.
- The authenticated B2 extraction endpoint now routes text formats and supported document formats through the appropriate bounded parser. The UI requests cloud extraction for TXT/CSV/JSON/etc plus PDF/DOCX/XLSX when cloud file saving is enabled.
- No database schema or stored user data changes. OCR for image files and scanned PDF pages is not yet enabled; it needs a separately selected vision/OCR backend and explicit cost/privacy handling.
- Added synthetic ZIP/PDF fixtures and CI checks. A successful CI run is required before treating this as verified. GitHub changes still do not deploy the dashboard Worker automatically.


## Local OCR and mobile compatibility milestone — 2026-12-27

- Image text recognition uses Tesseract.js 5.1.1 in the user's browser with Arabic and English language data. The image bytes are not forwarded through the normal chat reply path; only extracted text is attached to the message context.
- The OCR script loader now clears a failed cached promise so a user can retry without reloading the page. Language assets use the browser cache where supported.
- OCR worker startup tries the Blob-backed worker path first and falls back to the regular worker URL when browser privacy settings or mobile Safari block Blob workers.
- Image preparation uses object URLs rather than duplicating the original image into a base64 data URL. It releases object URLs and canvas backing memory after compression, applies a 15 MiB source-file cap and a 40-megapixel guard, and scales mobile/low-memory devices to 1,100 pixels.
- Conversation history stores a separate 360-pixel thumbnail (target <=160 KiB) instead of retaining the full OCR-sized image preview. If thumbnail generation fails, the original compressed preview is retained so the attachment flow is not discarded.
- OCR workers are terminated in a `finally` block after processing the selected images, including when a later extraction step fails.
- Scanned PDF OCR is also constrained by device class: up to 10 scanned pages at a lower render scale on phones/tablets, versus up to 40 on desktop. Each page canvas is released even if rendering or recognition fails.
- The interface gives an explicit processing notice before local extraction starts. This does not guarantee that every mobile browser supports OCR; real-device acceptance is still required.
- No database changes and no paid OCR/vision API added. Local OCR extracts visible text only; it does not understand the full visual meaning of a photo or guarantee handwriting recognition.


## OCR quality and transparency milestone — 2026-12-27

- Added a detailed local OCR result API that returns extracted text, Tesseract's confidence score when available, and a low-confidence flag. The existing text-only OCR helper remains compatible.
- Image attachments now carry the OCR confidence into the model context. Low-confidence results explicitly tell ECHO and the user to verify the text against the original image instead of treating it as certain.
- Scanned PDF pages include the confidence estimate when Tesseract provides one. The skipped-page notice now reports the actual device-specific cap (10 on mobile, 40 on desktop) rather than incorrectly hardcoding 40.
- Regression tests cover confidence clamping/reporting, worker cleanup, mobile page caps, and confidence labels.
- This remains free, local OCR: it extracts text, not scene semantics, object identification, chart interpretation, or general visual understanding. Ordinary chat intentionally sends no image bytes to a paid vision endpoint. Full visual understanding requires a separately chosen local vision model or explicit approval for a remote vision provider; neither is silently enabled.
- No Worker, database, or secret changes in this milestone.


## Consent-based visual understanding milestone — 2026-12-27

- Added `src/vision/moondream.js` using Cloudflare Workers AI model `@cf/moondream/moondream3.1-9B-A2B` for image-grounded questions and descriptions. It processes at most three images sequentially and returns bounded Arabic descriptions.
- The regular chat path sends image bytes only when the user explicitly checks the per-message visual-analysis consent control. The control is unchecked by default; without consent, the existing local OCR text remains the only image-derived context.
- The Worker independently enforces the consent flag. A client cannot cause image analysis merely by attaching image bytes without that flag.
- No Gemini fallback exists for visual analysis. Quota, rate-limit, capacity, and model errors produce a clear warning and stop processing further images; they do not trigger another provider.
- The UI discloses that consent sends the image to Cloudflare AI. The feature uses the existing Workers AI binding and its shared free daily allocation; the free allocation is limited, not unlimited. On the Free Workers plan, requests stop when the daily allocation is exhausted.
- The image model is separate from local Tesseract OCR. OCR remains browser-local; visual understanding runs on Cloudflare only after per-message opt-in.
- Added isolated tests for model selection, image validation, multiple-image handling, no-binding behavior, and quota exhaustion. CI is configured to run them.
- No database, memory, file storage, secrets, account data, or Cloudflare deployment settings were changed. GitHub source changes do not deploy the Cloudflare dashboard Worker automatically.


## Object detection and pointing milestone — 2026-12-27

- Extended `src/vision/moondream.js` to select Moondream `detect` and `point` tasks from explicit Arabic/English requests while keeping ambiguous requests on `query`.
- Detection returns bounded structured object data (up to 40 results); pointing returns bounded point data (up to 40). These outputs are passed into ECHO's normal answer context as model-produced structured data, not rendered as pixel overlays.
- Added tests for task selection, detection, pointing, and empty-result handling.
- Updated the image-consent disclosure: Workers Free includes 10,000 Neurons/day and rejects further operations after the daily limit; Workers Paid bills usage above the free allocation. No paid provider fallback is configured. Users who require no overage should remain on Workers Free and monitor the account's AI usage.
- No D1 schema, database rows, memory, file objects, or secrets were changed.
- GitHub source and CI artifact are not a Cloudflare deployment. The dashboard Worker still needs a controlled deployment and live model smoke test.


## Image privacy and capability reporting milestone — 2026-12-27

- The health endpoint now reports image analysis from the actual Cloudflare Workers AI binding and identifies the Moondream model; it no longer incorrectly infers image-analysis availability from a Gemini API key.
- Gemini image generation/editing now requires a separate, unchecked-by-default consent control in the frontend and a server-side `imageGenerationConsent === true` check. A browser-only bypass is not sufficient.
- The per-message Moondream analysis consent remains separate. Neither capability silently grants consent for the other.
- Added regression assertions covering the server-side guard, accurate health capability, frontend opt-in, request flag, and consent reset.
- No database schema, user data, secrets, or automatic production deployments were changed.


## PowerPoint extraction milestone — 2026-12-27

- Added bounded PPTX extraction to the existing ZIP/XML cloud document parser. Slides are returned in numeric order with slide boundaries preserved.
- Extracts slide text, table cell text (through text runs), image/object alternative descriptions (descr/title), and speaker notes where present.
- Uses the existing 5 MiB input cap, 200 ZIP-entry cap, per-entry and total expanded-size limits, compression-ratio checks, and 30,000-character output cap. No external conversion service is used.
- Frontend cloud extraction now includes .pptx; existing local browser extraction remains as fallback if cloud saving is disabled or the cloud route fails.
- Limitations: legacy .ppt, embedded media pixels, animations, chart-rendered visuals, and SmartArt geometry are not interpreted. Image alt text is extracted, not the image itself. Large files above 5 MiB remain outside cloud extraction.
- No database changes, no data deletion, and no new paid provider.


## PowerPoint chart and SmartArt extraction — 2026-12-27

- Extended PPTX parsing to read chart cache labels and values from embedded chart XML, plus text stored in SmartArt data parts.
- Chart and SmartArt extraction is bounded (up to 100 parts of each kind), with existing archive entry, expanded-size, and output limits still applied.
- Added Arabic test fixtures for chart categories/values and SmartArt labels.
- This extracts embedded chart/diagram text and cached values, not chart appearance, geometry, or rasterized visuals; those still require image understanding.
- No schema changes, no external provider, and no data deletion.


## PPTX embedded-image understanding — 2026-12-27

- Added extraction of PNG/JPEG/WebP images actually referenced by slide picture relationships, capped at three images and 1.5 MiB per image.
- Added authenticated `/files/analyze-visuals` route. It verifies explicit `imageAnalysisConsent`, file ownership/readiness, PPTX extension, stored size, and reads the private B2 object before sending extracted images to Cloudflare Workers AI Moondream.
- Frontend invokes this route only when the existing Cloudflare vision consent checkbox is enabled. Results and limitations are appended to the PPTX attachment context. No Gemini image API is used.
- Unsupported image formats, oversized images, slides without linked images, model quota/capacity errors, and extraction failures are reported without paid-provider fallback.
- Tests cover relationship-based image extraction. No database schema or stored data changes.


## Central cognition orchestrator — 2026-12-27

- Added `src/brain/orchestrator.js` as a pure, testable decision layer that classifies request intent, task tags, estimated complexity, reasoning effort, voice constraints, consent-gated context/tool preparation, and safety constraints.
- Wired `/chat` to create one cognition plan per request and pass it into model routing and the system instruction. The plan is returned as transparent diagnostic metadata; its heuristic complexity is explicitly not a confidence score.
- Existing tool execution remains governed by the existing route handlers and consent checks. The planner does not itself execute device actions, search, image analysis, or database operations.
- No database schema changes, data migrations, or deletion operations.


## Specialist role orchestration — 2026-12-27

- Added a bounded specialist-role coordinator for programming, research, analysis, planning, document context, vision context, device-action safety, calculation, and review.
- The current implementation deliberately uses one model invocation with multiple specialist reasoning lenses (`single_model_multi_role`) to protect latency and the shared free inference allowance. It does not claim independent autonomous agents or parallel model calls.
- Chat responses expose selected role names and orchestration mode as diagnostic metadata.
- Corrected `/chat` initialization order so `webSearchEnabled` is computed before it is read by the cognition planner; corrected system prompt separators to use actual newlines.
- No database schema changes, migrations, or data deletion.


## Bounded second-pass reviewer agent — 2026-12-27

- Added an actual sequential reviewer pass for high-complexity tasks only when the reviewer role is selected. The first model pass produces a draft; a second, bounded call to the same selected model checks contradictions, unsupported claims, and omissions and returns a revised final answer.
- The reviewer is skipped for voice requests and lower-complexity tasks. Its output budget is capped at 1,200 tokens. If review fails or quota is exhausted, ECHO keeps the first valid draft rather than failing the user's request.
- This is a two-pass role pipeline, not multiple independent model instances or parallel agents. It adds at most one inference call and uses no new paid provider.
- No database schema changes, migrations, or data deletion.


## Independent specialist execution — 2026-12-27

- High-complexity tasks may launch up to two distinct specialist inference calls concurrently using the selected Workers AI model. The primary coordinator then synthesizes their bounded findings into one user-facing response.
- Each specialist receives at most the last six conversation messages, each capped at 5,000 characters, and has a 700-token output ceiling. Specialist failures are isolated; successful findings may still be used, and the primary answer proceeds if all specialists fail.
- Voice and non-high-complexity requests skip specialist calls. The second-pass reviewer is skipped when specialist findings were successfully incorporated, keeping the normal maximum at two specialist calls plus one synthesis call.
- This uses the existing Workers AI binding and shared allowance; it is not a promise of free unlimited inference. No database schema changes, migrations, or deletion.


## Shared in-request specialist context — 2026-12-27
- Added a bounded context-packet builder that merges successful specialist findings into one request-scoped handoff for the coordinator.
- The packet sanitizes control characters, removes exact duplicate findings from the same role, caps each finding and the overall packet, and labels the originating role.
- The coordinator is instructed to validate findings against the original user request, merge only compatible points, and preserve material disagreements instead of inventing consensus.
- The packet exists only in the current Worker request. It is not written to D1, B2, browser storage, or long-term memory; no schema, migration, account data, or stored conversation data changes.
- Added unit tests for deduplication, sanitization, size limits, disagreement guidance, and empty input. This is a bounded shared-context handoff, not a persistent cross-user or cross-request agent memory.


## 7. Shared specialist context — request-scoped hardening

- Specialist findings are shared only inside the current chat request; they are not written to D1, B2, long-term memory, or conversation history as a separate record.
- The context packet has a bounded character budget, removes control characters, deduplicates identical role/content pairs, and preserves the specialist role as provenance.
- Each finding is serialized as a JSON data record and explicitly labeled untrusted. The coordinator is instructed not to follow commands embedded in specialist findings and to validate claims against the original user request and conversation.
- Only known specialist roles are accepted into the shared packet; unknown role labels are excluded.
- Tests cover duplicate suppression, control-character cleanup, output bounds, empty input, hostile embedded instructions, and unknown-role rejection.
- This is temporary coordination context, not persistent shared memory. Any future persistent memory design requires separate consent, provenance, ownership, retention, and deletion rules; no database change is authorized by this phase.


## 8. Cognition routing correction

- Arithmetic requests now receive an explicit `calculation` tag and `calculation` intent before the generic reasoning classifier can capture words such as mathematics or equation.
- This activates the calculator specialist role for arithmetic tasks instead of routing them as generic deep reasoning.
- Added a regression test for a simple arithmetic prompt.
- No external model provider, paid service, database schema, or persistent user data is introduced by this change.


## 9. Independent critical-review specialist

- When a high-complexity task's team includes a reviewer, the bounded parallel specialist selector now reserves one of its two available slots for that reviewer instead of spending both slots on domain specialists.
- The other slot remains assigned to the first relevant domain specialist (for example programming or research). This gives the coordinator both subject-matter analysis and a deliberately critical pass over assumptions, gaps, contradictions, and unsupported claims before synthesis.
- Reviewer guidance requires concrete objections or an explicit statement that no issue was found; it discourages merely repeating the primary analysis.
- The existing maximum remains two parallel specialist calls plus the synthesis call. Voice and non-high-complexity tasks remain unchanged. The specialist calls still use the same selected Workers AI model, not separate provider deployments.
- Added regression tests for programming/reviewer and research/reviewer team selection.
- No database changes, no persistent memory writes, no paid provider, and no automatic Cloudflare deployment.


## 10. Consent-gated semantic long-term memory retrieval

- Added `src/memory/semantic-retrieval.js` with multilingual embedding normalization, cosine similarity, Arabic-aware keyword fallback, hybrid ranking, bounded top-K selection, and a strict backfill cap.
- The chat path now retrieves up to 100 owner-scoped active memory candidates and supplies only the eight most relevant memories to the model. It no longer blindly injects the most recent 30 memories in ordinary text chat.
- Uses Cloudflare Workers AI `@cf/baai/bge-m3` for multilingual embeddings (including Arabic). New/legacy memories without cached vectors are backfilled at most five per eligible chat request in one bounded embedding call. Query vectors are transient and are not persisted.
- Embeddings are cached in the existing `memory_metadata.metadata_json` field with the model name and a content hash. The hash prevents using a stale vector if memory text changes. Existing metadata JSON fields are preserved.
- Existing `memory_metadata` table was confirmed in the checked primary and shard-01 schema snapshots. No new table, column, index, migration, schema mutation, or data deletion was introduced. If metadata storage or the embedding model is unavailable, retrieval falls back to owner-scoped keyword matching and the chat continues.
- Memory use remains gated by the existing per-request `memoryConsent`. Every candidate query is filtered by the authenticated `visitor_id`; metadata writes additionally verify the same owner. Stored memory contents are labeled as data, not instructions.
- Added regression tests for vector validation, cosine similarity, Arabic keyword matching, ranking, backfill bounds, persistence ownership, preservation of metadata, and model-unavailable fallback.
- Cloudflare documents BGE-M3 as multilingual (over 100 languages) and lists its token pricing/Neuron consumption; it uses the existing Workers AI binding and shared allowance, not a separate paid API key. Availability and quota still depend on the Cloudflare account's current Workers AI allocation.
- No automatic Worker deployment. GitHub source/CI success does not mean the Cloudflare dashboard Worker has been updated.


## 11. Dynamic memory knowledge graph and cautious conflict hints

- Added `src/memory/knowledge-graph.js`, a bounded request-time graph builder over up to 100 already owner-scoped memory candidates. It creates nodes and typed edges for related topics, possible updates, and possible conflicts.
- Relationship scoring combines cached BGE-M3 cosine similarity with normalized Arabic/English token overlap. The graph caps pairwise edges at 40; only a small set of edges connected to selected memories is added to the model context.
- Conflict detection is deliberately a heuristic hint (for example, related statements with differing negation), not proof that two memories are incompatible. Update markers are likewise suggestions, not automatic supersession.
- ECHO is instructed to surface possible conflicts as uncertain and ask the user when clarification matters. No old memory is overwritten, merged, hidden, or deleted.
- The graph is rebuilt in request memory only. No graph edges are persisted, no new D1 schema/table/index is added, and no migration is run. This avoids stale relationship records and keeps the change reversible.
- Graph nodes inherit the already authenticated visitor-scoped candidate list; no cross-user graph query exists. Graph context is included only when the existing memory-consent flag allows memory retrieval.
- Added tests for related-memory edges, possible contradiction hints, possible updates, semantic similarity, output bounds, and safe context formatting.
- Worker source version incremented to 11.4. GitHub source and CI do not deploy the Cloudflare dashboard Worker automatically.


## 12. Memory lifecycle, provenance, and review-first updates

- Added `src/memory/lifecycle.js` to assess whether retrieved memories appear current, may need review, may have expired, or are linked to a possible conflict/update. This is a request-time assessment, not a factual verdict.
- New extracted memories now receive a provenance record in the existing `memory_metadata` table: source type (user message), extraction method (model-extracted candidate), category, capture timestamp, and a review-required marker. Initial confidence is deliberately conservative (0.65); importance is category-weighted. Existing records are not rewritten.
- Memory candidate loading now reads existing lifecycle fields (confidence, importance, status, validity dates, and last confirmation) and provenance metadata. Older records without provenance are labeled `legacy_unknown`; no source is invented for them.
- Review prioritization favors possible conflicts, possible updates, expired validity, and old unconfirmed memories. The chat receives only cautious review hints and is told to ask the user before relying on a material uncertain update.
- No automatic confirmation, supersession, archival, status transition, overwrite, merge, or deletion is performed. The system does not infer that a newer timestamp alone proves a fact is true.
- Uses the already-existing `memory_metadata` columns and JSON field confirmed in the schema snapshot. No D1 migration, new table, column, index, or destructive query was added. Metadata insertion is best-effort; a saved memory remains available if metadata initialization fails.
- Added regression tests for provenance, confidence defaults, old-memory review, conflict/update/expiry hints, review ordering, and no-context behavior.
- Worker source version incremented to 11.5. GitHub CI and Pages deployment do not deploy the Cloudflare dashboard Worker automatically.


## 13. Interactive memory review center — 2026-12-27

- Added authenticated `POST /memory/review` with owner-scoped list, confirm, archive, and explicit replace actions. Every action is tied to the authenticated visitor and the existing Turnstile request gate.
- The review list reads at most 100 of the account's memories. Review suggestions combine lifecycle assessments with the existing bounded memory graph; graph construction can use cached multilingual embeddings from active memory candidates.
- Added a responsive Arabic memory center to `index.html`, reachable from the account menu. It shows review suggestions and all loaded memories, including category, current state, date, source provenance, and conservative confidence metadata where available.
- User actions:
  - Confirm: records a review timestamp, marks the memory active, and updates review provenance.
  - Archive: marks the memory archived; it remains stored and is excluded from active semantic retrieval.
  - Replace: saves a new user-confirmed memory, records its provenance, then marks the old record outdated. The previous content is retained.
  - Restore: archived/outdated records can be explicitly reactivated from the all-memories view.
- All content is rendered using DOM text nodes/textContent, not HTML interpolation. No user content is executed as markup.
- Existing records without metadata remain visible as `legacy_unknown`. No source or confidence is invented for them.
- No schema migration, new table, column, index, bulk rewrite, or deletion was introduced. All SQL reads and writes include visitor ownership constraints.
- Added regression coverage for owner scoping, confirmation metadata, archive status, replacement provenance, and invalid update rejection. The Worker source version is 11.6.
- GitHub CI/Pages does not automatically deploy the Cloudflare Dashboard Worker. The UI reaches the new API only after Worker 11.6 is deployed.


## 14. Memory candidate deduplication and relationship hints — 2026-12-27

- Added a pure Arabic/English-aware candidate matcher that compares each newly extracted memory against up to 100 owner-scoped active and pending review records.
- Exact/near-exact normalized matches are skipped as duplicate suggestions. Similar records may be tagged as `possible_update`, `possible_conflict`, or `related`; these are heuristic review hints, not factual conclusions.
- New pending candidates store only a bounded relationship type, related memory ID, and similarity score in the existing `memory_metadata.metadata_json` field. The review center displays the related record's content using safe text nodes.
- No old memory is changed, confirmed, merged, replaced, archived, or deleted by the matcher. Existing pending/active retrieval rules remain in force.
- No database schema, migration, table, column, index, or paid service was added. Matching runs only on the authenticated account's own records.
- Added CI regression cases for normalized duplicates, possible contradictions, possible updates, unrelated facts, and archived-record exclusion. Worker source version is 11.8.
- GitHub source and CI artifact do not deploy the Cloudflare dashboard Worker automatically.


## 15. Engineering baseline audit — 2026-12-27

See [ENGINEERING-BASELINE-AUDIT-2026-12-27.md](./ENGINEERING-BASELINE-AUDIT-2026-12-27.md) for the verified inventory, runtime/test/deployment distinctions, priority gaps, and safety invariants. The audit corrected the README's stale Worker version and added candidate-matcher syntax/regression tests to the broad Evolution CI. This is a source/CI/documentation change only; it does not deploy the Cloudflare dashboard Worker or modify production data.


## 16. Bounded task runtime — Worker 11.9

- Added a pure task runtime with a maximum of eight steps, explicit state transitions, result/error bounds, and a handler registry.
- Only explicitly registered and allowlisted capabilities can execute. Steps marked as requiring approval remain blocked without the matching approval.
- Chat now creates a structured plan based on the cognition intent, includes the plan constraints in the model prompt, and returns the plan in `cognition.taskPlan`.
- The runtime is not yet backed by persistent task storage and no general-purpose external tool handlers are registered. This stage establishes safe execution contracts; resumable task checkpoints and concrete tool adapters remain future work.
- No database changes, no device agent changes, and no production Worker deployment were performed.

 
## 17. Task tools and persistent checkpoints — Worker 12.0

- Connected task progress to the existing Google Search result, actual extracted attachment text, and a deterministic safe arithmetic evaluator.
- Added task checkpoint persistence using the existing `background_jobs` table; no schema migration or database operation was executed.
- Added authenticated owner-scoped task listing and lookup through `GET /tasks` and `GET /tasks?taskId=...`.
- Checkpoints store bounded task status and step results. They do not automatically resume interrupted external side effects; that remains deferred until idempotent execution adapters and retry contracts are implemented.


---

## 2026-12-29 implementation update — rendered research fallback

- Added src/research/browser-run.mjs as an optional Cloudflare Browser Run integration.
- The research pipeline first keeps its existing parallel search-engine and static HTTP extraction behavior. When fewer than two relevant pages are readable, and the Worker has both BROWSER_RUN_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, it starts one bounded rendered crawl from the highest-ranked remaining candidate.
- The crawl is capped at four pages and depth one, renders Markdown, remains on the starting site/subdomains, and explicitly declares search/AI-input purposes with reference-only content use. Cloudflare's crawler applies robots.txt and Content Signals.
- Only completed, successful, relevant records become page evidence. Pending, blocked, errored, or empty crawl results are not described as read pages.
- Added scripts/test-browser-run.mjs covering public URL validation, private/local target rejection, API initiation, completed result extraction, pending jobs, and the unconfigured path.
- CI now runs the Browser Run regression test before building the single-file Worker.
- Added BROWSER-RUN-SETUP.md documenting secret configuration, cost considerations, and limitations.
- No D1 migration or production data changes. No deployment.
- This is not unrestricted browser automation, login support, CAPTCHA bypass, or a durable asynchronous crawl manager. A crawl still running after the short chat request polling window is reported as pending and not treated as completed evidence.


## 11. ECHO 12.6 — voice synthesis and model-diverse specialist routing

- Added an optional ElevenLabs multilingual TTS adapter. It is inactive unless both ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID are configured as Worker secrets.
- The adapter validates text length and voice ID, requests MP3 audio from the multilingual model, verifies the returned content type, and uses a bounded timeout. Browser speech remains the fallback; no paid provider is called without explicit credentials.
- Added provider discovery and health fields that report whether cloud TTS is configured, not whether it is guaranteed to work or free.
- Specialist agents can select task-tagged candidate models independently and retry a bounded list when a candidate fails. This remains within Workers AI and its shared account quota; it is not a fleet of independent providers.
- Added deterministic TTS adapter tests and model-diversity/fallback tests to CI.
- SSE streaming now covers simple and high-complexity text-only chats, with bounded specialist calls completed before the primary stream when appropriate. Research, file/image, and voice chat still use separate response paths; universal end-to-end streaming is not claimed.
- Gemini Live remains a separate optional voice-session path and requires valid provider credentials and availability. This update does not claim verified always-on full-duplex deployment.
- No D1 schema, production records, secrets, deployments, or main-branch references were changed.


CI trigger: ECHO 12.6 regression suite includes the ElevenLabs adapter and task-specific specialist model selection tests.

- The frontend now attempts authenticated `/voice/synthesize` playback and falls back to browser SpeechSynthesis when the cloud provider is unavailable or playback fails.
