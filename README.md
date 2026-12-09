# Community Directory & Marketing Services

Cloudflare Worker + Static Assets + D1 package for the profile submission form.

## Package contents

- `public/index.html` — profile form, local Markdown generation, and local ZIP download; submits JSON to the Worker API.
- `src/index.js` — Worker routes for health checks and profile submissions.
- `migrations/0001_create_profile_submissions.sql` — initial D1 table and index.
- `wrangler.toml` — Cloudflare deployment configuration and the existing D1 database binding.

## Current scope

This version stores profile submissions in D1. It does not implement user accounts,
roles, invitations, approval workflows, or email notifications. New rows use
`notification_status = 'not_configured'`. The API does not store IP addresses.

The form's local Markdown and ZIP generation remains available independently of
successful server submission.

## Cloudflare configuration

The repository root is the Worker project root. The static site is served from
`public/`; the Worker entry point is `src/index.js`. The D1 binding is `DB`, and
the static-assets binding is `ASSETS`.

The configured D1 database is `community-directory-db`. The database ID in
`wrangler.toml` is the ID supplied for the existing Cloudflare D1 database.
Do not replace it with a placeholder.

## Routes

- `GET /api/health` — returns Worker health and whether the D1 binding exists.
- `POST /api/profile-submissions` — validates and stores a profile submission.

The API accepts the form's required fields, the optional `social_handles`,
`proof_highlights`, and `guardrails` fields, the `voice` and `channels` arrays,
consent, and the `bot-field` honeypot. Honeypot submissions are accepted without
being stored. Request bodies are limited to 32 KiB.

## Deployment and migration are separate owner actions

This package is prepared for review and upload. It has not been uploaded or
committed to GitHub, deployed to Cloudflare, or applied to the remote D1 database.

Before enabling live submissions, the owner must separately authorize and run
the D1 migration, then separately authorize deployment. Verify the migration
and test the API before treating the live form as operational.

Email notifications are not configured. Do not advertise that administrators
will receive submission emails until a sending domain and verified destination
are configured and tested.
