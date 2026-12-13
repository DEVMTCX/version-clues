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
// Les formes en MAJUSCULES et en casse mixte sont là à dessein : RFC 9110 §8.3.1 rend le type et
// le sous-type INSENSIBLES À LA CASSE. Sans normalisation, `APPLICATION/JSON` — parfaitement légal —
// restait refusé 406, et la promesse « on élargit quelle que soit l'écriture » dépassait le code.
const ACCEPTES = [null, "*/*", "application/json", "application/*", "*/*;q=0.8",
                  "application/json, text/event-stream", "text/event-stream, application/json",
                  "application/json;q=0.9, */*;q=0.1",
                  "APPLICATION/JSON", "Application/Json", "APPLICATION/*",
                  "TEXT/EVENT-STREAM, APPLICATION/JSON", "Application/JSON, Text/Event-Stream"];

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

// ──────────────────────────────────────────────────────────────────────────────────────────────
// Ajouts du 2026-12-13, après une passe adverse : le test « DÉCISION — aucun en-tête CORS » ne
// tenait PAS la contrepartie que le bloc normatif de src/index.js lui confie. Ce bloc assume de ne
// PAS valider `Origin` (un MUST de la spec MCP) et charge ce test d'épingler l'absence de CORS dans
// le temps — or il n'épinglait que le POST. Le PRÉ-VOL `OPTIONS`, qui est la vraie barrière du
// navigateur, n'était couvert nulle part : un futur `access-control-allow-origin` sur le pré-vol
// serait passé avec une suite verte.
// ──────────────────────────────────────────────────────────────────────────────────────────────

const ORIGINE_TIERCE = "https://evil.example.com";

for (const chemin of MCP) {
  test(`DÉCISION — le PRÉ-VOL OPTIONS ${chemin} ne sert AUCUN en-tête CORS`, async () => {
    const r = await handler.fetch(new Request("https://version-clues.vercel.app" + chemin, {
      method: "OPTIONS",
      headers: { origin: ORIGINE_TIERCE, "access-control-request-method": "POST",
                 "access-control-request-headers": "content-type" },
    }));
    const cors = [...r.headers.keys()].filter((k) => k.startsWith("access-control-"));
    assert.deepEqual(cors, [], `le pré-vol ne doit rien concéder : ${cors.join(", ")}`);
    assert.equal(r.headers.get("access-control-allow-origin"), null);
    // Et le garde-fou public reste intact : jamais 401/403 sur un endpoint sans authentification.
    assert.ok(![401, 403].includes(r.status), `statut interdit par le garde-fou : ${r.status}`);
  });
}

test("DÉCISION — un POST avec Origin tierce ne déclenche aucun en-tête CORS ni aucun cookie", async () => {
  const r = await handler.fetch(new Request("https://version-clues.vercel.app/mcp", {
    method: "POST", body: CORPS,
    headers: { "content-type": "application/json", accept: "*/*", origin: ORIGINE_TIERCE },
  }));
  assert.equal(r.status, 200, "le garde-fou : joignable sans authentification, même avec Origin tierce");
  assert.deepEqual([...r.headers.keys()].filter((k) => k.startsWith("access-control-")), []);
  assert.equal(r.headers.get("set-cookie"), null, "aucune autorité ambiante : jamais de cookie");
});

test("l'élargissement reste un ÉLARGISSEMENT : un client qui refuse vraiment le JSON garde son 406", async () => {
  for (const refus of ["text/html", "TEXT/HTML", "text/html, application/xhtml+xml", "image/png"]) {
    const r = await poste("/mcp", refus);
    assert.equal(r.status, 406, `accept=${refus} doit rester refusé, à dessein`);
  }
});

// ──────────────────────────────────────────────────────────────────────────────────────────────
// Ajout du 2026-12-13 — REFUS EXPLICITE (q=0). Relevé deux fois indépendamment : par la passe
// adverse interne et par la revue automatique de la PR #3. RFC 9110 §12.5.1 : « a qvalue of 0 means
// "not acceptable" ». Ce serveur n'a qu'UNE représentation ; un client qui écrit
// `application/json;q=0, */*;q=1` demande « tout sauf du JSON », et la réponse honnête est 406.
// L'élargissement ne doit JAMAIS passer par-dessus un refus que le client a écrit exprès — c'est la
// différence entre « interpréter un silence » (§12.5, permis) et « contredire une consigne » (§12.5.1).
// ──────────────────────────────────────────────────────────────────────────────────────────────

