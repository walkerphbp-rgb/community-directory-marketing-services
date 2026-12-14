/**
 * Cloudflare Worker API for Community Directory & Marketing Services.
 *
 * Public routes:
 *   GET  /api/health
 *   POST /api/profile-submissions
 *
 * Protected, read-only Administrator routes:
 *   POST /api/admin/login
 *   GET  /api/admin/profile-submissions
 *
 * Required Worker secrets:
 *   ADMIN_PASSWORD  - strong Administrator password (minimum 16 characters)
 *   SESSION_SECRET  - random signing secret (minimum 32 characters)
 *
 * Required Worker variable:
 *   DASHBOARD_ORIGIN - exact HTTPS origin of the deployed Render dashboard.
 *   Example: https://your-dashboard.onrender.com
 *
 * The dashboard token is short-lived and must be kept in browser memory only.
 */

const MAX_BODY_BYTES = 32 * 1024;
const SESSION_TTL_SECONDS = 15 * 60;
const MAX_ADMIN_ROWS = 100;

const REQUIRED_TEXT_FIELDS = [
  "entity_name", "entity_type", "niche", "location_reach", "tagline",
  "story", "public_contact", "offerings", "usp", "target_audience",
  "primary_cta", "pain_points",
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

const OPTIONAL_TEXT_FIELDS = ["social_handles", "proof_highlights", "guardrails"];
const ARRAY_FIELDS = ["voice", "channels"];
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });
}

function dashboardOrigin(request, env) {
  const configured = env.DASHBOARD_ORIGIN;
  const supplied = request.headers.get("Origin");
  if (!configured || !supplied || supplied !== configured) return null;
  try {
    const parsed = new URL(configured);
    if (parsed.origin !== configured) return null;
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && parsed.hostname === "localhost")) return null;
  } catch {
    return null;
  }
  return configured;
}

function corsHeaders(origin) {
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
    "access-control-max-age": "600",
    "vary": "Origin",
  };
}

