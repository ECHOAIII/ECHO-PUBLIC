# ECHO private file storage — Backblaze B2

## Current implementation scope

This change adds a private B2 S3-compatible storage helper and authenticated Worker routes:
- `POST /files/upload-url`: creates a pending metadata row and returns a short-lived presigned PUT URL.
- `POST /files/complete`: verifies the uploaded object with a signed HEAD request, then marks metadata ready.
- `GET /files/download?id=<file_id>`: returns a short-lived presigned GET URL only to the owning authenticated visitor.
- `POST /files/delete`: deletes only the caller's own object and marks its metadata deleted.

The browser uploads bytes directly to B2; file bytes do not pass through the Worker. Presigned URLs expire after 10 minutes for upload and 5 minutes for download. This initial phase supports a single PUT per file. The Worker validates the declared size (maximum 100 MiB) and checks the actual stored size before marking a file ready; a size mismatch triggers a best-effort object delete. A presigned PUT URL itself is a bearer capability, so do not distribute or log it. Resumable/multipart uploads and frontend picker integration are a separate phase and are not claimed to be implemented here.

## Required Worker secrets

- `B2_KEY_ID`
- `B2_APPLICATION_KEY`
- `B2_BUCKET_NAME`

Plain-text vars (or the code defaults):
- `B2_ENDPOINT=https://s3.us-east-005.backblazeb2.com`
- `B2_REGION=us-east-005`

Never commit B2 credentials to GitHub or expose them to the browser.

## Database migration

Apply `migrations/002_b2_file_objects.sql` to the primary D1 database and each of the nine shard databases. It is additive and only creates `file_objects` and its indexes. From the repository root, use `powershell -ExecutionPolicy Bypass -File .\\scripts\\apply-b2-migration.ps1`; the script lists all ten targets and requires typing `APPLY` before changing anything. Existing account, memory, conversation, and message tables are untouched.

## Backblaze B2 CORS

Configure the private bucket's CORS rules to allow the ECHO site origin `https://echoaiii.github.io` and local development origins only when needed. Allow methods `PUT, HEAD, GET`; allow request header `Content-Type`; expose `ETag` and `Content-Length`. Do not make the bucket public.

## Important limitations

- A presigned URL is a bearer capability: anyone possessing it can perform its one permitted operation until it expires. Do not log or persist returned URLs. The presigned PUT is not a substitute for a full resumable-upload quota system; add multipart limits and stale-pending cleanup before broad public rollout.
- The application checks ownership before issuing download/delete URLs. Keep all metadata access scoped by both `file_id` and authenticated `visitor_id`.
- The bucket is configured to keep all versions. A B2 delete request can hide the current file version while older versions remain retained; permanent version purging needs a separate, carefully reviewed retention workflow.
- This phase is not unlimited in practical terms. B2 account quotas, pricing, request limits, object size rules, and Cloudflare limits still apply.
- Do not deploy until migration and B2 CORS are configured and the route tests pass.