const REFUS_EXPLICITES = ["application/json;q=0", "application/json;q=0, */*;q=1",
  "APPLICATION/JSON;Q=0", "application/json;q=0.0, */*", "*/*;q=0", "application/*;q=0",
  "application/json;q=0.000"];

for (const accept of REFUS_EXPLICITES) {
  test(`un refus EXPLICITE garde son 406 : accept=${accept}`, async () => {
    const r = await poste("/mcp", accept);
    assert.equal(r.status, 406, "l'élargissement ne doit pas contredire un q=0 écrit par le client");
  });
}

// La précédence de §12.5.1 : la plage la PLUS SPÉCIFIQUE l'emporte, pas la première rencontrée.
const PRECEDENCE = [["*/*;q=0, application/json", 200], ["application/json, */*;q=0", 200],
  ["*/*;q=0, application/*;q=1", 200], ["application/*;q=0, application/json;q=1", 200],
  ["application/json;q=0.1", 200], ["application/json;q=abc", 200]];

for (const [accept, attendu] of PRECEDENCE) {
  test(`précédence des plages : accept=${accept} rend ${attendu}`, async () => {
    const r = await poste("/mcp", accept);
    assert.equal(r.status, attendu);
  });
}

test("aucune écriture de l'Accept, refus compris, ne produit 401, 403 ni www-authenticate", async () => {
  for (const accept of [...ACCEPTES, ...REFUS_EXPLICITES, "text/html", "garbage", "application/jsonp"]) {
    const r = await poste("/mcp", accept);
    assert.ok(![401, 403].includes(r.status), `garde-fou violé par accept=${accept} : ${r.status}`);
    assert.equal(r.headers.get("www-authenticate"), null);
  }
});

// ──────────────────────────────────────────────────────────────────────────────────────────────
// Ajout du 2026-12-13 — q HORS BORNE. Défaut mesuré en production le même jour, sur
// https://version-clues.vercel.app/mcp (POST, corps `tools/list`) :
//
//   accept: */*;q=-1                -> 406   ← INCOHÉRENT
//   accept: application/json;q=1.5  -> 200
//   accept: application/json;q=2    -> 200
//   accept: application/json;q=abc  -> 200
//   accept: */*;q=0                 -> 406   (correct : un refus que le client a écrit)
//
// RÈGLE ÉPINGLÉE ICI — écrite d'après la spec, PAS d'après l'observé : un q ne vaut comme consigne
// que s'il est LISIBLE **et** DANS LA PLAGE [0,1]. Hors de là, c'est un construct invalide sur lequel
// le client n'a exprimé aucune préférence lisible, et §2.4 permet d'en récupérer l'élément utilisable
// que §12.4.2 désigne : le poids par défaut, 1. Donc NON-REFUS.
// Les quatre en-têtes ci-dessus sont malformés au même titre (RFC 9110 §12.4.2 :
// `qvalue = ( "0" [ "." 0*3DIGIT ] ) / ( "1" [ "." 0*3("0") ] )` — après « 1. », des ZÉROS seulement).
// Ils doivent donc recevoir le MÊME verdict. Avant correctif, un seul des quatre était puni, et du
// plus sévère des verdicts.
//
// ⚠️ Ce qui DISCRIMINE réellement le défaut, c'est le q NÉGATIF : `1.5` et `2` rendaient déjà 200
// avant le correctif (1.5 > 0 et 2 > 0), donc les tester seuls ne prouverait RIEN. Vérifié par
// mutation : sans la borne, les cas négatifs ci-dessous tombent.
// ──────────────────────────────────────────────────────────────────────────────────────────────

const Q_HORS_BORNE = ["application/json;q=-1", "*/*;q=-1", "application/*;q=-1",
  "application/json;q=-0.5", "*/*;q=-0.001", "application/json;q=-2, */*;q=0",
  "application/json;q=1.5", "application/json;q=2", "application/json;q=99", "*/*;q=1.5"];

for (const accept of Q_HORS_BORNE) {
  test(`un q HORS BORNE n'est pas une consigne, donc pas un refus : accept=${accept} rend 200`, async () => {
    const r = await poste("/mcp", accept);
    assert.equal(r.status, 200,
      "un q hors de [0,1] est malformé au même titre que `q=abc` : il ne peut pas valoir refus");
    assert.ok((await r.text()).includes("version-clues"), "le protocole MCP doit bien être servi");
  });
}

