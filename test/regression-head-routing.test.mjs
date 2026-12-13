import { test } from "node:test";
import assert from "node:assert/strict";
import handler, { CHEMINS_PUBLICS } from "../src/index.js";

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

// ──────────────────────────────────────────────────────────────────────────────────────────────
// Ajout du 2026-12-13 — LA PARESSE DE `routePublique` N'ÉTAIT ÉPINGLÉE QU'À MOITIÉ.
//
// Le commit b92d5af a rendu la construction des pages paresseuse : `routePublique(pathname,
// construire)`, avec `construire=false` sur la branche 405, pour ne pas fabriquer une Response qu'on
// jette. La source en tire une promesse explicite : « L'ensemble servi en GET et l'ensemble qui rend
// 405 sont par construction identiques […] aucune page ne peut se déclarer absente d'un côté et
// présente de l'autre. »
//
// MESURÉ PAR MUTATION, suite complète à 213 tests, le 2026-12-13 :
//   • `construire=true` inconditionnel ......................... 0 échec  (et c'est NORMAL : la
//       paresse est une propriété de COÛT, pas de comportement — aucun test honnête ne peut la voir)
//   • `routePublique` rendant `null` quand `construire=false` ... 9 échecs (déjà couvert, ci-dessus)
//   • la branche 405 REDUPLIQUANT la liste des chemins .......... 0 échec  ← LE TROU
//
// Ce troisième cas est précisément la dérive contre laquelle la source met en garde, et il est
// parfaitement OBSERVABLE : en redéclarant la liste sans les barres obliques finales, on obtenait
// `GET /privacy/` → 200 alors que `PUT /privacy/` → 404, c'est-à-dire la page déclarée dans la fiche
// OpenAI qui se dit absente dès qu'on la sonde autrement qu'en GET. La suite restait verte, parce que
// la liste `ROUTES` ci-dessus ne contient aucune variante à barre oblique finale.
//
// Le test ci-dessous épingle la RÈGLE, pas un instantané : il DÉDUIT l'ensemble servi en GET, puis
// exige que l'ensemble qui rend 405 lui soit égal.
//
// ⚠️ CORRIGÉ le 2026-12-13, le même jour que son écriture. La première version recopiait sa propre
// liste `CANDIDATS`, et son commentaire promettait faussement qu'« ajouter une page demain n'a rien à
// mettre à jour ici ». C'était faux : une page hors de cette liste lui était INVISIBLE. Mesuré par
// mutation — une page servie par un retour anticipé dans la branche GET donnait
//     GET /support 200 (allow absent) · PUT /support 404 · pendant que PUT /privacy donnait 405
// c'est-à-dire mot pour mot le défaut de production visé, avec une suite à 238/238 VERTE.
// La liste vient désormais de `CHEMINS_PUBLICS`, exportée par la source : le test ne peut plus
// diverger du code, et la promesse du commentaire est enfin vraie.
// ──────────────────────────────────────────────────────────────────────────────────────────────

// Quasi-manqués voisins : sans eux, l'égalité d'ensembles serait facile à satisfaire.
// Les endpoints MCP sont exclus à dessein — ils ont leur propre 405, avec `allow: POST` (voir plus haut).
const QUASI_MANQUES = ["/index.html/", "/privacy//", "/Privacy", "/terms.html", "/icon.png/",
  "/favicon.ico/", "/demo.gif/", "/health/", "/healthz",
  "/.well-known/openai-apps-challenge/", "/.well-known/oauth-authorization-server",
  "/nexiste-pas-98765"];

// DÉRIVÉE de la source, jamais recopiée : c'est tout l'objet de la correction ci-dessus.
const CANDIDATS = [...CHEMINS_PUBLICS, ...QUASI_MANQUES];

// Pages que la fiche publique DÉCLARE : elles doivent être servies, sinon le test ci-dessous
// passerait aussi avec deux ensembles VIDES — un piège de non-vacuité, pas une subtilité théorique :
// la mutation « routePublique rend toujours null » rendrait les deux côtés vides et muets.
const DECLAREES = ["/", "/privacy", "/terms"];

