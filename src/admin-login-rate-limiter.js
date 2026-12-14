const WINDOW_SECONDS = 15 * 60;
const PER_IP_FAILURE_LIMIT = 5;
const GLOBAL_FAILURE_LIMIT = 40;

export class AdminLoginRateLimiter {
  constructor(ctx) {
    this.ctx = ctx;
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS login_attempts (
        attempt_id TEXT PRIMARY KEY,
        ip_hash TEXT NOT NULL,
        attempted_at INTEGER NOT NULL
      )
    `);
    this.sql.exec(
      "CREATE INDEX IF NOT EXISTS idx_login_attempts_ip_time ON login_attempts (ip_hash, attempted_at)"
    );
    this.sql.exec(
      "CREATE INDEX IF NOT EXISTS idx_login_attempts_time ON login_attempts (attempted_at)"
    );
  }

  async fetch(request) {
    if (request.method !== "POST") {
      return Response.json({ error: "Method not allowed." }, { status: 405 });
    }

    const path = new URL(request.url).pathname;
    let input;
    try {
      input = await request.json();
    } catch {
      return Response.json({ error: "Invalid limiter request." }, { status: 400 });
    }

    if (!input || typeof input !== "object" || Array.isArray(input)) {
      return Response.json({ error: "Invalid limiter request." }, { status: 400 });
    }

    if (path === "/reserve") {
      return this.reserve(input);
    }
    if (path === "/release") {
      return this.release(input);
    }
    return Response.json({ error: "Not found." }, { status: 404 });
  }

  reserve(input) {
    const { ipHash, attemptId } = input;
    if (
      typeof ipHash !== "string" ||
      !/^[a-f0-9]{64}$/.test(ipHash) ||
      typeof attemptId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(attemptId)
    ) {
      return Response.json({ error: "Invalid limiter request." }, { status: 400 });
    }

    const now = Math.floor(Date.now() / 1000);
    const cutoff = now - WINDOW_SECONDS;

    const result = this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM login_attempts WHERE attempted_at <= ?", cutoff);

      const globalCount = this.sql.exec(
        "SELECT COUNT(*) AS count FROM login_attempts"
      ).toArray()[0].count;
      const ipCount = this.sql.exec(
        "SELECT COUNT(*) AS count FROM login_attempts WHERE ip_hash = ?",
        ipHash
      ).toArray()[0].count;

      const blockedUntil = [];
      if (ipCount >= PER_IP_FAILURE_LIMIT) {
        const oldest = this.sql.exec(
          "SELECT MIN(attempted_at) AS oldest FROM login_attempts WHERE ip_hash = ?",
          ipHash
        ).toArray()[0].oldest;
        blockedUntil.push(oldest + WINDOW_SECONDS);
      }
      if (globalCount >= GLOBAL_FAILURE_LIMIT) {
        const oldest = this.sql.exec(
          "SELECT MIN(attempted_at) AS oldest FROM login_attempts"
        ).toArray()[0].oldest;
        blockedUntil.push(oldest + WINDOW_SECONDS);
      }

      if (blockedUntil.length > 0) {
        return {
          allowed: false,
          retryAfter: Math.max(1, Math.max(...blockedUntil) - now),
        };
      }

      this.sql.exec(
        "INSERT INTO login_attempts (attempt_id, ip_hash, attempted_at) VALUES (?, ?, ?)",
        attemptId,
        ipHash,
        now
      );
      return { allowed: true };
    });

    return Response.json(result);
  }

  release(input) {
    const { attemptId } = input;
    if (
      typeof attemptId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(attemptId)
    ) {
      return Response.json({ error: "Invalid limiter request." }, { status: 400 });
    }

    this.ctx.storage.transactionSync(() => {
      this.sql.exec("DELETE FROM login_attempts WHERE attempt_id = ?", attemptId);
    });
    return Response.json({ released: true });
  }
}
