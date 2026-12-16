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
//     403, ce que le garde-fou ci-dessus interdit. Contradiction frontale, et c'est le garde-fou qui
//     l'emporte : un 403 sur /mcp ferait tomber la fiche publique. Décision de la propriétaire.
//
//     ⚠️ POURQUOI L'EXPOSITION EST NULLE ICI — et ce raisonnement NE SE TRANSPOSE PAS.
//     Attention au raccourci « pas de CORS, donc rien à craindre » : il est FAUX pour la reliaison
//     DNS. Tout l'intérêt de cette attaque est de faire résoudre le domaine de l'attaquant vers l'IP
//     de la cible ; le navigateur se croit alors en MÊME ORIGINE et la politique d'origine — donc
//     CORS — ne s'applique plus du tout. La page attaquante PEUT lire la réponse. L'absence de CORS
//     ne protège donc PAS de ce scénario-là.
//     Ce qui protège réellement, c'est que la reliaison DNS attaque une POSITION RÉSEAU, et que ce
//     serveur n'en a aucune :
//       — il est PUBLIC sur Internet et SANS authentification : n'importe qui l'atteint déjà
//         directement en `curl`. Faire rebondir un navigateur n'apporte STRICTEMENT RIEN de plus ;
//       — ses outils sont des fonctions PURES, sans effet de bord, sans stockage : la réponse à une
//         requête rebondie ne contient que ce que l'appelant vient lui-même d'envoyer ;
//       — aucune autorité ambiante : aucun cookie, aucune session, aucun `set-cookie` nulle part,
//         donc une requête de navigateur ne porte rien que l'attaquant n'ait déjà.
//     🚫 Pour un serveur MCP sur `localhost` ou derrière un pare-feu d'entreprise, c'est l'INVERSE :
//     la reliaison donne un accès réel qu'on n'avait pas, et la validation d'`Origin` y est
//     indispensable. NE PAS recopier cette décision ailleurs sans refaire ce raisonnement.
//  2. Aucun en-tête CORS n'est émis, VOLONTAIREMENT — mais pour une raison plus modeste que celle
//     écrite plus haut : CORS ne sert à rien ici (ChatGPT et Claude se connectent serveur-à-serveur),
//     et l'ajouter ouvrirait une surface de navigateur ordinaire qu'aucune validation d'`Origin` ne
//     viendrait borner, puisqu'on a renoncé à cette validation au point 1. Les deux points se
//     tiennent donc ensemble : si CORS devient nécessaire un jour, il faut TRAITER `Origin` D'ABORD.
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
//
// CASSE — les deux fonctions ci-dessous ne répondent PAS à la même question, et c'est pour cela
// qu'une seule normalise la casse :
//   • `acceptSatisfaitLeSdk` répond « le SDK acceptera-t-il cet en-tête TEL QUEL ? ». Elle doit donc
//     rester LITTÉRALE et sensible à la casse, parce qu'elle reproduit exactement le contrôle du SDK,
//     lui-même sensible à la casse. La normaliser a été une vraie erreur, mesurée le 2026-12-13 :
//     `TEXT/EVENT-STREAM, APPLICATION/JSON` était alors jugé « déjà conforme », l'élargissement était
//     sauté, et le SDK recevait un en-tête qu'il ne sait pas lire → 406 sur un client légal.
//   • `accepteLeJson` répond « ce client accepte-t-il du JSON ? ». Elle, elle normalise la casse,
//     parce que RFC 9110 §8.3.1 rend type et sous-type INSENSIBLES À LA CASSE.
// Résultat : toute écriture de l'en-tête qui accepte le JSON est RÉÉCRITE dans la forme littérale que
// le SDK exige, et seul un en-tête déjà littéralement conforme passe sans être touché.
const enMinuscules = (a) => (typeof a === "string" ? a.toLowerCase() : a);
function acceptSatisfaitLeSdk(a) {
  // Volontairement SANS normalisation : voir le bloc ci-dessus.
  return typeof a === "string" && a.includes("application/json") && a.includes("text/event-stream");
}
// « Ce client accepte-t-il du JSON ? » — en respectant un REFUS EXPLICITE.
//
// Il faut distinguer deux situations que RFC 9110 traite différemment, et que la première version de
// ce code confondait. ⚠️ Les deux renvois ci-dessous ont été FAUX dans ce fichier jusqu'au
// 2026-12-13 (§12.5 et §12.5.1 au lieu de §12.4.1 et §12.4.2) : vérifiés depuis sur le texte publié,
// titres de sections à l'appui — §12.4.1 « Absence », §12.4.2 « Quality Values », §12.5.1 « Accept ».
//   • §12.4.1 — quand aucune représentation disponible n'est acceptable, « the origin server can
//     either honor the header field by sending a 406 (Not Acceptable) response or disregard the
//     header field ». Les DEUX branches sont conformes : la RFC n'impose rien ici.
//   • §12.4.2 — « a qvalue of 0 means "not acceptable" ». Un `application/json;q=0` n'est donc PAS un
//     silence qu'on peut interpréter : c'est un refus que le client a écrit exprès.
// Ce serveur n'a qu'UNE SEULE représentation, `application/json`. Un client qui écrit
// `application/json;q=0, */*;q=1` demande « tout sauf du JSON » : il n'y a rien d'autre, et la réponse
// honnête est 406, pas du JSON servi contre son gré.
//
// On applique donc la précédence de §12.5.1 : la plage la PLUS SPÉCIFIQUE qui couvre application/json
// l'emporte (`application/json` > `application/*` > `*/*`), et c'est son q qui décide.
// Hors de ce cas, le test reste volontairement large : on ÉLARGIT, jamais on ne restreint.
function accepteLeJson(a) {
  const v = enMinuscules(a);
  if (v === null || v.trim() === "") return true; // absent ⇒ tout type est acceptable
  let meilleur = null; // [spécificité, q] — spécificité 3 = exact, 2 = application/*, 1 = */*
  for (const partie of v.split(",")) {
    const [plage, ...params] = partie.split(";").map((x) => x.trim());
    const spec = plage === "application/json" ? 3 : plage === "application/*" ? 2 : plage === "*/*" ? 1 : 0;
    if (spec === 0) continue;
    const pq = params.find((p) => p.startsWith("q="));
    // Un q ne vaut comme CONSIGNE que s'il est ÉCRIT DANS LA GRAMMAIRE. Rien d'autre ne sépare une
    // préférence d'un construct invalide — et surtout pas une borne numérique, voir plus bas.
    //
    // Grammaire, recopiée du texte publié (RFC 9110 §12.4.2, ligne 5363 ; sha256 du .txt vérifié
    // 21c1cdce…47232a) :
    //     qvalue = ( "0" [ "." 0*3DIGIT ] )
    //            / ( "1" [ "." 0*3("0") ] )
    // La SECONDE branche n'admet que des ZÉROS après « 1. ». `1.5`, `2` et `-1` en sont donc absents
    // exactement comme `abc`. ⚠️ Piège : une ABNF de mémoire où la seconde branche serait elle aussi
    // `0*3DIGIT` rendrait `1.5` légal. Elle ne l'est pas.
    //
    // POURQUOI UNE GRAMMAIRE ET NON UNE BORNE — c'est le défaut que la borne avait laissé passer,
    // mesuré le 2026-12-13 : `Number.parseFloat` est un analyseur de PRÉFIXE, et en IEEE-754 `-0 >= 0`
    // vaut `true`. Un test `q >= 0 && q <= 1` laissait donc `-0`, `-0.0` et `0abc` traverser, puis
    // `qv > 0` les condamnait — trois valeurs malformées punies du verdict le plus sévère qui soit sur
    // un endpoint qui doit rester joignable sans authentification, pendant que `q=abc`, `q=1.5` et
    // `q=2`, tout aussi malformées, passaient. La première passe n'avait fermé QU'UN cas sur quatre.
    // L'expression régulière ferme la classe entière, `+0`, `0e0`, `.0`, `00` et `q= 0` compris.
    //
    // Un construct invalide vaut « aucune préférence lisible », donc le poids par défaut : §12.4.2,
    // « If no "q" parameter is present, the default weight is 1 ».
    //
    // DÉLIBÉRÉ, et contraire à la lettre de la grammaire : `q=0.0000` (quatre décimales) en sort,
    // pourtant on le lit comme un refus. C'est un zéro que le client a écrit sans ambiguïté ; le lire
    // comme « pas de préférence » contredirait ce qu'il exprime. La grammaire sert ici à distinguer le
    // lisible de l'illisible, pas à compter les décimales.
    const brut = pq ? pq.slice(2) : null;
    const qv = brut !== null && /^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(brut) ? Number(brut) : 1;
    if (meilleur === null || spec > meilleur[0]) meilleur = [spec, qv];
  }
  if (meilleur !== null) return meilleur[1] > 0;
  // Aucune plage reconnue : on retombe sur le test grossier, qui ne fait qu'élargir
  // (`application/jsonp` et consorts passent — §12.1 : « sending a response that doesn't conform to
  // the user agent's preferences is better than sending a 406 (Not Acceptable) response »).
  return v.includes("application/json");
}
// Rend la requête à passer au transport, ou `null` quand le client a écrit un refus qu'on honore.
//
// ORDRE CRITIQUE — le refus se lit AVANT le court-circuit du SDK, et l'inverse était un défaut
// mesuré le 2026-12-13 : `acceptSatisfaitLeSdk` ne fait qu'un test de sous-chaînes, donc
// « application/json;q=0, text/event-stream » le satisfaisait et sortait d'ici intact, le SDK
// l'acceptait, et le serveur rendait 200 — 26 écritures d'un refus lisible échappaient ainsi au
// contrôle du q. Le fait qui tranche : la MÊME requête à la casse près recevait deux verdicts
// opposés (200 en minuscules, 406 en majuscules), ce qui défaisait la normalisation de casse que
// `accepteLeJson` applique précisément au nom de §8.3.1.
//
// POURQUOI ON HONORE LE REFUS — et il faut être exact sur le motif, parce que la RFC ne l'impose
// PAS. §12.4.1 : le serveur « can either honor the header field by sending a 406 (Not Acceptable)
// response or disregard the header field ». §12.1 va même plus loin : « sending a response that
// doesn't conform to the user agent's preferences is better than sending a 406 ». Et §12.4.3 dit
// qu'un client qui envoie `*/*;q=0` « can explicitly request a 406 … but they still need to be able
// to handle a different response since the server is allowed to ignore » ce refus.
// Donc les deux branches sont conformes, et ce n'est PAS la conformité qui décide ici : c'est la
// COHÉRENCE. Un serveur qui rend 200 ou 406 pour le même en-tête selon sa capitalisation a tort,
// quelle que soit la branche qu'on préfère. On choisit d'honorer parce que §12.4.3 dit que c'est
// exactement ce que le client demande en écrivant q=0 — et on l'honore PARTOUT, sans exception.
function avecAcceptElargi(request) {
  const a = request.headers.get("accept");
  if (!accepteLeJson(a)) return null;
  if (acceptSatisfaitLeSdk(a)) return request;
  const entetes = new Headers(request.headers);
  entetes.set("accept", "application/json, text/event-stream");
  return new Request(request, { headers: entetes });
}