for (const methode of ["PUT", "DELETE", "PATCH", "OPTIONS", "POST"]) {
  test(`l'ensemble des chemins qui rendent 405 en ${methode} est EXACTEMENT celui servi en GET`, async () => {
    const servisEnGet = [];
    const rendent405 = [];
    for (const chemin of CANDIDATS) {
      if ((await appel("GET", chemin)).status !== 404) servisEnGet.push(chemin);
      const r = await appel(methode, chemin);
      if (r.status === 405) {
        rendent405.push(chemin);
        // RFC 9110 §15.5.6 : « The origin server MUST generate an Allow header field in a 405 response ».
        assert.equal(r.headers.get("allow"), "GET, HEAD", `${methode} ${chemin} : \`Allow\` faux ou absent`);
      } else {
        assert.equal(r.headers.get("allow"), null, `${methode} ${chemin} : \`Allow\` sur une non-405`);
      }
    }
    for (const chemin of DECLAREES) {
      assert.ok(servisEnGet.includes(chemin),
        `non-vacuité : « ${chemin} » doit être servi en GET, sinon ce test ne compare que du vide`);
    }
    assert.deepEqual(rendent405, servisEnGet,
      "une page ne peut pas être présente en GET et absente pour un autre verbe : les deux branches " +
      "doivent interroger la MÊME source de vérité, jamais deux listes recopiées");
  });
}

// L'égalité d'ensembles ci-dessus tient encore si quelqu'un fait disparaître `/privacy/` des DEUX
// côtés à la fois. Or la source documente une asymétrie VOULUE : la barre oblique finale est admise
// sur les DOCUMENTS (c'est l'usage), refusée sur les FICHIERS et l'API (elle n'y veut rien dire).
// Ce test-ci épingle cette intention-là, que la symétrie seule ne protège pas.
test("barre oblique finale : admise sur les documents, refusée sur les fichiers et l'API", async () => {
  for (const chemin of ["/privacy/", "/terms/"]) {
    assert.equal((await appel("GET", chemin)).status, 200, `« ${chemin} » doit rester servi : c'est l'usage`);
    assert.equal((await appel("PUT", chemin)).status, 405, `« ${chemin} » existe : jamais 404 sur un autre verbe`);
  }
  for (const chemin of ["/icon.png/", "/favicon.ico/", "/demo.gif/", "/health/", "/index.html/",
                        "/.well-known/openai-apps-challenge/"]) {
    assert.equal((await appel("GET", chemin)).status, 404, `« ${chemin} » ne veut rien dire : 404 voulu`);
    assert.equal((await appel("PUT", chemin)).status, 404, `« ${chemin} » n'existe pas : 404 des deux côtés`);
  }
});

// ──────────────────────────────────────────────────────────────────────────────────────────────
// GARDE STRUCTURELLE — et il faut dire franchement pourquoi elle lit la SOURCE au lieu de sonder.
//
// Mesuré le 2026-12-13 : l'égalité d'ensembles ci-dessus, même avec `CANDIDATS` dérivée de
// `CHEMINS_PUBLICS`, NE DÉTECTE PAS une page servie par un retour anticipé dans la branche GET —
//     if (request.method === "GET" || request.method === "HEAD") {
//       if (pathname === "/support") return secure(html("<h1>Support</h1>"), { csp: true });
//                        ↑ sert 200, mais PUT /support rend 404 sans `Allow`
// — parce qu'un tel chemin n'est dans AUCUNE énumération. Suite verte : 263/263. Exporter la liste
// n'y change rien : la correction d'abord appliquée ce jour-là ne fermait pas ce trou, et le
// commentaire qui l'annonçait était faux. C'est consigné ici plutôt que corrigé en silence.
//
// L'espace des chemins est infini : AUCUN test en boîte noire ne peut clore cette classe. L'invariant
// n'est pas comportemental, il est STRUCTUREL — la branche GET ne doit servir QUE par `routePublique`,
// puisque c'est cette même fonction que la branche 405 interroge. On épingle donc la structure, en
// assumant que ce test casse si quelqu'un réécrit le gestionnaire : c'est exactement ce qu'on veut,
// il faudra alors re-prouver l'invariant à la main.
test("la branche GET ne sert AUCUN chemin hors de routePublique (garde structurelle)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");

  const debut = src.indexOf('if (request.method === "GET" || request.method === "HEAD") {');
  assert.notEqual(debut, -1,
    "la branche GET/HEAD a été réécrite : re-prouver l'invariant à la main avant d'adapter ce test");
  const appel = src.indexOf("routePublique(pathname)", debut);
  assert.notEqual(appel, -1, "la branche GET n'interroge plus routePublique");

  const avant = src.slice(debut, appel);
  assert.ok(!/\breturn\b/.test(avant),
    "un retour anticipé dans la branche GET sert un chemin que la branche 405 ignore : " +
    "il rendrait 200 en GET et 404 sans `Allow` pour tout autre verbe, sans qu'aucun test ne bronche");

  // Non-vacuité : sans cela, l'assertion passerait aussi si `debut` et `appel` étaient adjacents
  // pour une raison étrangère à l'invariant.
  assert.ok(avant.length > 0 && avant.includes("GET"),
    "non-vacuité : la tranche analysée doit bien être la branche GET");
});
