# ECHO private file storage on Workers KV

ECHO uses a private Cloudflare Workers KV namespace for newly uploaded files. This deliberately avoids R2 activation/checkout and S3 credentials.

## Free-plan boundaries

Cloudflare currently includes Workers KV in the Workers Free plan:
- 1 GB stored data per account/namespace
- 100,000 reads per day
- 1,000 writes per day
- 1,000 deletes per day
- 25 MiB maximum value size

Daily operation allowances reset at 00:00 UTC. On the Free plan, operations that exceed an allowance fail rather than being billed. See the official [KV pricing](https://developers.cloudflare.com/kv/platform/pricing/) and [KV limits](https://developers.cloudflare.com/kv/platform/limits/).

ECHO caps each uploaded file at 5 MiB. The object bytes are base64-encoded in KV, with content type and original byte length stored as metadata. The 5 MiB upload limit therefore remains below KV's 25 MiB value limit.

## Provisioning

wrangler.jsonc declares FILE_STORAGE_KV without a namespace ID. Wrangler supports automatic provisioning of KV namespaces during deployment when a binding has no ID. The namespace is created in the account used by the existing Cloudflare deployment token. No KV API key or S3 credentials are added to the repository.

If the Cloudflare token lacks permission to create Workers KV namespaces, deployment will fail with a permissions error; do not replace it with a paid plan or add a payment method. Create a namespace named for ECHO manually in the Cloudflare dashboard only if the existing token cannot provision it, then add its ID to wrangler.jsonc.

## Privacy and compatibility

- The KV namespace is private; no public bucket or public URL is configured.
- Upload, download, image analysis, document extraction, and deletion are mediated by the authenticated ECHO Worker.
- Existing Filebase (filebase/) and Backblaze B2 legacy keys remain routed through their current signed-URL helpers.
- New object keys use the kv/ prefix.
- D1 tables and migrations are unchanged.
- No R2 bucket, R2 subscription, paid fallback, or payment method is required for this design.

Workers KV is an eventually consistent key-value store, not a purpose-built large-file object store. This is a constrained zero-cost starting point, not a claim of unlimited storage or a replacement for R2 at scale.
