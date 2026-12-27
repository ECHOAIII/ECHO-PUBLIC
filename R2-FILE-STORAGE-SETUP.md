# ECHO R2 file storage foundation

This change is an additive foundation only. It does not deploy the Worker and does not change account, profile, session, memory, conversation, message, or existing file-document data.

## 1. Create the R2 bucket

In Cloudflare Dashboard:
1. Open **R2 Object Storage**.
2. Create a bucket named `echo-user-files` (or choose another globally unique bucket name).
3. Keep the bucket private. Do not enable public access.
4. Open **Workers & Pages → echo-api → Settings → Bindings**.
5. Add an **R2 bucket** binding:
   - Variable name: `FILES_BUCKET`
   - Bucket: `echo-user-files`
6. Save the binding for the Production environment. Add it to Preview only if Preview is used.

The code must check `env.FILES_BUCKET` and return a clear 503 when the binding is absent. It must never fall back to public URLs.

## 2. D1 schema migration

Apply `migrations/001_file_upload_sessions.sql` to the primary database `echo-public-memory` and each of the nine account shard databases. The migration uses only `CREATE TABLE/INDEX IF NOT EXISTS` and does not modify existing tables.

Do not apply this migration to a database until its identity is confirmed in the Cloudflare dashboard. After applying, verify both new tables and indexes in `sqlite_schema` in every database.

## 3. Upload design

- Browser-to-Worker transfer uses bounded chunks; do not send a whole large file as JSON/base64.
- Worker streams each chunk into a private R2 multipart upload.
- D1 stores ownership, conversation association, object key, upload state, and part ETags only.
- Every operation must authenticate the ECHO session and verify `visitor_id` ownership.
- Object keys must be server-generated and must not contain user-supplied paths.
- Enforce part-number, declared-size, MIME, filename, expiry, and per-account quota checks.
- Finalize only after all expected parts are present and verified.
- Abort expired/incomplete multipart uploads and delete only objects owned by the authenticated visitor.
- Never return an R2 public URL or expose bucket credentials.

## 4. Important limits

This removes ECHO's small fixed per-file text limit from the storage path; it does not make storage literally unlimited. R2, Workers request/runtime limits, D1 limits, account quotas, file format parsers, and processing time still apply. Use multipart uploads and background/queue processing for large documents. The chat endpoint should receive document IDs and retrieved text chunks, not entire source files.

## 5. Deployment state

This foundation is not production-ready by itself. The R2 bucket/binding must be created first, the migration must be applied to all ten D1 databases, and the Worker routes plus browser uploader must be implemented and tested before deploying. GitHub Pages publishing alone does not deploy the Worker.
