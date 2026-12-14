# Community Directory & Marketing Services

A lightweight community directory and marketing profile submission
application using Cloudflare Workers and Cloudflare D1.

## Project Status

The application package has been uploaded to GitHub.

-   GitHub repository:
    `walkerphbp-rgb/community-directory-marketing-services`
-   Branch: `main`
-   Cloudflare Worker: `community-directory-marketing-services`
-   D1 database: `community-directory-db`

**Current live status (10 Dec 2026):** The Community Directory Worker is deployed and its public URL has been confirmed to load. The initial D1 migration `0001_create_profile_submissions.sql` was applied and post-migration verification was closed as PASS. The Phase 1 Administrator API described below is a separate branch change and is not live until separately deployed.

## Package Structure

``` text
community-directory-marketing-services/
├── public/
│   └── index.html
├── src/
│   └── index.js
├── migrations/
│   └── 0001_create_profile_submissions.sql
├── wrangler.toml
└── README.md
```

## Application Features

-   Collects company, organisation, brand and community profile
    information.
-   Supports profile details, offerings, proof highlights, audience,
    marketing channels and communication preferences.
-   Generates Markdown files locally.
-   Generates a ZIP archive locally.
-   Local Markdown and ZIP generation does not depend on a successful
    server submission.
-   Includes a consent field and honeypot field for basic form
    protection.

## Generated Markdown Files

The local export produces:

-   `INDEX.md`
-   `01_entity_profile.md`
-   `02_offerings_and_proof.md`
-   `03_marketing_and_voice.md`

## Cloudflare Architecture

The application is designed to use:

-   Cloudflare Workers for request handling.
-   Cloudflare static assets for the public HTML application.
-   Cloudflare D1 for profile submission storage.

The Worker expects these bindings:

  Binding    Purpose
  ---------- ---------------------------
  `DB`       D1 database
  `ASSETS`   Static application assets

The Wrangler configuration references the D1 database named
`community-directory-db`.

## API Routes

### Health check

`GET /api/health`

Returns the Worker health response.

### Profile submission

`POST /api/profile-submissions`

Accepts profile data as JSON and stores valid submissions in D1 when the
database migration has been applied and the updated Worker is deployed.

The request body limit is 32 KiB.

## Database

Migration file:

`migrations/0001_create_profile_submissions.sql`

The migration creates the `profile_submissions` table and its supporting
date index.

The initial migration was applied to the remote D1 database on 10 Dec 2026; post-migration verification was closed as PASS. No additional migration is introduced by the Phase 1 Administrator API.

## Email Notifications

Email notifications are not configured.

The database uses `notification_status` with a default value of
`not_configured`.

The application must not promise that administrators will receive
submission emails. Email integration can be considered separately if a
suitable sending domain and verified destination become available.

## Scope and Limitations

The existing live submission application covers profile submissions and storage. The Phase 1 branch adds a single Administrator password/session for read-only viewing only. It does not implement general user accounts or member roles.
-   Approval or rejection workflows.
-   Email notifications.
-   Automated applicant follow-up.

The API does not store IP addresses.

## Deployment and Verification Status

The initial Cloudflare Worker deployment is live and its public URL has been confirmed to load. The initial D1 migration was applied and post-migration verification was closed as PASS on 10 Dec 2026.

The Phase 1 Administrator API in this branch still requires code review, configuration of the documented Worker secrets/variable, separate authorization to deploy the Worker update, and live end-to-end testing. No claim is made that the new Administrator routes are live.

## Operational Principle

Keep the application lightweight and within the available free-tier
services. Preserve local Markdown and ZIP export functionality
independently of backend availability.


## Phase 1 Administrator API (branch: phase1/read-only-admin-api)

The Phase 1 branch adds protected, read-only routes. These routes are not active on the live Worker until a separate deployment is authorized and completed.

- `POST /api/admin/login` — validates the configured Administrator password and issues a signed 15-minute session token.
- `GET /api/admin/profile-submissions` — returns up to the latest 100 stored submissions. It has no write, approve, reject, or delete operation.

Before deploying this branch, configure these Worker settings in the Cloudflare dashboard:

- Secret `ADMIN_PASSWORD`: a unique, strong password of at least 16 characters.
- Secret `SESSION_SECRET`: a cryptographically random secret of at least 32 characters.
- Variable `DASHBOARD_ORIGIN`: the exact HTTPS origin of the published Render static site (origin only; no path or trailing slash).

Do not commit these values, put them in the HTML, or send them through GitHub. The login route requires the exact configured dashboard Origin. CORS is an additional browser boundary, not a replacement for password/session authentication. Administrator login failures are tracked by a SQLite-backed Cloudflare Durable Object. It applies a strict shared 15-minute sliding window across Cloudflare locations: at most 5 failed attempts per hashed client IP and 40 failed attempts account-wide. Raw IP addresses are not stored. Successful password checks release their reservation; failed or malformed attempts remain counted until the 15-minute window expires. If the Durable Object is unavailable, login fails closed with HTTP 503. This adds no D1 table or migration.

The dashboard keeps its session token in page memory only. It does not save the Administrator password, token, or returned submissions in localStorage. Signing out, closing the page, or reloading ends the browser session.

No D1 schema migration is required for these read-only routes. A separate Durable Object namespace migration is declared in `wrangler.toml` and provisions the login-limiter storage when the Worker is deployed. Deployment, live configuration, and end-to-end verification remain separate authorization steps.


### Administrator login protection

The Worker uses a SQLite-backed Durable Object for globally coordinated login-attempt accounting. The Durable Object is provisioned through Wrangler migration `v1`; it has separate storage for each Worker Preview and production. It does not use the production D1 database for rate-limit state.

- Maximum 5 failed or malformed login attempts per hashed client IP in any rolling 15-minute window.
- Maximum 40 failed or malformed login attempts across the Administrator endpoint in any rolling 15-minute window.
- Only a SHA-256 hash of the Cloudflare-provided client IP is stored.
- A successful password check releases its reserved attempt.
- The Worker fails closed with HTTP 503 if it cannot reserve or release an attempt.
- A 429 response includes a `Retry-After` header.

These limits are security controls, not a guarantee against all denial-of-service traffic. The account-wide threshold can temporarily block legitimate login during a coordinated attack. Preview and production Durable Object storage are isolated by Cloudflare.
