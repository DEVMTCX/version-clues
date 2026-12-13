import { test } from "node:test";
import assert from "node:assert/strict";
import { evidencePlan } from "../src/tools.js";

// Vaccin de non-régression du défaut reproduit en production le 2026-12-13.
//
// `yesNo()` n'acceptait que les littéraux minuscules exacts. Toute autre écriture — « Yes »,
// « true », 1, « yes » avec une espace — était jetée EN SILENCE. L'observation disparaissait
// alors du jeu de données, l'hypothèse que cette observation contredit survivait, et le plan
// se déclarait terminé : `done: true`, « no further evidence is needed », `status: OK`,
// aucun drapeau. L'outil répondait donc à la question phare du connecteur que la seule
// explication exclue par la preuve de l'utilisateur était la bonne, et qu'il pouvait
// s'arrêter de chercher. La fiche publique promet « fabricates nothing » et « say plainly
// when the evidence does not decide ».
//
// Deux exigences, et la seconde est la vraie protection :
//   1. lire les formes usuelles (casse, espaces, booléens, 1/0) ;
//   2. ne JAMAIS écarter en silence ce qui reste illisible — le signaler et refuser de conclure.

const HYP = [{ id: "cache stale", expects: { deployed: "no" } }];

// La seule explication proposée suppose deployed=non ; on a observé deployed=oui.
// Elle DOIT être éliminée, quelle que soit l'écriture du oui/non.
const ECRITURES = [
  ["minuscules", "no", "yes"],
  ["Majuscules", "No", "Yes"],
  ["MAJUSCULES", "NO", "YES"],
  ["true/false", "false", "true"],
  ["nombres", 0, 1],
  ["booléens", false, true],
  ["espaces superflus", " no ", " yes "],
  ["français", "non", "oui"],
];

for (const [nom, attendu, observe] of ECRITURES) {
  test(`evidence_plan élimine l'hypothèse contredite — écriture « ${nom} »`, () => {
    const r = evidencePlan({
      hypotheses: [{ id: "cache stale", expects: { deployed: attendu } }],
      known: { deployed: observe },
    });
    assert.deepEqual(r.possible, [], "l'hypothèse que la preuve contredit ne doit pas survivre");
    assert.equal(r.eliminated.length, 1, "elle doit figurer parmi les éliminées, avec son motif");
    assert.equal(r.eliminated[0].conflicting_signal, "deployed");
    assert.equal(r.inputs_complete, true, "ces écritures sont lisibles : rien à signaler");
  });
}

test("une observation illisible est SIGNALÉE, jamais écartée en silence", () => {
  const r = evidencePlan({ hypotheses: HYP, known: { deployed: "peut-être" } });
  assert.equal(r.inputs_complete, false, "la lecture est incomplète et doit le dire");
  assert.equal(r.ignored.length, 1, "l'entrée refusée doit être rendue à l'appelant");
  assert.equal(r.ignored[0].reason, "UNREADABLE_VALUE");
  assert.equal(r.ignored[0].signal, "deployed");
  assert.equal(r.ignored[0].value, "peut-être", "la valeur refusée doit être citée telle quelle");
});

test("tant qu'une entrée est illisible, le plan NE se déclare PAS terminé", () => {
  // C'est le cœur du défaut : une seule explication « survivait », donc done passait à true
  // et le message disait qu'aucune preuve supplémentaire n'était nécessaire.
  const r = evidencePlan({ hypotheses: HYP, known: { deployed: "Oui mais" } });
  assert.equal(r.possible.length, 1, "faute d'observation lisible, l'hypothèse reste là");
  assert.equal(r.done, false, "une seule survivante ne suffit PAS à conclure sur une lecture incomplète");
  assert.ok(
    !/no further evidence is needed/i.test(r.message),
    "le message ne doit jamais inviter à s'arrêter de chercher sur des données incomplètes",
  );
  assert.match(r.message, /not readable|not conclusive/i);
});

test("une valeur illisible côté hypothèse est signalée aussi", () => {
  const r = evidencePlan({
    hypotheses: [{ id: "A", expects: { deployed: { bizarre: true } } }],
    known: { deployed: "yes" },
  });
  assert.equal(r.inputs_complete, false);
  assert.equal(r.ignored[0].reason, "UNREADABLE_VALUE");
  assert.equal(r.ignored[0].hypothesis, "A");
  assert.equal(r.ignored[0].value, "[object]", "une valeur non scalaire est résumée, pas recopiée");
});

test("identifiant d'hypothèse en double : signalé, plus silencieux", () => {
  const r = evidencePlan({
    hypotheses: [{ id: "A", expects: { x: "yes" } }, { id: "A", expects: { x: "no" } }],
    known: {},
  });
  assert.ok(r.ignored.some((i) => i.reason === "DUPLICATE_HYPOTHESIS_ID"));
  assert.equal(r.inputs_complete, false);
});

test("au-delà du plafond de signaux, le surplus est signalé et non avalé", () => {
  const expects = {};
  for (let i = 0; i < 65; i++) expects["signal_" + i] = "yes";
  const r = evidencePlan({ hypotheses: [{ id: "A", expects }], known: {} });
  assert.ok(r.ignored.some((i) => i.reason === "SIGNAL_CAP_EXCEEDED"));
  assert.equal(r.inputs_complete, false);
});

test("un nom de signal tronqué est signalé (risque de collision)", () => {
  const long = "s".repeat(95);
  const r = evidencePlan({ hypotheses: [{ id: "A", expects: { [long]: "yes" } }], known: {} });
  assert.ok(r.ignored.some((i) => i.reason === "SIGNAL_NAME_TRUNCATED"));
  assert.equal(r.inputs_complete, false);
});

test("le cas de test positif nº 5 déclaré au répertoire, en majuscules", () => {
  // Le cas déclaré utilise des minuscules ; un réviseur curieux écrit « Yes ».
  const r = evidencePlan({
    hypotheses: [
      { id: "A", expects: { deployed: "Yes", cache: "No" } },
      { id: "B", expects: { deployed: "Yes", cache: "Yes" } },
      { id: "C", expects: { deployed: "No" } },
    ],
    known: { deployed: "Yes" },
  });
  assert.deepEqual(r.possible, ["A", "B"], "C est contredite par l'observation");
  assert.equal(r.eliminated[0].id, "C");
  assert.equal(r.next_evidence[0].signal, "cache", "le signal discriminant restant est « cache »");
  assert.equal(r.done, false);
  assert.equal(r.inputs_complete, true);
});

test("rien d'illisible : le comportement d'origine est intact", () => {
  const r = evidencePlan({
    hypotheses: [{ id: "A", expects: { deployed: "yes" } }],
    known: { deployed: "yes" },
  });
  assert.deepEqual(r.possible, ["A"]);
  assert.equal(r.done, true, "lecture complète + une seule survivante = on peut conclure");
  assert.equal(r.inputs_complete, true);
  assert.deepEqual(r.ignored, []);
  assert.match(r.message, /no further evidence is needed/i);
});
