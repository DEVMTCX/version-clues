import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Contrôler les engagements communs à la page publique et aux deux notices.

const lire = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const PAGE = lire("../src/data/pages.js");
const COPIES = ["../PRIVACY.md", "../directory/version-clues/PRIVACY.md"];

test("la page et les notices décrivent le traitement actuel des données", () => {
  for (const contenu of [PAGE, ...COPIES.map(lire)]) {
    assert.match(contenu, /discards tool arguments and results at the end of the request/i);
    assert.match(contenu, /Vercel processes technical request logs/i);
    assert.doesNotMatch(contenu, /MTCX Usage|optional usage measurement|usage events are kept/i);
  }
});

test("les deux copies de PRIVACY.md ne divergent pas l'une de l'autre", () => {
  // Le paquet déposé embarque `directory/version-clues/PRIVACY.md` : une divergence entre les deux
  // ferait lire au réviseur un texte différent de celui du dépôt.
  assert.equal(lire(COPIES[0]), lire(COPIES[1]),
    "les deux PRIVACY.md doivent rester identiques — c'est la copie du paquet qui part au portail");
});

test("PRIVACY.md n'est toujours pas servi par le serveur (sinon ce test change de nature)", async () => {
  // Non-vacuité du raisonnement ci-dessus : si un jour src/ lisait PRIVACY.md, le corriger
  // exigerait un déploiement, et ce vaccin devrait être repensé.
  const src = ["../src/index.js", "../src/server.js", "../src/tools.js"]
    .map(lire).join("\n");
  assert.ok(!/PRIVACY\.md/.test(src),
    "src/ lit désormais PRIVACY.md : corriger ce fichier exige un déploiement, revoir ce vaccin");
});
