import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../src/index.js";

// Vaccin de non-régression du défaut PRÉEXISTANT constaté en production le 2026-12-13, sur les
// QUATRE orthographes de l'endpoint MCP :
//
//   DELETE /mcp      -> 200, corps vide, aucun en-tête `allow`, aucune authentification
//   PUT|PATCH|OPTIONS -> 405 avec `allow: GET, POST, DELETE`
//
// Cause : `if (request.method !== "POST") return handleMcp(request);` envoyait TOUT verbe autre que
// GET/HEAD/POST dans le transport du SDK. Or ce serveur est SANS ÉTAT (`sessionIdGenerator:
// undefined`) : il n'émet jamais de `Mcp-Session-Id`, donc aucune session n'existe et le DELETE ne
// supprimait rien. Rien n'était détruit et aucune authentification n'était contournée, mais un 200
// sans auth sur un verbe de suppression se lit, pour un scanneur de répertoire, comme un point de
// mutation ouvert — et l'`allow` du SDK annonçait GET comme permis là où GET rend 405 à dessein.
//
// Spec MCP 2025-06-18 : « The server MAY respond to this request with HTTP 405 Method Not Allowed,
// indicating that the server does not allow clients to terminate sessions. » C'est donc une faculté
// explicitement prévue, pas une obligation — et le draft, qui a retiré les sessions du protocole,
// prescrit ce même 405 pour un DELETE venant d'un client plus ancien.

const MCP = ["/mcp", "/mcp/", "/api/mcp", "/api/mcp/"];
const VERBES_REFUSES = ["DELETE", "PUT", "PATCH", "OPTIONS", "GET", "HEAD"];
// Seuls ces trois-là recevaient l'enveloppe JSON-RPC du SDK avant le correctif. L'assertion « aucun
// jsonrpc dans le corps » ne DISCRIMINE donc que pour eux : avant le correctif, DELETE rendait un
// corps vide (200, 0 octet) et GET/HEAD recevaient déjà notre 405 en texte brut. L'appliquer aux six
// la rendrait vraie sans rien prouver sur les trois autres — leur régression est attrapée par le
// statut et l'`allow`, vérifiés plus haut.
const VERBES_ENVELOPPES_PAR_LE_SDK = ["PUT", "PATCH", "OPTIONS"];
// Clause du garde-fou dont la violation coûterait le plus cher : si un document de découverte OAuth
// apparaissait sous /.well-known/, les répertoires classeraient le connecteur comme protégé par OAuth
// et la fiche publique sans auth tomberait. Aucun test ne l'épinglait — c'est corrigé ici.
const OAUTH_DECOUVERTE = ["/.well-known/oauth-authorization-server",
                          "/.well-known/oauth-protected-resource",
                          "/.well-known/oauth-protected-resource/mcp",
                          "/.well-known/openid-configuration"];

const appel = (methode, chemin, init = {}) =>
  handler.fetch(new Request("https://version-clues.vercel.app" + chemin, { method: methode, ...init }));

for (const chemin of MCP) {
  test(`DELETE ${chemin} rend 405, plus jamais 200`, async () => {
    const r = await appel("DELETE", chemin);
    assert.equal(r.status, 405, "un DELETE sans auth ne doit pas rendre 200 : il n'y a aucune session à clore");
    assert.equal(r.headers.get("allow"), "POST");
  });

  for (const methode of VERBES_REFUSES) {
    test(`${methode} ${chemin} : 405 et un seul \`allow: POST\``, async () => {
      const r = await appel(methode, chemin);
      assert.equal(r.status, 405, `${methode} doit être refusé comme tous les verbes non-POST`);
      assert.equal(r.headers.get("allow"), "POST",
        "l'`allow` doit dire la vérité : seul POST est accepté, surtout pas GET ni DELETE");
    });
  }

  test(`aucun verbe refusé sur ${chemin} n'entre dans le transport du SDK`, async () => {
    for (const methode of VERBES_ENVELOPPES_PAR_LE_SDK) {
      const r = await appel(methode, chemin);
      const corps = await r.text();
      assert.ok(!corps.includes("jsonrpc"),
        `${methode} a reçu une enveloppe JSON-RPC du SDK : le verbe est encore routé vers le transport`);
    }
  });

  test(`aucun verbe refusé sur ${chemin} n'émet de défi d'authentification`, async () => {
    for (const methode of VERBES_REFUSES) {
      const r = await appel(methode, chemin);
      assert.equal(r.headers.get("www-authenticate"), null);
      assert.ok(![401, 403].includes(r.status), `${methode} a rendu ${r.status} — le connecteur doit rester public`);
    }
  });

  // ── GARDE-FOU INVIOLABLE : refuser les autres verbes ne doit RIEN changer au POST, qui reste
  // public et sans aucune authentification. C'est par là que ChatGPT et Claude se connectent.
  test(`GARDE-FOU — POST ${chemin} reste public, sans auth`, async () => {
    const r = await appel("POST", chemin, {
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }),
    });
    assert.ok(![401, 403, 404, 405].includes(r.status), `POST ${chemin} a rendu ${r.status} — garde-fou rompu`);
    assert.equal(r.headers.get("www-authenticate"), null);
    assert.ok((await r.text()).includes("version-clues"), "le POST doit toujours servir le protocole MCP");
  });
}

// ── GARDE-FOU : l'authentification du connecteur doit rester « None » aux yeux des répertoires.
// Un 404 sur ces chemins EST la preuve qu'aucun OAuth n'est annoncé ; un 200 y ferait reclasser la
// fiche en « protégée par OAuth » et tomber la publication publique.
for (const chemin of OAUTH_DECOUVERTE) {
  test(`GARDE-FOU — ${chemin} rend 404, sans aucun défi d'authentification`, async () => {
    const r = await appel("GET", chemin);
    assert.equal(r.status, 404, "aucun document de découverte OAuth ne doit exister sur ce connecteur");
    assert.equal(r.headers.get("www-authenticate"), null);
  });
}

test("tous les verbes refusés rendent exactement la même réponse, sur les quatre orthographes", async () => {
  const vues = new Set();
  for (const chemin of MCP) {
    for (const methode of VERBES_REFUSES) {
      const r = await appel(methode, chemin);
      vues.add(`${r.status}|${r.headers.get("allow")}|${r.headers.get("content-type")}`);
    }
  }
  assert.equal(vues.size, 1,
    `un endpoint MCP doit répondre d'une seule voix aux verbes refusés ; observé : ${[...vues].join(" ET ")}`);
});