test("un q hors borne et un q illisible reçoivent EXACTEMENT le même verdict", async () => {
  // La règle ne dit pas « 200 » par hasard : elle dit « même défaut, même traitement ». On compare
  // donc les deux familles entre elles, plage par plage, au lieu de figer un nombre des deux côtés.
  for (const plage of ["application/json", "application/*", "*/*"]) {
    const illisible = await poste("/mcp", `${plage};q=abc`);
    for (const horsBorne of [`${plage};q=-1`, `${plage};q=1.5`, `${plage};q=2`]) {
      const r = await poste("/mcp", horsBorne);
      assert.equal(r.status, illisible.status,
        `« ${horsBorne} » et « ${plage};q=abc » sont malformés pareillement : verdicts divergents`);
    }
  }
});

// La contrepartie, sans laquelle le correctif ci-dessus serait un affaiblissement : borner le q ne
// doit RIEN concéder sur le refus que le client écrit vraiment. §12.4.3 : « By sending
// Accept: */*;q=0, clients can explicitly request a 406 (Not Acceptable) response ».
const REFUS_QUI_DOIT_SURVIVRE = ["application/json;q=0", "*/*;q=0", "application/*;q=0",
  "application/json;q=0.0", "application/json;q=0.000",
  "application/json;q=0, */*;q=-1",   // le refus est sur la plage la PLUS SPÉCIFIQUE : il l'emporte
  "application/json;q=0, */*;q=1.5"]; // idem — un q malformé plus bas ne rachète pas le refus

for (const accept of REFUS_QUI_DOIT_SURVIVRE) {
  test(`borner le q ne dissout pas un refus LISIBLE : accept=${accept} garde son 406`, async () => {
    const r = await poste("/mcp", accept);
    assert.equal(r.status, 406, "un q=0 lisible reste un refus écrit exprès, même borne en place");
  });
}

test("GARDE-FOU — un q hors borne ne produit jamais 401, 403 ni www-authenticate", async () => {
  for (const chemin of MCP) {
    for (const accept of [...Q_HORS_BORNE, ...REFUS_QUI_DOIT_SURVIVRE]) {
      const r = await poste(chemin, accept);
      assert.ok(![401, 403].includes(r.status), `garde-fou violé par accept=${accept} : ${r.status}`);
      assert.equal(r.headers.get("www-authenticate"), null);
    }
  }
});

// ──────────────────────────────────────────────────────────────────────────────────────────────
// Ajout du 2026-12-13, SECONDE passe — deux défauts que la première correction avait laissés, et
// qu'une passe adverse a trouvés alors que la suite était à 238/238 verte.
//
// (1) LA BORNE NUMÉRIQUE NE SUFFISAIT PAS. `Number.parseFloat` est un analyseur de PRÉFIXE, et en
//     IEEE-754 `-0 >= 0` vaut `true`. Un test `q >= 0 && q <= 1` laissait donc passer `-0`, `-0.0` et
//     `0abc`, que `qv > 0` condamnait ensuite. Trois valeurs malformées restaient punies d'un 406 :
//     la première passe n'avait fermé QU'UN cas sur quatre, alors que son commit disait l'inverse.
//     C'est la grammaire de §12.4.2 qui tranche, pas une borne.
// (2) LE REFUS ÉTAIT ESCAMOTÉ SUR LA MOITIÉ DE L'ESPACE D'ENTRÉE. `acceptSatisfaitLeSdk` ne fait
//     qu'un test de sous-chaînes et était consulté EN PREMIER : « application/json;q=0,
//     text/event-stream » le satisfaisait, sortait intact, et le SDK rendait 200. Le fait qui
//     tranche : la MÊME requête à la casse près recevait deux verdicts opposés.
// ──────────────────────────────────────────────────────────────────────────────────────────────

// Hors grammaire §12.4.2 — `qvalue = ( "0" [ "." 0*3DIGIT ] ) / ( "1" [ "." 0*3("0") ] )`.
// Aucune de ces écritures n'est une consigne lisible, donc aucune ne peut valoir refus.
const Q_MALFORME = ["application/json;q=-0", "application/json;q=-0.0", "application/json;q=-0.000",
  "*/*;q=-0", "application/*;q=-0", "application/json;q=0abc", "application/json;q=+0",
  "application/json;q=0e0", "application/json;q=.0", "application/json;q=00",
  "application/json;q= 0", "*/*;q=0abc"];