// Pages et fichiers statiques publics. Rend la réponse, ou null si le chemin n'existe pas.
// Isolé du verbe HTTP pour que GET et HEAD servent EXACTEMENT les mêmes en-têtes.
//
// `construire: false` répond seulement « ce chemin existe-t-il ? » et ne fabrique AUCUN corps.
// Raison mesurée : le 405 des pages doit savoir qu'un chemin existe, mais un POST sur /demo.gif
// faisait alors décoder 425 ko de base64 pour jeter la Response aussitôt — un appelant anonyme
// pouvait donc déclencher cette allocation à volonté. La liste des chemins reste écrite UNE SEULE
// FOIS ici : c'est la construction qui devient paresseuse, pas la vérité qui se duplique.
//
// Barre oblique finale, à dessein : elle est acceptée sur les DOCUMENTS (`/privacy/`, `/terms/`),
// où c'est l'usage, et refusée sur les FICHIERS et l'API (`/icon.png/`, `/health/`), où elle ne veut
// rien dire. L'ensemble servi en GET et l'ensemble qui rend 405 sont par construction identiques,
// puisque les deux branches interrogent cette même fonction : aucune page ne peut se déclarer
// absente d'un côté et présente de l'autre.
// SOURCE DE VÉRITÉ UNIQUE de l'ensemble servi, exportée pour que le test ne puisse plus en diverger.
// Raison mesurée le 2026-12-13 : le vaccin recopiait sa propre liste de chemins candidats, donc une
// page ajoutée hors de cette liste lui était INVISIBLE. Une mutation réaliste — une page servie par un
// retour anticipé dans la branche GET, avant l'appel à `routePublique` — reproduisait alors mot pour
// mot le défaut que toute cette lignée de commits visait (GET 200, PUT 404 sans `Allow`), suite VERTE.
// Désormais le test dérive ses candidats d'ici : ajouter une page la fait entrer dans le vaccin seule.
export const CHEMINS_PUBLICS = Object.freeze([
  "/privacy", "/privacy/", "/terms", "/terms/", "/", "/index.html",
  "/icon.png", "/favicon.ico", "/demo.gif", "/.well-known/openai-apps-challenge", "/health",
]);

