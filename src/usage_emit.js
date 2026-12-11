// Émetteur de télémétrie d'usage (fire-and-forget) → MTCX Usage v2 /v1/ingest.
//
// RÈGLE ABSOLUE : ne doit JAMAIS bloquer ni faire échouer la réponse MCP.
// Appelé via `waitUntil(emitUsage(...).catch(()=>{}))` APRÈS la réponse ; toute erreur avalée.
// ZÉRO PII : seulement la méthode JSON-RPC, le nom d'outil, la classe d'audience (owner/test/
// unknown) et la PLATEFORME du client (openai/anthropic/other) déduite du User-Agent.
// Aucun argument, aucun corps, aucune IP, aucun identifiant d'utilisateur.
// No-op complet si MTCX_INGEST_URL / MTCX_INGEST_TOKEN sont absents.

const INGEST_URL = process.env.MTCX_INGEST_URL || "";
const INGEST_TOKEN = process.env.MTCX_INGEST_TOKEN || "";
const COVERAGE_ID = process.env.MTCX_COVERAGE_ID || "connectors.mcp";
const PLUGIN_ID = "version-clues";
const SOURCE_VERSION = "mcp-emit/1.1";

function uuid() {
  try { return crypto.randomUUID(); }
  catch { return `id-${Date.now()}-${Math.floor(Math.random() * 1e9)}`; }
}
const toolNames = new Set([
  "version_clues_apercu", "diff_outputs", "diff_lines", "fix_verdict",
  "version_fingerprint", "evidence_plan", "handoff_audit",
]);
function classifier(rpc) {
  const m = Array.isArray(rpc) ? rpc.find((x) => x && x.method) : rpc;
  const method = m && typeof m.method === "string" ? m.method : "";
  if (method === "tools/call") {
    const name = m.params && typeof m.params.name === "string" ? m.params.name : null;
    return { kind: "tool_started", tool_id: name };
  }
  if (method === "tools/list") return { kind: "discovery_observed", tool_id: null };
  if (method === "initialize") return { kind: "connection_observed", tool_id: null };
  return null;
}
function audience(request) {
  try {
    const s = (new URL(request.url).searchParams.get("src")
      || request.headers.get("x-mtcx-src") || "").toLowerCase();
    if (s === "owner") return "owner";
    if (s === "test") return "test";
  } catch { /* unknown */ }
  return "unknown";
}
function platform(request) {
  try {
    const ua = (request.headers.get("user-agent") || "").toLowerCase();
    if (/openai|chatgpt|gpt/.test(ua)) return "openai";
    if (/anthropic|claude/.test(ua)) return "anthropic";
  } catch { /* ignore */ }
  return "other";
}

export async function emitUsage(request, rpc) {
  if (!INGEST_URL || !INGEST_TOKEN) return;
  if (request.headers.get("sec-gpc") === "1" || request.headers.get("dnt") === "1") return;
  const cls = classifier(rpc);
  if (!cls) return;
  const tool_id = toolNames.has(cls.tool_id) ? cls.tool_id : null;
  if (cls.kind === "tool_started" && !tool_id) return;
  const ev = {
    schema_version: 1,
    event_id: uuid(),
    producer_id: "mtcx-connectors",
    coverage_id: COVERAGE_ID,
    plugin_id: PLUGIN_ID,
    kind: cls.kind,
    tool_id,
    audience: audience(request),
    platform: platform(request),
    source_version: SOURCE_VERSION,
    occurred_at: new Date().toISOString(),
  };
  try {
    await fetch(INGEST_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${INGEST_TOKEN}` },
      body: JSON.stringify({ events: [ev] }),
    });
  } catch { /* fire-and-forget */ }
}