for (const accept of Q_MALFORME) {
  test(`hors grammaire §12.4.2, donc pas un refus : accept=${accept} rend 200`, async () => {
    const r = await poste("/mcp", accept);
    assert.equal(r.status, 200,
      "une borne numérique laissait passer -0 (car -0 >= 0 est vrai) et 0abc (parseFloat lit un " +
      "préfixe) : seule la grammaire sépare une consigne d'un construct invalide");
  });
}

test("toutes les écritures malformées reçoivent le MÊME verdict, sans exception", async () => {
  // La règle n'est pas « 200 » : c'est « même défaut, même traitement ». On compare donc les
  // écritures entre elles plutôt que de figer un nombre, pour que le test survive à un changement
  // délibéré de politique tout en interdisant une politique INCOHÉRENTE.
  const reference = (await poste("/mcp", "application/json;q=abc")).status;
  for (const accept of Q_MALFORME) {
    assert.equal((await poste("/mcp", accept)).status, reference,
      `« ${accept} » et « application/json;q=abc » sont malformées pareillement : verdicts divergents`);
  }
});

// La contrepartie : borner ne doit RIEN concéder sur un refus que le client écrit lisiblement.
// `q=0.0000` sort de la grammaire (quatre décimales) et reste pourtant un refus — choix DÉLIBÉRÉ,
// documenté dans src/index.js : la grammaire sert à distinguer le lisible de l'illisible, pas à
// compter les décimales.
for (const accept of ["application/json;q=0", "application/json;q=0.0", "application/json;q=0.000",
  "application/json;q=0.0000", "*/*;q=0", "application/*;q=0"]) {
  test(`un refus LISIBLE garde son 406 : accept=${accept}`, async () => {
    assert.equal((await poste("/mcp", accept)).status, 406);
  });
}

// Le court-circuit du SDK ne doit plus soustraire un refus au contrôle du q.
const REFUS_QUE_LE_SDK_ACCEPTERAIT = [
  "application/json;q=0, text/event-stream",
  "text/event-stream, application/json;q=0",
  "application/json;q=0.000, text/event-stream",
  "application/json;q=0, text/event-stream;q=1",
];

for (const accept of REFUS_QUE_LE_SDK_ACCEPTERAIT) {
  test(`un refus écrit est honoré MÊME quand le SDK accepterait l'en-tête tel quel : ${accept}`, async () => {
    const r = await poste("/mcp", accept);
    assert.equal(r.status, 406,
      "`acceptSatisfaitLeSdk` ne lit pas le q : consulté en premier, il laissait passer ce refus");
    // Le garde-fou reste entier : 406 n'est pas un défi d'authentification.
    assert.equal(r.headers.get("www-authenticate"), null);
    assert.notEqual(r.status, 401);
    assert.notEqual(r.status, 403);
  });
}

test("la casse ne change JAMAIS le verdict d'un refus (RFC 9110 §8.3.1)", async () => {
  // C'est le fait qui a tranché le constat : la même requête recevait 200 en minuscules et 406 en
  // majuscules, ce qui défaisait la normalisation de casse appliquée au nom de §8.3.1.
  for (const accept of [...REFUS_QUE_LE_SDK_ACCEPTERAIT, "application/json;q=0", "*/*;q=0"]) {
    const bas = await poste("/mcp", accept.toLowerCase());
    const haut = await poste("/mcp", accept.toUpperCase());
    assert.equal(bas.status, haut.status,
      `« ${accept} » : verdict dépendant de la capitalisation (${bas.status} vs ${haut.status})`);
  }
});

test("un client légitime n'est jamais touché par ces règles", async () => {
  // Non-vacuité : les deux en-têtes que ChatGPT et Claude envoient réellement doivent passer, sinon
  // tout ce qui précède pourrait être satisfait par un serveur qui refuse tout le monde.
  for (const accept of ["application/json, text/event-stream", "text/event-stream, application/json",
    "APPLICATION/JSON, TEXT/EVENT-STREAM", null, "*/*"]) {
    const r = await poste("/mcp", accept);
    assert.equal(r.status, 200, `un client légitime (accept=${accept}) doit être servi`);
  }
});