function routePublique(pathname, construire = true) {
  const rep = (f) => (construire ? f() : true);
  if (pathname === "/privacy" || pathname === "/privacy/") return rep(() => secure(html(PRIVACY_HTML), { csp: true, frame: false }));
  if (pathname === "/terms" || pathname === "/terms/") return rep(() => secure(html(TERMS_HTML), { csp: true, frame: false }));
  if (pathname === "/" || pathname === "/index.html") return rep(() => secure(html(LANDING_HTML), { csp: true, frame: false }));
  if (pathname === "/icon.png" || pathname === "/favicon.ico") return rep(() => secure(new Response(ICON_BYTES, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } })));
  if (pathname === "/demo.gif") return rep(() => secure(new Response(Buffer.from(DEMO_GIF_B64, "base64"), { headers: { "content-type": "image/gif", "cache-control": "public, max-age=86400" } })));
  if (pathname === "/.well-known/openai-apps-challenge") return rep(() => secure(new Response(OPENAI_APPS_CHALLENGE, { headers: { "content-type": "text/plain; charset=utf-8" } })));
  if (pathname === "/health") return rep(() => secure(json({ ok: true, name: "version-clues", tools: 7 })));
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
    // `null` = le client a écrit un refus lisible (q=0 sur le seul type qu'on sait produire). On le
    // rend nous-mêmes, parce que le SDK, lui, ne lit pas le q et accepterait. 406 n'est PAS un défi
    // d'authentification : le garde-fou « public sans auth » reste entier.
    if (requete === null) {
      return secure(new Response("Not Acceptable", { status: 406, headers: { "content-type": "text/plain; charset=utf-8" } }));
    }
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
  } else if (routePublique(pathname, false)) {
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
