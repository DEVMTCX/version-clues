// Point d'entrée HTTP (préréglage Vercel « node » — gestionnaire `fetch` standard du Web ;
// toutes les routes passent ici). Serveur MCP Streamable HTTP SANS ÉTAT.
//
// GARDE-FOU (inviolable) : /mcp et /api/mcp sont PUBLICS, sans authentification (jamais 401/403,
// jamais OAuth, jamais de défi ; /.well-known/oauth-* doivent rendre 404). Seule protection admise :
// 405 sur tout verbe non-POST qui atteint l'application sur un endpoint MCP — le POST, lui, reste
// public et sans aucune authentification. (Un verbe inconnu, p. ex. FOO, est refusé plus haut par la
// plateforme Vercel, qui rend 405 sans en-tête `allow` : ce code n'est jamais invoqué pour lui.)
//
// DEUX ÉCARTS ASSUMÉS, documentés ici pour que personne ne les « répare » par accident :
//  1. Validation de l'en-tête `Origin` — la spec MCP 2025-06-18 en fait un MUST, et ce serveur ne la
//     fait PAS. Le seul mécanisme du SDK (`allowedOrigins` + `enableDnsRebindingProtection`) répond
//     403, ce que le garde-fou ci-dessus interdit. Les deux exigences sont en contradiction frontale
//     et c'est le garde-fou qui l'emporte : un 403 sur /mcp ferait tomber la fiche publique, alors
//     que l'exposition réelle est nulle en pratique (voir le point 2). Décision de la propriétaire.
//  2. Aucun en-tête CORS n'est émis, VOLONTAIREMENT. C'est précisément ce qui neutralise le point 1 :
//     sans `access-control-allow-origin`, aucune page tierce ne peut LIRE la réponse, donc le
//     scénario de reliaison DNS que la validation d'`Origin` protège n'aboutit pas. Ajouter CORS
//     ouvrirait l'exposition que l'absence de validation d'`Origin` ne saurait pas défendre.
//     ChatGPT et Claude se connectent serveur-à-serveur : CORS ne leur sert à rien.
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

// ── En-tête `Accept` : on ÉLARGIT, jamais on ne restreint.
// Ce transport tourne en mode JSON (`enableJsonResponse: true`) : vérifié dans le SDK, TOUTE réponse
// à un POST sort en `application/json` et ce serveur n'émet JAMAIS de `text/event-stream`. Or le SDK
// refuse 406 tout client dont l'`Accept` ne contient pas LITTÉRALEMENT les deux types — c'est une
// comparaison de sous-chaîne, générique, pensée pour le mode SSE. Conséquence mesurée en production :
// `*/*` (le défaut de curl et de beaucoup de bibliothèques HTTP) et un `Accept` absent étaient
// refusés 406 sur un endpoint qui doit rester joignable SANS authentification — un scanneur de
// répertoire sondant avec ses en-têtes par défaut en concluait que le service était cassé.
// RFC 9110 §12.5.1 : une requête sans `Accept` équivaut à `Accept: */*`.
// Un `Accept` qui satisfait déjà le SDK n'est PAS touché : la requête passe telle quelle. Un client
// qui refuse réellement le JSON (p. ex. `Accept: text/html`) reste refusé par le SDK, à dessein.
function acceptSatisfaitLeSdk(a) {
  return typeof a === "string" && a.includes("application/json") && a.includes("text/event-stream");
}
function accepteLeJson(a) {
  if (a === null || a.trim() === "") return true; // absent ⇒ tout type est acceptable
  return a.includes("*/*") || a.includes("application/*") || a.includes("application/json");
}
function avecAcceptElargi(request) {
  const a = request.headers.get("accept");
  if (acceptSatisfaitLeSdk(a)) return request;
  if (!accepteLeJson(a)) return request;
  const entetes = new Headers(request.headers);
  entetes.set("accept", "application/json, text/event-stream");
  return new Request(request, { headers: entetes });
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
    // L'élargissement de l'`Accept` se fait AVANT toute lecture du corps : construire une Request à
    // partir d'une autre lui prend son corps, donc la requête d'origine ne doit plus servir ensuite.
    const requete = avecAcceptElargi(request);
    // Télémétrie d'usage (via waitUntil, ZÉRO PII) : méthode JSON-RPC lue sur une COPIE du corps,
    // émise APRÈS la réponse, jamais bloquante. No-op si l'env d'ingestion est absent.
    let rpc = null;
    try { rpc = JSON.parse(await requete.clone().text()); } catch { /* corps non-JSON */ }
    const response = await handleMcp(requete); // réponse de transport MCP : JAMAIS enveloppée
    // waitUntil n'a de contexte qu'en exécution Vercel ; hors contexte (tests locaux) on avale tout.
    try { waitUntil(emitUsage(requete, rpc).catch(() => {})); } catch { /* hors contexte Vercel */ }
    return response;
  }

  // HEAD est un GET sans corps (RFC 9110 §9.3.2) : mêmes en-têtes, corps vide. Les vérificateurs
  // de disponibilité et les sondes de répertoire sondent souvent en HEAD ; répondre 404 à un HEAD
  // sur une page qui existe fait passer le service pour absent. Le 405 délibéré de /mcp et
  // /api/mcp est décidé AVANT ce bloc, donc il reste intact.
  if (request.method === "GET" || request.method === "HEAD") {
    const reponse = routePublique(pathname);
    if (reponse) return request.method === "HEAD" ? sansCorps(reponse) : reponse;
  } else if (routePublique(pathname)) {
    // La page EXISTE, c'est le verbe qui ne convient pas : 405 avec `Allow`, et non 404.
    // RFC 9110 §15.5.6 : « The origin server MUST generate an Allow header field in a 405 response ».
    // Répondre 404 ici faisait passer une page déclarée dans la fiche pour inexistante dès qu'on la
    // sondait autrement qu'en GET. On interroge routePublique() plutôt que de redéclarer la liste des
    // chemins : une seule source de vérité, qui ne peut pas dériver.
    return secure(new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" } }));
  }
  return secure(json({ error: "not_found" }, 404));
}

export default { fetch: handle };
