/**
 * Cloudflare Worker API for Community Directory & Marketing Services.
 *
 * Expected D1 binding: DB
 * Routes:
 *   GET  /api/health
 *   POST /api/profile-submissions
 *
 * This file is the Worker source only. Place it inside a folder named `src`
 * and name it `index.js` as requested.
 */

const MAX_BODY_BYTES = 32 * 1024;

const REQUIRED_TEXT_FIELDS = [
  "entity_name",
  "entity_type",
  "niche",
  "location_reach",
  "tagline",
  "story",
  "public_contact",
  "offerings",
  "usp",
  "target_audience",
  "primary_cta",
  "pain_points",
];

const ALLOWED_ENTITY_TYPES = [
  "Local Service / Trade Business",
  "Events / Hospitality / Creative",
  "Retail / Product Brand",
  "Consultant / Freelancer / Agency",
  "Hobbyist / Maker / Personal Project",
  "Community / Non-Profit / Club",
  "Other",
];

const OPTIONAL_TEXT_FIELDS = [
  "social_handles",
  "proof_highlights",
  "guardrails",
];

const ARRAY_FIELDS = ["voice", "channels"];

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function cleanText(value, maxLength = 5000) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length > maxLength) return null;
  return trimmed;
}

function validateProfile(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "Request body must be a JSON object." };
  }

  const profile = {};

  for (const field of REQUIRED_TEXT_FIELDS) {
    const value = cleanText(input[field]);
    if (!value) return { error: `Missing or invalid field: ${field}` };
    profile[field] = value;
  }

  if (!ALLOWED_ENTITY_TYPES.includes(profile.entity_type)) {
    return { error: "Invalid field: entity_type" };
  }

  for (const field of OPTIONAL_TEXT_FIELDS) {
    const value = input[field] == null ? "" : cleanText(input[field]);
    if (value === null) return { error: `Invalid field: ${field}` };
    profile[field] = value;
  }

  for (const field of ARRAY_FIELDS) {
    const value = input[field] == null ? [] : input[field];
    if (
      !Array.isArray(value) ||
      value.length > 30 ||
      !value.every((item) => typeof item === "string" && item.length <= 120)
    ) {
      return { error: `Invalid field: ${field}` };
    }
    profile[field] = value.map((item) => item.trim()).filter(Boolean);
  }

  if (
    input.consent !== true &&
    input.consent !== "on" &&
    input.consent !== "yes"
  ) {
    return { error: "Consent is required." };
  }
  profile.consent = true;

  // Honeypot is checked separately and is never stored in profile_data.
  return { profile };
}

async function handleSubmission(request, env) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return jsonResponse({ error: "Content-Type must be application/json." }, 415);
  }

  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "Request body is too large." }, 413);
  }

  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    return jsonResponse({ error: "Unable to read request body." }, 400);
  }

  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "Request body is too large." }, 413);
  }

  let input;
  try {
    input = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "Request body must contain valid JSON." }, 400);
  }

  // Quietly accept bot submissions without storing them or revealing the trap.
  if (typeof input["bot-field"] === "string" && input["bot-field"].trim()) {
    return jsonResponse({ ok: true, accepted: true }, 202);
  }

  const validation = validateProfile(input);
  if (validation.error) {
    return jsonResponse({ error: validation.error }, 400);
  }

  if (!env.DB) {
    return jsonResponse({ error: "Database is not configured." }, 503);
  }

  const id = crypto.randomUUID();
  const entityName = validation.profile.entity_name;

  try {
    await env.DB.prepare(
      `INSERT INTO profile_submissions
        (id, entity_name, profile_data, notification_status)
       VALUES (?, ?, ?, 'not_configured')`
    )
      .bind(id, entityName, JSON.stringify(validation.profile))
      .run();
  } catch {
    return jsonResponse({ error: "Submission could not be saved." }, 500);
  }

  return jsonResponse(
    {
      ok: true,
      submission_id: id,
      notification_status: "not_configured",
    },
    201
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/api/health") {
      return jsonResponse({
        ok: true,
        service: "community-directory-marketing-services",
        database_configured: Boolean(env.DB),
      });
    }

    if (request.method === "POST" && url.pathname === "/api/profile-submissions") {
      return handleSubmission(request, env);
    }

    // Serve the site when a static-assets binding is configured.
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return jsonResponse({ error: "Not found." }, 404);
  },
};
