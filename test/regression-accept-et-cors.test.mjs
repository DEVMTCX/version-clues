import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../src/index.js";

// Vaccin de non-régression du défaut PRÉEXISTANT mesuré en production le 2026-12-13 :
//
//   POST /mcp  accept absent              -> 406
//   POST /mcp  accept: */*                -> 406   (le défaut de curl et de bien des bibliothèques)
//   POST /mcp  accept: application/json   -> 406
//   POST /mcp  accept: application/json, text/event-stream -> 200
//
// Cause : le SDK exige LITTÉRALEMENT les deux types de média (comparaison de sous-chaîne), un
// contrôle générique pensé pour le mode SSE. Or ce transport tourne en mode JSON
// (`enableJsonResponse: true`) : vérifié dans le SDK, toute réponse à un POST sort en
// `application/json` et ce serveur n'émet JAMAIS de `text/event-stream`. Exiger du client qu'il
// accepte le SSE n'avait donc aucun sens, et refusait 406 des clients parfaitement valides sur un
// endpoint qui doit rester joignable SANS authentification.
// RFC 9110 §12.5.1 : une requête sans `Accept` équivaut à `Accept: */*`.
//
// Le correctif ÉLARGIT l'en-tête, jamais il ne le restreint, et ne touche pas une requête dont
// l'`Accept` satisfait déjà le SDK.

const MCP = ["/mcp", "/mcp/", "/api/mcp", "/api/mcp/"];
const CORPS = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });

const poste = (chemin, accept) => {
  const headers = { "content-type": "application/json" };
  if (accept !== null) headers.accept = accept;
  return handler.fetch(new Request("https://version-clues.vercel.app" + chemin, {
    method: "POST", headers, body: CORPS,
  }));
};

// `null` = aucun en-tête Accept du tout.
const ACCEPTES = [null, "*/*", "application/json", "application/*", "*/*;q=0.8",
                  "application/json, text/event-stream", "text/event-stream, application/json",
                  "application/json;q=0.9, */*;q=0.1"];

for (const chemin of MCP) {
  for (const accept of ACCEPTES) {
    test(`POST ${chemin} avec accept=${accept === null ? "(absent)" : accept} rend 200`, async () => {
      const r = await poste(chemin, accept);
      assert.equal(r.status, 200, "un client qui accepte le JSON ne doit plus recevoir 406");
      assert.ok((await r.text()).includes("version-clues"), "le protocole MCP doit bien être servi");
    });
  }

  test(`POST ${chemin} : un client qui refuse vraiment le JSON reste refusé`, async () => {
    const r = await poste(chemin, "text/html");
    assert.equal(r.status, 406, "on élargit l'Accept, on ne le fabrique pas : text/html seul reste 406");
  });
}

test("un Accept déjà conforme n'est pas touché : réponse identique à l'octet près", async () => {
  const [a, b] = [await poste("/mcp", "application/json, text/event-stream"), await poste("/mcp", "*/*")];
  const [ta, tb] = [await a.text(), await b.text()];
  assert.equal(a.status, b.status);
  assert.equal(ta, tb, "élargir l'Accept ne doit rien changer à la réponse servie");
  assert.equal(a.headers.get("content-type"), b.headers.get("content-type"));
});

test("le CORPS survit à la reconstruction de la requête : un vrai outil répond juste", async () => {
  const r = await handler.fetch(new Request("https://version-clues.vercel.app/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "*/*" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "diff_lines",
      arguments: { before: "a\nb", after: "a\nc" } } }),
  }));
  assert.equal(r.status, 200);
  const texte = await r.text();
  assert.ok(texte.includes("\"id\":7"), "l'identifiant JSON-RPC du corps d'origine doit revenir");
  assert.ok(texte.includes("counts_complete"), "le corps a bien été transmis au bon outil");
});

// ── GARDE-FOU INVIOLABLE : aucune combinaison verbe × Accept ne doit produire un refus
// d'authentification. 406 est un refus de NÉGOCIATION de contenu, pas un défi : il est admis.
test("GARDE-FOU — aucune combinaison ne produit 401, 403 ni www-authenticate", async () => {
  for (const chemin of MCP) {
    for (const accept of [...ACCEPTES, "text/html", "", "garbage"]) {
      const r = await poste(chemin, accept);
      assert.ok(![401, 403].includes(r.status), `accept=${accept} a rendu ${r.status} sur ${chemin}`);
      assert.equal(r.headers.get("www-authenticate"), null);
    }
  }
});

// ── DÉCISION ÉPINGLÉE : aucun en-tête CORS n'est émis, VOLONTAIREMENT.
// C'est ce qui neutralise l'absence de validation de l'en-tête `Origin` (que la spec MCP 2025-06-18
// pose en MUST, mais dont le seul mécanisme du SDK répond 403 — interdit par le garde-fou) : sans
// `access-control-allow-origin`, aucune page tierce ne peut LIRE la réponse, donc la reliaison DNS
// n'aboutit pas. Ajouter CORS ouvrirait l'exposition que l'absence de validation d'`Origin` ne
// saurait pas défendre. Ce test échoue si quelqu'un ajoute CORS sans traiter d'abord `Origin`.
test("DÉCISION — aucun en-tête CORS n'est servi, même avec un Origin de navigateur", async () => {
  for (const chemin of MCP) {
    const r = await handler.fetch(new Request("https://version-clues.vercel.app" + chemin, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "*/*", origin: "https://exemple-tiers.test" },
      body: CORPS,
    }));
    for (const cle of ["access-control-allow-origin", "access-control-allow-credentials",
                       "access-control-allow-methods", "access-control-allow-headers"]) {
      assert.equal(r.headers.get(cle), null,
        `« ${cle} » est apparu : lire la note « DEUX ÉCARTS ASSUMÉS » de src/index.js avant d'ajouter CORS`);
    }
    assert.equal(r.status, 200, "un Origin tiers ne doit PAS faire refuser la requête côté serveur");
  }
});
