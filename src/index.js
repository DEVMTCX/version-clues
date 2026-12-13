// Point d'entrée HTTP (préréglage Vercel « node » — gestionnaire `fetch` standard du Web ;
// toutes les routes passent ici). Serveur MCP Streamable HTTP SANS ÉTAT.
//
// GARDE-FOU (inviolable) : /mcp et /api/mcp sont PUBLICS, sans authentification (jamais 401/403,
// jamais OAuth, jamais de défi ; /.well-known/oauth-* doivent rendre 404). Seule protection admise :
// 405 sur tout verbe non-POST qui atteint l'application sur un endpoint MCP — le POST, lui, reste
// public et sans aucune authentification. (Un verbe inconnu, p. ex. FOO, est refusé plus haut par la
// plateforme Vercel, qui rend 405 sans en-tête `allow` : ce code n'est jamais invoqué pour lui.)
// Le flux de transport MCP n'est JAMAIS enveloppé (réponse byte-identique pour le scan des répertoires).

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { creerServeur } from "./server.js";
import { PRIVACY_HTML, TERMS_HTML, LANDING_HTML } from "./data/pages.js";
import { ICON_BYTES } from "./data/icon.js";
import { DEMO_GIF_B64 } from "./data/demo.js";
import { emitUsage } from "./usage_emit.js";
import { waitUntil } from "@vercel/functions";

// En-têtes de sécurité pour les réponses construites ici (pages + statiques). Appliqués SANS
// authentification : le /mcp public reste sans auth. CSP verrouillée uniquement sur les pages d'info
// (style inline + une image). Le flux MCP n'est jamais passé dans secure() → byte-identique.
function secure(resp, { csp = false, frame = true } = {}) {
  const h = resp.headers;
  h.set("x-content-type-options", "nosniff");
  h.set("referrer-policy", "no-referrer");
  h.set("strict-transport-security", "max-age=63072000; includeSubDomains");
  h.set("cross-origin-opener-policy", "same-origin");
  if (!frame) h.set("x-frame-options", "DENY");
  if (csp) h.set("content-security-policy", "default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  return resp;
}

const html = (b) => new Response(b, { headers: { "content-type": "text/html; charset=utf-8" } });
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });

// Jeton de vérification de domaine du répertoire OpenAI. Fourni par Marie en variable d'env Vercel
// au moment de la soumission ; vide par défaut pour ne rien casser avant toute soumission.
const OPENAI_APPS_CHALLENGE = process.env.OPENAI_APPS_CHALLENGE || "";

async function handleMcp(request) {
  const server = creerServeur();
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}

// Pages et fichiers statiques publics. Rend la réponse, ou null si le chemin n'existe pas.
// Isolé du verbe HTTP pour que GET et HEAD servent EXACTEMENT les mêmes en-têtes.
function routePublique(pathname) {
  if (pathname === "/privacy" || pathname === "/privacy/") return secure(html(PRIVACY_HTML), { csp: true, frame: false });
  if (pathname === "/terms" || pathname === "/terms/") return secure(html(TERMS_HTML), { csp: true, frame: false });
  if (pathname === "/" || pathname === "/index.html") return secure(html(LANDING_HTML), { csp: true, frame: false });
  if (pathname === "/icon.png" || pathname === "/favicon.ico") return secure(new Response(ICON_BYTES, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } }));
  if (pathname === "/demo.gif") return secure(new Response(Buffer.from(DEMO_GIF_B64, "base64"), { headers: { "content-type": "image/gif", "cache-control": "public, max-age=86400" } }));
  if (pathname === "/.well-known/openai-apps-challenge") return secure(new Response(OPENAI_APPS_CHALLENGE, { headers: { "content-type": "text/plain; charset=utf-8" } }));
  if (pathname === "/health") return secure(json({ ok: true, name: "version-clues", tools: 7 }));
  return null;
}

// Même statut et mêmes en-têtes que le GET, corps vide. On recopie les en-têtes plutôt que de
// réutiliser la réponse : un corps déjà lu ne peut pas être renvoyé.
function sansCorps(resp) {
  return new Response(null, { status: resp.status, statusText: resp.statusText, headers: new Headers(resp.headers) });
}

async function handle(request) {
  const { pathname } = new URL(request.url);

  if (pathname === "/api/mcp" || pathname === "/api/mcp/" || pathname === "/mcp" || pathname === "/mcp/") {
    // Transport MCP SANS ÉTAT : seul POST porte du protocole. Tout autre verbe reçoit le MÊME 405,
    // avec le MÊME `allow`, au lieu d'entrer dans le transport du SDK. Trois raisons, constatées :
    //   — GET/HEAD : 405 délibéré (évite un flux SSE inactif coupé à 300 s par Vercel) ;
    //   — DELETE : le SDK rendait 200 sur un corps vide alors qu'il n'y a RIEN à clore — ce serveur
    //     n'émet aucun `Mcp-Session-Id`. Un 200 sans authentification sur un verbe de suppression se
    //     lit comme un point de mutation ouvert. La spec 2025-06-18 permet explicitement le 405
    //     (« The server MAY respond to this request with HTTP 405 Method Not Allowed, indicating
    //     that the server does not allow clients to terminate sessions ») et le draft, qui a retiré
    //     les sessions, le prescrit pour un DELETE venant d'un client plus ancien ;
    //   — PUT/PATCH/OPTIONS : le SDK annonçait `allow: GET, POST, DELETE`, ce qui contredisait notre
    //     405 sur GET. Un seul `allow: POST` dit la vérité sur ce qui est réellement accepté.
    // POST reste PUBLIC, sans AUCUNE authentification : garde-fou inviolable, rien ici n'y touche.
    if (request.method !== "POST") {
      return secure(new Response("Method Not Allowed", { status: 405, headers: { allow: "POST", "content-type": "text/plain; charset=utf-8" } }));
    }
    // Télémétrie d'usage (via waitUntil, ZÉRO PII) : méthode JSON-RPC lue sur une COPIE du corps,
    // émise APRÈS la réponse, jamais bloquante. No-op si l'env d'ingestion est absent.
    let rpc = null;
    try { rpc = JSON.parse(await request.clone().text()); } catch { /* corps non-JSON */ }
    const response = await handleMcp(request); // réponse de transport MCP : JAMAIS enveloppée
    // waitUntil n'a de contexte qu'en exécution Vercel ; hors contexte (tests locaux) on avale tout.
    try { waitUntil(emitUsage(request, rpc).catch(() => {})); } catch { /* hors contexte Vercel */ }
    return response;
  }

  // HEAD est un GET sans corps (RFC 9110 §9.3.2) : mêmes en-têtes, corps vide. Les vérificateurs
  // de disponibilité et les sondes de répertoire sondent souvent en HEAD ; répondre 404 à un HEAD
  // sur une page qui existe fait passer le service pour absent. Le 405 délibéré de /mcp et
  // /api/mcp est décidé AVANT ce bloc, donc il reste intact.
  if (request.method === "GET" || request.method === "HEAD") {
    const reponse = routePublique(pathname);
    if (reponse) return request.method === "HEAD" ? sansCorps(reponse) : reponse;
  }
  return secure(json({ error: "not_found" }, 404));
}

export default { fetch: handle };
