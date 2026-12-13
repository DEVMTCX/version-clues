import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// ──────────────────────────────────────────────────────────────────────────────────────────────
// Vaccin du 2026-12-13 — LE DOCUMENT DU DÉPÔT NE DOIT PAS DÉRIVER DE LA PAGE SERVIE.
//
// Défaut constaté : la page `/privacy` LIVE énonçait la rétention (« usage events are kept for at
// most 30 days — a nightly automated job deletes every event older than 30 days »), exigée par le
// portail, pendant que les DEUX copies de PRIVACY.md la TAISAIENT. Un réviseur qui lit le dépôt au
// lieu du site n'y trouvait rien sur la durée de conservation.
//
// PRIVACY.md n'est jamais lu par src/ (la page vient de PRIVACY_HTML, src/index.js:42) : le corriger
// n'exige donc aucun déploiement. C'est précisément ce qui rend la dérive facile et silencieuse —
// rien ne casse quand les deux divergent. D'où ce test.
//
// ⚠️ Ce qu'il n'est PAS : une comparaison mot à mot des deux documents entiers. Ils ont des
// publics différents (une page HTML, un fichier Markdown) et doivent pouvoir diverger en forme.
// On épingle les AFFIRMATIONS matérielles, celles dont la fausseté ou l'absence se paie au portail.
// ──────────────────────────────────────────────────────────────────────────────────────────────

const lire = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const PAGE = lire("../src/data/pages.js");
const COPIES = ["../PRIVACY.md", "../directory/version-clues/PRIVACY.md"];

// Chaque affirmation est adossée à la ligne de code qui la rend vraie, pour qu'un lecteur futur
// sache quoi re-vérifier si elle change.
const AFFIRMATIONS = [
  { quoi: "la rétention de 30 jours",
    motif: /at most 30 days/i,
    preuve: "purge nocturne du service MTCX Usage ; exigée sur /privacy par le portail" },
  { quoi: "l'exclusion des arguments et des résultats d'outil",
    motif: /arguments[^.]*(results|outputs)[^.]*(excluded|excludes)|excludes tool arguments/i,
    preuve: "src/usage_emit.js construit l'événement sans corps ni arguments" },
  { quoi: "le respect de Global Privacy Control / Do Not Track",
    motif: /sec-gpc|global privacy control/i,
    preuve: "src/usage_emit.js:55 — sort avant émission si sec-gpc ou dnt vaut 1" },
];

for (const { quoi, motif, preuve } of AFFIRMATIONS) {
  test(`la page servie et PRIVACY.md affirment toutes deux ${quoi}`, () => {
    assert.ok(motif.test(PAGE), `la page servie a PERDU ${quoi} (${preuve})`);
    for (const c of COPIES) {
      assert.ok(motif.test(lire(c)), `${c} ne porte pas ${quoi} alors que la page servie l'affirme`);
    }
  });
}

test("les deux copies de PRIVACY.md ne divergent pas l'une de l'autre", () => {
  // Le paquet déposé embarque `directory/version-clues/PRIVACY.md` : une divergence entre les deux
  // ferait lire au réviseur un texte différent de celui du dépôt.
  assert.equal(lire(COPIES[0]), lire(COPIES[1]),
    "les deux PRIVACY.md doivent rester identiques — c'est la copie du paquet qui part au portail");
});

test("PRIVACY.md n'est toujours pas servi par le serveur (sinon ce test change de nature)", async () => {
  // Non-vacuité du raisonnement ci-dessus : si un jour src/ lisait PRIVACY.md, le corriger
  // exigerait un déploiement, et ce vaccin devrait être repensé.
  const src = ["../src/index.js", "../src/server.js", "../src/tools.js", "../src/usage_emit.js"]
    .map(lire).join("\n");
  assert.ok(!/PRIVACY\.md/.test(src),
    "src/ lit désormais PRIVACY.md : corriger ce fichier exige un déploiement, revoir ce vaccin");
});
