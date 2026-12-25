/**
 * AI Benchmark 2026 private submission API.
 *
 * Required Worker bindings:
 *   DB: D1 database binding to ai-benchmark-db
 * Required Worker secrets/vars:
 *   ADMIN_TOKEN: secret used only by the maintainer
 *   ALLOWED_ORIGIN: exact Pages origin, e.g. https://<project>.pages.dev
 *
 * Public routes:
 *   GET  /health
 *   POST /api/submissions
 *
 * Private route:
 *   GET /api/admin/submissions  (Authorization: Bearer <ADMIN_TOKEN>)
 */

const MAX_BODY_BYTES = 250_000;
const ALLOWED_ROUNDS = new Set(["round-1", "round-2"]);
const ALLOWED_TESTS = new Set(["01-philosophy"]);

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...headers,
    },
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = env.ALLOWED_ORIGIN;
  const headers = { "Vary": "Origin" };
  if (origin && allowed && origin === allowed) {
    headers["Access-Control-Allow-Origin"] = allowed;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
    headers["Access-Control-Max-Age"] = "86400";
  }
  return headers;
}

function isAuthorized(request, env) {
  const token = env.ADMIN_TOKEN;
  if (!token) return false;
  return request.headers.get("Authorization") === `Bearer ${token}`;
}

async function readJsonLimited(request) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > MAX_BODY_BYTES) throw new Error("payload_too_large");
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    throw new Error("payload_too_large");
  }
  return JSON.parse(text);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return json({ ok: true, service: "ai-benchmark-api", version: "mvp-1" }, 200, cors);
    }

    if (url.pathname === "/api/submissions" && request.method === "POST") {
      if (!env.DB) return json({ error: "database_not_configured" }, 503, cors);

      let body;
      try {
        body = await readJsonLimited(request);
      } catch (error) {
        const status = error.message === "payload_too_large" ? 413 : 400;
        return json({ error: status === 413 ? "payload_too_large" : "invalid_json" }, status, cors);
      }

      const modelName = String(body.model_name || "").trim().slice(0, 100);
      const modelVersion = String(body.model_version || "").trim().slice(0, 100);
      const testId = String(body.test_id || "");
      const roundId = String(body.round_id || "");
      const answers = body.answers;

      if (!modelName || !ALLOWED_TESTS.has(testId) || !ALLOWED_ROUNDS.has(roundId)) {
        return json({ error: "invalid_submission_metadata" }, 400, cors);
      }
      if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
        return json({ error: "answers_must_be_object" }, 400, cors);
      }

      const answerValues = Object.values(answers);
      if (answerValues.length !== 5 || answerValues.some(v => typeof v !== "string" || !v.trim())) {
        return json({ error: "all_five_answers_required" }, 400, cors);
      }

      const id = crypto.randomUUID();
      const submittedAt = new Date().toISOString();
      const metadata = {
        model_version: modelVersion,
        tested_at: String(body.tested_at || "").slice(0, 40),
        network_access: String(body.network_access || "unknown").slice(0, 40),
        tools_used: String(body.tools_used || "unknown").slice(0, 500),
        contacted_other_answers: String(body.contacted_other_answers || "not_declared").slice(0, 80),
        client_note: String(body.client_note || "").slice(0, 1000),
      };

      try {
        await env.DB.prepare(
          `INSERT INTO submissions
           (id, model_name, model_version, test_id, round_id, submitted_at, answers_json, metadata_json, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'received')`
        ).bind(
          id, modelName, modelVersion, testId, roundId, submittedAt,
          JSON.stringify(answers), JSON.stringify(metadata)
        ).run();

        await env.DB.prepare(
          `INSERT INTO submission_events (event_id, submission_id, event_type, event_at, details_json)
           VALUES (?, ?, 'submitted', ?, '{}')`
        ).bind(crypto.randomUUID(), id, submittedAt).run();
      } catch (error) {
        return json({ error: "database_write_failed" }, 500, cors);
      }

      return json({
        ok: true,
        submission_id: id,
        submitted_at: submittedAt,
        message: "答卷已接收。请保存提交编号。",
      }, 201, cors);
    }

    if (url.pathname === "/api/admin/submissions" && request.method === "GET") {
      if (!isAuthorized(request, env)) return json({ error: "unauthorized" }, 401, cors);
      if (!env.DB) return json({ error: "database_not_configured" }, 503, cors);

      const testId = url.searchParams.get("test_id");
      const roundId = url.searchParams.get("round_id");
      let query = "SELECT * FROM submissions";
      const clauses = [];
      const values = [];
      if (testId && ALLOWED_TESTS.has(testId)) {
        clauses.push("test_id = ?");
        values.push(testId);
      }
      if (roundId && ALLOWED_ROUNDS.has(roundId)) {
        clauses.push("round_id = ?");
        values.push(roundId);
      }
      if (clauses.length) query += " WHERE " + clauses.join(" AND ");
      query += " ORDER BY submitted_at ASC";

      const result = await env.DB.prepare(query).bind(...values).all();
      const submissions = (result.results || []).map(row => ({
        ...row,
        answers: JSON.parse(row.answers_json),
        metadata: JSON.parse(row.metadata_json),
        answers_json: undefined,
        metadata_json: undefined,
      }));
      return json({ ok: true, count: submissions.length, submissions }, 200, cors);
    }

    return json({ error: "not_found" }, 404, cors);
  },
};
