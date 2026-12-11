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

**Important:** The updated Worker deployment and remote D1 database
migration are pending separate authorization. The existing Worker URL
does not confirm that the updated application is deployed.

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

The migration has not yet been applied to the remote D1 database.

## Email Notifications

Email notifications are not configured.

The database uses `notification_status` with a default value of
`not_configured`.

The application must not promise that administrators will receive
submission emails. Email integration can be considered separately if a
suitable sending domain and verified destination become available.

## Scope and Limitations

This version covers profile submissions and storage only.

It does not currently implement:

-   User accounts or authentication.
-   Administrator or member roles.
-   Approval or rejection workflows.
-   Email notifications.
-   Automated applicant follow-up.

The API does not store IP addresses.

## Deployment and Verification Status

The initial Cloudflare Worker deployment was successful, and its
existing public URL has been confirmed to load.

The updated application package still requires:

1.  Final read-only package verification.
2.  Separate authorization to apply the remote D1 migration.
3.  Separate authorization to deploy the updated Worker.
4.  Live testing of form submission and database storage.

No claim is made that these pending steps have been completed.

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

Do not commit these values, put them in the HTML, or send them through GitHub. The login route requires the exact configured dashboard Origin. CORS is an additional browser boundary, not a replacement for password/session authentication. The in-memory login-failure throttle is best-effort and is not a distributed rate limiter.

The dashboard keeps its session token in page memory only. It does not save the Administrator password, token, or returned submissions in localStorage. Signing out, closing the page, or reloading ends the browser session.

No database migration is required for these read-only routes. Deployment, live configuration, and end-to-end verification remain separate authorization steps.