function adminJson(request, env, data, status = 200, extraHeaders = {}) {
  const origin = dashboardOrigin(request, env);
  if (!origin) {
    return jsonResponse({ error: "Dashboard origin is not authorized." }, 403);
  }
  return jsonResponse(data, status, { ...corsHeaders(origin), ...extraHeaders });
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

  if (input.consent !== true && input.consent !== "on" && input.consent !== "yes") {
    return { error: "Consent is required." };
  }
  profile.consent = true;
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
  if (encoder.encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "Request body is too large." }, 413);
  }

  let input;
  try {
    input = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "Request body must contain valid JSON." }, 400);
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return jsonResponse({ error: "Request body must be a JSON object." }, 400);
  }

  if (typeof input["bot-field"] === "string" && input["bot-field"].trim()) {
    return jsonResponse({ ok: true, accepted: true }, 202);
  }

  const validation = validateProfile(input);
  if (validation.error) return jsonResponse({ error: validation.error }, 400);
  if (!env.DB) return jsonResponse({ error: "Database is not configured." }, 503);

  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO profile_submissions
        (id, entity_name, profile_data, notification_status)
       VALUES (?, ?, ?, 'not_configured')`
    ).bind(id, validation.profile.entity_name, JSON.stringify(validation.profile)).run();
  } catch {
    return jsonResponse({ error: "Submission could not be saved." }, 500);
  }

  return jsonResponse({
    ok: true,
    submission_id: id,
    notification_status: "not_configured",
  }, 201);
}

function base64UrlEncode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function constantTimeEqual(left, right) {
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) {
    difference |= (a[i % (a.length || 1)] || 0) ^ (b[i % (b.length || 1)] || 0);
  }
  return difference === 0;
}

async function signSession(payload, secret) {
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const body = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  return body + "." + base64UrlEncode(new Uint8Array(signature));
}

async function verifySession(token, secret) {
  if (typeof token !== "string" || token.length > 2048) return false;
  const parts = token.split(".");
  if (parts.length !== 2) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]
    );
    const valid = await crypto.subtle.verify(
      "HMAC", key, base64UrlDecode(parts[1]), encoder.encode(parts[0])
    );
    if (!valid) return false;
    const payload = JSON.parse(decoder.decode(base64UrlDecode(parts[0])));
    return payload.sub === "admin" &&
      Number.isInteger(payload.exp) &&
      payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function authConfigurationReady(env) {
  return typeof env.ADMIN_PASSWORD === "string" &&
    env.ADMIN_PASSWORD.length >= 16 &&
    typeof env.SESSION_SECRET === "string" &&
    env.SESSION_SECRET.length >= 32 &&
    Boolean(env.DASHBOARD_ORIGIN) &&
    env.ADMIN_LOGIN_LIMITER &&
    typeof env.ADMIN_LOGIN_LIMITER.idFromName === "function" &&
    typeof env.ADMIN_LOGIN_LIMITER.get === "function";
}

async function reserveLoginAttempt(request, env) {
  const clientIp = request.headers.get("CF-Connecting-IP") || "unknown";
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(clientIp));
  const ipHash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  const attemptId = crypto.randomUUID();
  const limiterId = env.ADMIN_LOGIN_LIMITER.idFromName("admin-login");
  const limiter = env.ADMIN_LOGIN_LIMITER.get(limiterId);
  const response = await limiter.fetch("https://admin-login-limiter/reserve", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ipHash, attemptId }),
  });
  if (!response.ok) throw new Error("Login limiter reservation failed.");
  const result = await response.json();
  if (!result || typeof result.allowed !== "boolean") {
    throw new Error("Login limiter returned an invalid reservation result.");
  }
  if (!result.allowed && (!Number.isFinite(result.retryAfter) || result.retryAfter < 1)) {
    throw new Error("Login limiter returned an invalid retry interval.");
  }
  return { ...result, attemptId, limiter };
}

async function releaseLoginAttempt(limiter, attemptId) {
  const response = await limiter.fetch("https://admin-login-limiter/release", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ attemptId }),
  });
  if (!response.ok) throw new Error("Login limiter release failed.");
  const result = await response.json();
  if (result.released !== true) throw new Error("Login limiter release was not confirmed.");
}

async function handleAdminLogin(request, env) {
  if (!authConfigurationReady(env)) {
    return adminJson(request, env, { error: "Administrator authentication is not configured." }, 503);
  }
  let attempt;
  try {
    attempt = await reserveLoginAttempt(request, env);
  } catch {
    return adminJson(request, env, { error: "Administrator login protection is unavailable." }, 503);
  }
  if (!attempt.allowed) {
    return adminJson(
      request,
      env,
      { error: "Too many login attempts. Try again later." },
      429,
      { "retry-after": String(attempt.retryAfter || 900) }
    );
  }

  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    return adminJson(request, env, { error: "Content-Type must be application/json." }, 415);
  }

  let input;
  try {
    const raw = await request.text();
    if (encoder.encode(raw).byteLength > 2048) {
      return adminJson(request, env, { error: "Request is too large." }, 413);
    }
    input = JSON.parse(raw);
  } catch {
    return adminJson(request, env, { error: "Invalid login request." }, 400);
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return adminJson(request, env, { error: "Invalid login request." }, 400);
  }
  const supplied = typeof input.password === "string" && input.password.length <= 1024 ? input.password : "";
  if (!constantTimeEqual(supplied, env.ADMIN_PASSWORD)) {
    return adminJson(request, env, { error: "Invalid Administrator credentials." }, 401);
  }

  try {
    await releaseLoginAttempt(attempt.limiter, attempt.attemptId);
  } catch {
    return adminJson(request, env, { error: "Administrator login protection is unavailable." }, 503);
  }
  const now = Math.floor(Date.now() / 1000);
  const token = await signSession({ sub: "admin", iat: now, exp: now + SESSION_TTL_SECONDS }, env.SESSION_SECRET);
  return adminJson(request, env, {
    ok: true,
    token,
    expires_in: SESSION_TTL_SECONDS,
  });
}

async function handleAdminRows(request, env) {
  if (!authConfigurationReady(env)) {
    return adminJson(request, env, { error: "Administrator authentication is not configured." }, 503);
  }
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!(await verifySession(token, env.SESSION_SECRET))) {
    return adminJson(request, env, { error: "Administrator session is invalid or expired." }, 401);
  }
  if (!env.DB) return adminJson(request, env, { error: "Database is not configured." }, 503);

  try {
    const result = await env.DB.prepare(
      `SELECT id, created_at, entity_name, profile_data, notification_status
       FROM profile_submissions
       ORDER BY created_at DESC, id DESC
       LIMIT ?`
    ).bind(MAX_ADMIN_ROWS + 1).all();

    const records = result.results || [];
    const hasMore = records.length > MAX_ADMIN_ROWS;
    const rows = records.slice(0, MAX_ADMIN_ROWS).map((row) => {
      let profile = {};
      try {
        profile = JSON.parse(row.profile_data);
      } catch {
        profile = { raw_profile_data: "Stored profile could not be parsed." };
      }
      return {
        id: row.id,
        created_at: row.created_at,
        entity_name: row.entity_name,
        notification_status: row.notification_status,
        profile,
      };
    });

    return adminJson(request, env, { ok: true, rows, count: rows.length, has_more: hasMore });
  } catch {
    return adminJson(request, env, { error: "Submissions could not be loaded." }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/admin/")) {
      const origin = dashboardOrigin(request, env);
      if (!origin) return jsonResponse({ error: "Dashboard origin is not authorized." }, 403);
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders(origin) });
      }
      if (request.method === "POST" && url.pathname === "/api/admin/login") {
        return handleAdminLogin(request, env);
      }
      if (request.method === "GET" && url.pathname === "/api/admin/profile-submissions") {
        return handleAdminRows(request, env);
      }
      return adminJson(request, env, { error: "Not found." }, 404);
    }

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

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return jsonResponse({ error: "Not found." }, 404);
  },
};


export { AdminLoginRateLimiter } from "./admin-login-rate-limiter.js";
