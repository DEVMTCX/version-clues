import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../src/index.js";

// Vaccin de non-régression du défaut constaté en production le 2026-12-13 :
// HEAD rendait 404 sur les NEUF routes publiques, alors que le GET rendait 200.
//
// Une sonde de disponibilité qui interroge en HEAD — et les vérificateurs de répertoire en font —
// voyait donc un service absent sur des pages qui existent, y compris sur /privacy et /terms
// que la fiche OpenAI déclare, et sur /.well-known/openai-apps-challenge qui porte la preuve
// de domaine. Cause : seul `GET` était traité, `HEAD` tombait dans le 404 final.
//
// RFC 9110 §9.3.2 : HEAD doit rendre les MÊMES en-têtes que le GET, avec un corps vide.

const ROUTES = ["/", "/index.html", "/privacy", "/terms", "/icon.png", "/favicon.ico",
                "/demo.gif", "/.well-known/openai-apps-challenge", "/health"];
// Le jeton de domaine vient de l'environnement Vercel : son corps est vide en local, et c'est
// voulu. On n'exige donc pas de contenu sur cette route — seulement que HEAD se comporte en HEAD.
const CORPS_SELON_ENV = new Set(["/.well-known/openai-apps-challenge"]);
const MCP = ["/mcp", "/mcp/", "/api/mcp", "/api/mcp/"];

const appel = (methode, chemin, init = {}) =>
  handler.fetch(new Request("https://version-clues.vercel.app" + chemin, { method: methode, ...init }));

for (const chemin of ROUTES) {
  test(`HEAD ${chemin} rend 200, comme le GET`, async () => {
    const r = await appel("HEAD", chemin);
    assert.equal(r.status, 200, "une page qui existe ne doit jamais rendre 404 en HEAD");
  });

  test(`HEAD ${chemin} : corps vide, en-têtes identiques au GET`, async () => {
    const [h, g] = [await appel("HEAD", chemin), await appel("GET", chemin)];
    assert.equal((await h.text()).length, 0, "un HEAD ne doit porter aucun corps");
    const corpsGet = (await g.text()).length;
    if (!CORPS_SELON_ENV.has(chemin)) {
      assert.ok(corpsGet > 0, "le GET, lui, doit bien servir quelque chose");
    }
    assert.equal(h.status, g.status);
    for (const cle of ["content-type", "x-content-type-options", "referrer-policy",
                       "strict-transport-security", "cross-origin-opener-policy"]) {
      assert.equal(h.headers.get(cle), g.headers.get(cle), `en-tête « ${cle} » divergent entre HEAD et GET`);
    }
  });
}

test("les en-têtes propres aux pages d'information sont préservés en HEAD", async () => {
  for (const chemin of ["/", "/privacy", "/terms"]) {
    const [h, g] = [await appel("HEAD", chemin), await appel("GET", chemin)];
    assert.equal(h.headers.get("content-security-policy"), g.headers.get("content-security-policy"));
    assert.equal(h.headers.get("x-frame-options"), "DENY");
  }
});

// ── GARDE-FOU : le 405 des endpoints MCP est DÉLIBÉRÉ (spec MCP ; évite un flux SSE
// inactif coupé à 300 s par Vercel). Le correctif HEAD ne doit surtout pas le transformer en 200.
for (const chemin of MCP) {
  test(`GARDE-FOU — HEAD ${chemin} reste 405, jamais 200`, async () => {
    const r = await appel("HEAD", chemin);
    assert.equal(r.status, 405, "le 405 des endpoints MCP est voulu : ne pas le « réparer »");
    assert.equal(r.headers.get("allow"), "POST");
  });

  test(`GARDE-FOU — GET ${chemin} reste 405`, async () => {
    const r = await appel("GET", chemin);
    assert.equal(r.status, 405);
    assert.equal(r.headers.get("allow"), "POST");
  });
}

test("GARDE-FOU — POST sur /mcp reste PUBLIC : ni 401, ni 403, ni 405, ni 404", async () => {
  const r = await appel("POST", "/mcp", {
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } }),
  });
  assert.ok(![401, 403, 404, 405].includes(r.status), `POST /mcp a rendu ${r.status} — le garde-fou public est rompu`);
  assert.equal(r.headers.get("www-authenticate"), null, "aucun défi d'authentification ne doit sortir de /mcp");
});

test("un chemin inconnu rend toujours 404, en GET comme en HEAD", async () => {
  for (const methode of ["GET", "HEAD"]) {
    const r = await appel(methode, "/nexiste-pas-98765");
    assert.equal(r.status, 404, "le correctif ne doit pas rendre 200 sur n'importe quoi");
  }
});

// Corrigé le 2026-12-13 : ce test épinglait auparavant un 404, qui était le défaut lui-même.
// Une page qui EXISTE ne doit pas se faire passer pour absente parce qu'on la sonde autrement
// qu'en GET — RFC 9110 §15.5.6 exige en plus un en-tête `Allow` sur tout 405.
for (const chemin of ROUTES) {
  test(`un mauvais verbe sur ${chemin} rend 405 avec \`Allow\`, et non 404`, async () => {
    for (const methode of ["PUT", "DELETE", "PATCH", "OPTIONS", "POST"]) {
      const r = await appel(methode, chemin);
      assert.equal(r.status, 405, `${methode} ${chemin} : une page existante ne doit jamais rendre 404`);
      assert.equal(r.headers.get("allow"), "GET, HEAD");
    }
  });
}

test("un chemin INCONNU rend bien 404 pour tout verbe : le 405 ne doit pas déborder", async () => {
  for (const methode of ["GET", "HEAD", "PUT", "DELETE", "PATCH", "OPTIONS", "POST"]) {
    const r = await appel(methode, "/nexiste-pas-98765");
    assert.equal(r.status, 404, `${methode} sur un chemin inconnu doit rester 404, pas 405`);
    assert.equal(r.headers.get("allow"), null);
  }
});
