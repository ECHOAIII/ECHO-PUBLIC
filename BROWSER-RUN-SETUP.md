# ECHO Browser Run setup

Date: 2026-12-29

ECHO can optionally use Cloudflare Browser Run as a rendered-page fallback when ordinary HTTP extraction cannot read enough relevant pages. This is intended for JavaScript-heavy public pages. It does not bypass authentication, CAPTCHAs, Turnstile, paywalls, or a site's access controls.

## Required Worker secrets

Configure these as Worker secrets/variables in the Cloudflare dashboard:

- CLOUDFLARE_ACCOUNT_ID: the Cloudflare account ID that owns the Browser Run API.
- BROWSER_RUN_API_TOKEN: a scoped API token with the Browser Run - Edit permission.

Never place the API token in index.html, GitHub source, public variables, or client-side requests.

## Behavior

1. ECHO performs its existing parallel search-engine query and ordinary public-page fetches.
2. If fewer than two relevant pages were readable and both Browser Run credentials exist, ECHO starts one bounded crawl from the highest-ranked remaining candidate.
3. The crawl is limited to four pages at depth one, uses rendered Markdown, and is restricted to the starting site and its subdomains.
4. The request declares crawlPurposes: ["search", "ai-input"] and contentUse: "reference". Cloudflare Browser Run applies robots.txt and Content Signals.
5. ECHO polls briefly during the chat request. If the job is still running, the ordinary search result is returned; the pending job is not falsely represented as a completed page.
6. Only completed, successful records with readable text and a relevant match are included as page evidence.

## Costs and limitations

- Browser Run is optional. Without both settings, ECHO continues using ordinary HTTP extraction and search-result snippets.
- Rendered crawls use Browser Run browser resources and may incur account usage charges. Check current Cloudflare Browser Run pricing and account limits before enabling it.
- A crawl that is still running after the short request window is not automatically resumed by this integration.
- The crawler respects robots.txt and Content Signals. It does not evade bot protections or login requirements.
- This integration is a bounded fallback, not unrestricted browsing or a guarantee that every site can be read.

## Verification

Run node scripts/test-browser-run.mjs and the complete dashboard Worker CI workflow. Then inspect /health; browserRun.configured should be true only when both settings are present.

No database migration is required. No production data is modified. No deployment is performed by this repository change.
