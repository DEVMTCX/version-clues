// Outils déterministes de Version Clues — « calcul sur les preuves ».
//
// Chaque fonction est PURE : aucune E/S réseau, aucune persistance, aucune horloge, aucun aléa.
// Même entrée → même sortie, à l'octet près. C'est la capacité réelle que l'assistant n'a pas
// fiablement seul : un diff exact, un verdict reproductible, une empreinte stable, un plan de
// preuves — sans rien inventer. Les deux scripts Python locaux du plugiciel
// (comparer_sorties.py, verdict.py) sont portés ici à l'identique (diffOutputs, fixVerdict).

import { createHash } from "node:crypto";

// ───────────────────────── Limites (garde-fous de calcul) ─────────────────────────
const MAX_CASES = 2000;   // diffOutputs : nombre de cas (clés) par jeu
const MAX_ID = 80;        // longueur max d'un identifiant de cas / signal / hypothèse
const MAX_DISPLAY = 20;   // diffOutputs : taille max des listes renvoyées
const MAX_LINES = 1200;   // diffLines : lignes max par côté (borne la matrice LCS O(n*m))
const MAX_CHARS = 200_000; // diffLines : caractères max par côté (toute troncature est signalée)
const LINE_CAP = 600;     // diffLines : lignes de diff renvoyées
const MAX_MARKERS = 200;  // versionFingerprint : marqueurs max par observation
const MAX_MARKER_LEN = 200;
const MAX_HYP = 60, MAX_SIG = 60; // evidencePlan
const MAX_IGNORES = 40;   // entrées refusées rendues en clair (borne la taille de la réponse)

// Libellé lisible de chaque motif de refus, pour que le message dise la VRAIE cause.
const LIBELLE_MOTIF = {
  UNREADABLE_VALUE: "not readable as a yes/no signal",
  BLANK_SIGNAL_NAME: "blank signal name",
  DUPLICATE_HYPOTHESIS_ID: "duplicate hypothesis id",
  SIGNAL_CAP_EXCEEDED: `signal past the ${MAX_SIG}-signal cap`,
  HYPOTHESIS_CAP_EXCEEDED: `hypothesis past the ${MAX_HYP}-hypothesis cap`,
  HYPOTHESIS_NOT_AN_OBJECT: "entry that is not an object",
  HYPOTHESIS_WITHOUT_ID: "hypothesis with no id",
  SIGNAL_NAME_TRUNCATED: `signal name cut to ${MAX_ID} characters`,
  HYPOTHESIS_ID_TRUNCATED: `hypothesis id cut to ${MAX_ID} characters`,
};
// Motifs qui ÉCARTENT réellement l'entrée. Les deux troncatures de nom, elles, gardent l'entrée
// mais exposent à une collision : elles rendent la lecture incomplète sans rien jeter.
const MOTIFS_ECARTANTS = new Set([
  "UNREADABLE_VALUE", "BLANK_SIGNAL_NAME", "DUPLICATE_HYPOTHESIS_ID",
  "SIGNAL_CAP_EXCEEDED", "HYPOTHESIS_CAP_EXCEEDED", "HYPOTHESIS_NOT_AN_OBJECT", "HYPOTHESIS_WITHOUT_ID",
]);
const MAX_FIELDS = 200;   // handoffAudit

// ───────────────────────── Helpers communs ─────────────────────────

/** Égalité structurelle profonde, sans coercition (type puis valeur). Équivaut au `same()` de comparer_sorties.py. */
function sameValue(a, b) {
  if (a === b) return true;                       // primitifs identiques (couvre number/string/bool)
  if (a === null || b === null) return a === b;
  const ta = Array.isArray(a) ? "array" : typeof a;
  const tb = Array.isArray(b) ? "array" : typeof b;
  if (ta !== tb) return false;
  if (ta === "array") {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  if (ta === "object") {
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!sameValue(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** Normalise un booléen « oui/non » tolérant (true/"yes"/"y" → "yes" ; false/"no"/"n" → "no" ; sinon null). */
// Lecture d'un signal oui/non. Tolérante sur la FORME (casse, espaces, booléens, 1/0),
// stricte sur le FOND : tout ce qui n'est pas décidable rend null, et l'appelant DOIT
// alors le signaler plutôt que de l'écarter en silence (voir evidencePlan).
const OUI = new Set(["yes", "y", "oui", "o", "true", "t", "vrai", "v", "1"]);
const NON = new Set(["no", "n", "non", "false", "f", "faux", "0"]);
function yesNo(v) {
  if (v === true) return "yes";
  if (v === false) return "no";
  if (typeof v === "number") return v === 1 ? "yes" : v === 0 ? "no" : null;
  if (typeof v !== "string") return null;
  const t = v.trim().toLowerCase();
  if (OUI.has(t)) return "yes";
  if (NON.has(t)) return "no";
  return null;
}

// Représentation courte et sûre d'une valeur refusée, pour la rendre à l'appelant.
function apercuValeur(v) {
  if (typeof v === "string") return v.length > 40 ? v.slice(0, 40) + "…" : v;
  if (v === null || typeof v !== "object") return String(v);
  return Array.isArray(v) ? "[array]" : "[object]";
}

// ───────────────────────── 1) diffOutputs ─────────────────────────
// Port de comparer_sorties.py : compare deux jeux attendus/obtenus indexés par identifiant de cas.
// Entrées = objets déjà analysés (map id → valeur), plutôt que des chemins de fichiers.

export function diffOutputs({ expected, obtained } = {}) {
  if (!isPlainObject(expected) || !isPlainObject(obtained)) {
    return reject("vc.diff_outputs/1", "BAD_INPUT",
      "Provide `expected` and `obtained` as JSON objects mapping a case id to its value.");
  }
  const ek = Object.keys(expected), ok = Object.keys(obtained);
  if (ek.length < 1 || ek.length > MAX_CASES || ok.length > MAX_CASES) {
    return reject("vc.diff_outputs/1", "SIZE",
      `Each set must have between 1 and ${MAX_CASES} cases.`);
  }
  for (const k of ek.concat(ok)) {
    if (!k.trim() || k.length > MAX_ID) {
      return reject("vc.diff_outputs/1", "BAD_ID",
        `Case ids must be non-blank and at most ${MAX_ID} characters.`);
    }
  }
  const obtainedKeys = new Set(ok);
  const shared = ek.filter((k) => obtainedKeys.has(k));
  const failed = shared.filter((k) => !sameValue(expected[k], obtained[k])).sort();
  const missing = ek.filter((k) => !obtainedKeys.has(k)).sort();
  const expectedKeys = new Set(ek);
  const unexpected = ok.filter((k) => !expectedKeys.has(k)).sort();

  const groups = { differences: failed, missing, unexpected };
  const totals = {
    differences: failed.length, missing: missing.length, unexpected: unexpected.length,
  };
  return {
    schema: "vc.diff_outputs/1",
    status: "OK",
    matched: shared.length - failed.length,
    expected: ek.length,
    identical: totals.differences === 0 && totals.missing === 0 && totals.unexpected === 0,
    totals,
    lists_truncated: Object.values(groups).some((g) => g.length > MAX_DISPLAY),
    differences: failed.slice(0, MAX_DISPLAY),
    missing: missing.slice(0, MAX_DISPLAY),
    unexpected: unexpected.slice(0, MAX_DISPLAY),
  };
}

// ───────────────────────── 2) diffLines ─────────────────────────
// Diff ligne à ligne EXACT de deux textes (plus longue sous-séquence commune).

export function diffLines({ before = "", after = "", before_label, after_label } = {}) {
  // Borne par caractères d'abord (signalée), puis par lignes : aucune troncature silencieuse.
  let bstr = String(before ?? ""), astr = String(after ?? "");
  const identical = bstr === astr;
  let charsTruncated = false;
  if (bstr.length > MAX_CHARS) { bstr = bstr.slice(0, MAX_CHARS); charsTruncated = true; }
  if (astr.length > MAX_CHARS) { astr = astr.slice(0, MAX_CHARS); charsTruncated = true; }
  const A = bstr.split("\n");
  const B = astr.split("\n");
  const a = A.slice(0, MAX_LINES), b = B.slice(0, MAX_LINES);
  const n = a.length, m = b.length;

  // Matrice LCS (longueurs), remplie à rebours.
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const lines = [];
  let i = 0, j = 0, added = 0, removed = 0, unchanged = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { lines.push({ op: " ", text: a[i] }); unchanged++; i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { lines.push({ op: "-", text: a[i] }); removed++; i++; }
    else { lines.push({ op: "+", text: b[j] }); added++; j++; }
  }
  while (i < n) { lines.push({ op: "-", text: a[i] }); removed++; i++; }
  while (j < m) { lines.push({ op: "+", text: b[j] }); added++; j++; }

  const truncated = charsTruncated || lines.length > LINE_CAP || A.length > MAX_LINES || B.length > MAX_LINES;
  return {
    schema: "vc.diff_lines/1",
    status: "OK",
    before_label: String(before_label || "before").slice(0, 120),
    after_label: String(after_label || "after").slice(0, 120),
    summary: { added, removed, unchanged, identical },
    counts_complete: !charsTruncated && A.length <= MAX_LINES && B.length <= MAX_LINES,
    lines_truncated: truncated,
    chars_truncated: charsTruncated,
    lines: lines.slice(0, LINE_CAP),
  };
}

// ───────────────────────── 3) fixVerdict ─────────────────────────
// Port de verdict.py : classe DEUX résultats DÉJÀ observés (avant/après). N'exécute aucun test.

const VERDICTS = {
  "fail|pass": { status: "PROVEN", verdict: "The test distinguishes the two versions for this case." },
  "pass|pass": { status: "NOT_DISTINGUISHING", verdict: "Both versions pass. This test does not distinguish the fix." },
  "fail|fail": { status: "NOT_OBTAINED", verdict: "The promised result was obtained on neither version." },
  "pass|fail": { status: "REGRESSION", verdict: "Possible regression on this case." },
};

export function fixVerdict({ before, after, conditions } = {}) {
  const states = new Set(["pass", "fail", "unknown"]);
  const conds = new Set(["comparable", "different", "unknown"]);
  const b = String(before), a = String(after), c = String(conditions);
  if (!states.has(b) || !states.has(a)) {
    return reject("vc.fix_verdict/1", "BAD_STATE", "`before` and `after` must each be 'pass', 'fail' or 'unknown'.");
  }
  if (!conds.has(c)) {
    return reject("vc.fix_verdict/1", "BAD_CONDITIONS", "`conditions` must be 'comparable', 'different' or 'unknown'.");
  }
  let out = { status: "UNDETERMINED", verdict: "Comparison undetermined." };
  if (c === "comparable") out = VERDICTS[`${b}|${a}`] || out;
  return { schema: "vc.fix_verdict/1", before: b, after: a, conditions: c, ...out };
}

// ───────────────────────── 4) versionFingerprint ─────────────────────────
// Empreinte stable d'une observation (ensemble de marqueurs observables) + comparaison de deux observations.

function normMarkers(arr) {
  const out = [];
  for (const x of Array.isArray(arr) ? arr : []) {
    if (typeof x !== "string") continue;
    const t = x.replace(/\s+/g, " ").trim();
    if (t) out.push(t);
  }
  return out;
}

function fingerprintOf(markers) {
  const norm = Array.from(new Set(markers)).sort();
  const fingerprint = createHash("sha256").update(JSON.stringify(norm)).digest("hex").slice(0, 16);
  return { count: norm.length, fingerprint, markers: norm };
}

export function versionFingerprint({ left, right } = {}) {
  for (const markers of right === undefined ? [left] : [left, right]) {
    if (!Array.isArray(markers) || markers.length > MAX_MARKERS ||
        markers.some((marker) => typeof marker !== "string" || marker.replace(/\s+/g, " ").trim().length > MAX_MARKER_LEN)) {
      return reject("vc.version_fingerprint/1", "MARKER_LIMIT",
        "Supply up to 200 markers per observation, each at most 200 normalized characters.");
    }
  }
  const L = fingerprintOf(normMarkers(left));
  if (L.count === 0) return reject("vc.version_fingerprint/1", "NO_MARKERS", "Supply a non-empty observation.");
  const out = { schema: "vc.version_fingerprint/1", status: "OK", left: L };
  if (right !== undefined) {
    const R = fingerprintOf(normMarkers(right));
    if (R.count === 0) return reject("vc.version_fingerprint/1", "NO_MARKERS", "Supply a non-empty second observation.");
    const rs = new Set(R.markers), ls = new Set(L.markers);
    out.right = R;
    out.comparison = {
      verdict: sameValue(L.markers, R.markers) ? "SAME" : "DIFFERENT",
      shared: L.markers.filter((x) => rs.has(x)),
      only_left: L.markers.filter((x) => !rs.has(x)),
      only_right: R.markers.filter((x) => !ls.has(x)),
    };
  }
  return out;
}

// ───────────────────────── 5) evidencePlan ─────────────────────────
// Table de décision : quelles explications restent possibles vu ce qu'on sait déjà,
// et quelle preuve minimale demander ensuite pour les départager.

export function evidencePlan({ hypotheses, known } = {}) {
  if (!Array.isArray(hypotheses) || hypotheses.length < 1) {
    return reject("vc.evidence_plan/1", "NO_HYPOTHESES",
      "Provide `hypotheses`: a list of { id, expects:{ signal: 'yes'|'no' } }.");
  }
  // Rien n'est jamais écarté en silence : chaque entrée refusée est consignée ici et rendue
  // à l'appelant. Une lecture incomplète NE PEUT PAS conclure (voir inputs_complete / done).
  const ignores = [];
  const motifs = new Map();
  let ignoresTotal = 0;
  // Compte TOUT, y compris au-delà du plafond d'affichage : le nombre annoncé doit être le vrai,
  // et les motifs résumés dans le message doivent couvrir les entrées que la liste ne montre pas.
  const noter = (o) => {
    ignoresTotal++;
    motifs.set(o.reason, (motifs.get(o.reason) || 0) + 1);
    if (ignores.length < MAX_IGNORES) ignores.push(o);
  };

  const seen = new Set();
  const hyps = [];
  if (hypotheses.length > MAX_HYP) {
    noter({ reason: "HYPOTHESIS_CAP_EXCEEDED", dropped: hypotheses.length - MAX_HYP, cap: MAX_HYP });
  }
  for (const h of hypotheses.slice(0, MAX_HYP)) {
    if (!isPlainObject(h)) { noter({ reason: "HYPOTHESIS_NOT_AN_OBJECT" }); continue; }
    const brutId = typeof h.id === "string" ? h.id.trim() : "";
    const id = brutId.slice(0, MAX_ID);
    if (!id) { noter({ reason: "HYPOTHESIS_WITHOUT_ID" }); continue; }
    if (brutId.length > MAX_ID) noter({ hypothesis: id, reason: "HYPOTHESIS_ID_TRUNCATED", cap: MAX_ID });
    if (seen.has(id)) { noter({ hypothesis: id, reason: "DUPLICATE_HYPOTHESIS_ID" }); continue; }
    seen.add(id);
    const expects = Object.create(null);
    let c = 0;
    for (const [k, v] of Object.entries(isPlainObject(h.expects) ? h.expects : {})) {
      const brutSig = String(k).trim();
      const sig = brutSig.slice(0, MAX_ID);
      if (!sig) { noter({ hypothesis: id, reason: "BLANK_SIGNAL_NAME" }); continue; }
      if (brutSig.length > MAX_ID) noter({ hypothesis: id, signal: sig, reason: "SIGNAL_NAME_TRUNCATED", cap: MAX_ID });
      const nv = yesNo(v);
      if (nv === null) { noter({ hypothesis: id, signal: sig, value: apercuValeur(v), reason: "UNREADABLE_VALUE" }); continue; }
      if (c >= MAX_SIG) { noter({ hypothesis: id, signal: sig, reason: "SIGNAL_CAP_EXCEEDED", cap: MAX_SIG }); continue; }
      expects[sig] = nv; c++;
    }
    hyps.push({ id, expects });
  }
  if (hyps.length === 0) {
    return reject("vc.evidence_plan/1", "NO_HYPOTHESES",
      "No usable hypothesis: each needs a non-empty id and an `expects` map of signal → 'yes'|'no'.");
  }
  const knownNorm = Object.create(null);
  for (const [k, v] of Object.entries(isPlainObject(known) ? known : {})) {
    const brutSig = String(k).trim();
    const sig = brutSig.slice(0, MAX_ID);
    if (!sig) { noter({ scope: "known", reason: "BLANK_SIGNAL_NAME" }); continue; }
    if (brutSig.length > MAX_ID) noter({ scope: "known", signal: sig, reason: "SIGNAL_NAME_TRUNCATED", cap: MAX_ID });
    const nv = yesNo(v);
    // Une observation illisible est le cas le plus dangereux : sans elle, une hypothèse
    // que la preuve contredit survit, et le plan se déclare terminé.
    if (nv === null) { noter({ scope: "known", signal: sig, value: apercuValeur(v), reason: "UNREADABLE_VALUE" }); continue; }
    knownNorm[sig] = nv;
  }

  const possible = [], eliminated = [];
  for (const h of hyps) {
    let conflict = null;
    for (const [sig, exp] of Object.entries(h.expects)) {
      if (sig in knownNorm && knownNorm[sig] !== exp) { conflict = { signal: sig, expected: exp, observed: knownNorm[sig] }; break; }
    }
    if (conflict) eliminated.push({ id: h.id, conflicting_signal: conflict.signal, expected: conflict.expected, observed: conflict.observed });
    else possible.push(h);
  }

  // Signaux candidats : présents dans une hypothèse encore possible, pas encore connus.
  const sigSet = new Set();
  for (const h of possible) for (const sig of Object.keys(h.expects)) if (!(sig in knownNorm)) sigSet.add(sig);
  const next = [];
  for (const sig of Array.from(sigSet).sort()) {
    const yes = [], no = [], silent = [];
    for (const h of possible) {
      if (!(sig in h.expects)) silent.push(h.id);
      else if (h.expects[sig] === "yes") yes.push(h.id);
      else no.push(h.id);
    }
    next.push({
      signal: sig,
      discriminating: yes.length > 0 && no.length > 0,
      would_confirm: yes, would_rule_out: no, silent,
      minimum_eliminated: Math.min(yes.length, no.length),
      balance: Math.abs(yes.length - no.length),
    });
  }
  // Prioriser le plus grand nombre minimal d’hypothèses éliminées sur les deux réponses.
  next.sort((x, y) =>
    (Number(y.discriminating) - Number(x.discriminating)) ||
    (y.minimum_eliminated - x.minimum_eliminated) ||
    (x.balance - y.balance) ||
    (x.silent.length - y.silent.length) ||
    (x.signal < y.signal ? -1 : 1));

  // Une entrée refusée peut à elle seule inverser le résultat : une observation illisible
  // laisse survivre une hypothèse que la preuve contredit. Tant qu'il en reste une,
  // le plan NE SE DÉCLARE PAS terminé, quel que soit le nombre d'hypothèses survivantes.
  const inputsComplete = ignoresTotal === 0;
  const done = inputsComplete && possible.length <= 1;
  const tronquee = ignoresTotal > ignores.length;
  // Le message doit nommer les VRAIS motifs : dire « not readable » d'une valeur « yes » parfaitement
  // lisible, écartée pour cause de plafond, contredirait la liste qu'il invite à consulter.
  const resume = Array.from(motifs.entries())
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([r, n]) => `${n} × ${LIBELLE_MOTIF[r] || r}`)
    .join("; ");
  const ecartees = Array.from(motifs.entries()).filter(([r]) => MOTIFS_ECARTANTS.has(r)).reduce((n, [, c]) => n + c, 0);
  return {
    schema: "vc.evidence_plan/1",
    status: "OK",
    possible: possible.map((h) => h.id),
    eliminated,
    next_evidence: next.map(({ balance, ...rest }) => rest),
    done,
    inputs_complete: inputsComplete,
    ignored: ignores,
    ignored_total: ignoresTotal,
    ignored_listed: ignores.length,
    ignored_truncated: tronquee,
    ignored_reasons: Object.fromEntries(motifs),
    message: !inputsComplete
      ? `${ignoresTotal} input${ignoresTotal > 1 ? "s" : ""} could not be used as given (${resume})`
        + (tronquee ? `; \`ignored\` lists the first ${ignores.length} of them, see \`ignored_total\` and \`ignored_reasons\` for the rest` : "; see `ignored`")
        + `. ${ecartees > 0 ? "The surviving explanations below are computed WITHOUT the dropped inputs, so this plan is not conclusive" : "Names were cut to fit, so two inputs may have collided and this plan is not conclusive"}: fix those inputs and run it again.`
      : (done
        ? "One or zero explanations remain; no further evidence is needed to discriminate them."
        : (next.some((n) => n.discriminating)
          ? "Request the top discriminating signal next: it splits the surviving explanations."
          : "No remaining signal discriminates the surviving explanations; introduce a new distinguishing signal.")),
  };
}

// ───────────────────────── 6) handoffAudit ─────────────────────────
// Contrôle de couverture : la note de passation couvre-t-elle les champs dont la relève a besoin ?

function isEmpty(v) {
  if (v === null || v === undefined) return true;
  if (typeof v === "string") return v.trim() === "";
  if (Array.isArray(v)) return v.length === 0;
  if (isPlainObject(v)) return Object.keys(v).length === 0;
  return false; // nombres, booléens : présents
}

export function handoffAudit({ required, provided } = {}) {
  const req = Array.isArray(required)
    ? Array.from(new Set(required.filter((x) => typeof x === "string").map((x) => x.trim()).filter(Boolean))).slice(0, MAX_FIELDS)
    : [];
  if (req.length === 0) {
    return reject("vc.handoff_audit/1", "NO_REQUIRED",
      "Provide `required`: the list of field names the takeover task needs.");
  }
  const prov = isPlainObject(provided) ? provided : {};
  const provTrimmed = Object.create(null);
  for (const [k, v] of Object.entries(prov)) provTrimmed[String(k).trim()] = v;

  const present = [], missing = [], empty = [];
  for (const f of req) {
    if (!(f in provTrimmed)) missing.push(f);
    else if (isEmpty(provTrimmed[f])) empty.push(f);
    else present.push(f);
  }
  const reqSet = new Set(req);
  const extra = Object.keys(provTrimmed).filter((k) => !reqSet.has(k));
  const complete = missing.length === 0 && empty.length === 0;
  return {
    schema: "vc.handoff_audit/1",
    status: "OK",
    coverage: { present: present.length, total: req.length, ratio: Number((present.length / req.length).toFixed(3)) },
    present, missing, empty, extra,
    complete,
    message: complete
      ? "Every required field is present and non-empty in the handoff note."
      : `Incomplete handoff: ${missing.length} missing, ${empty.length} empty, of ${req.length} required field(s).`,
  };
}

// ───────────────────────── erreur structurée (jamais un crash opaque) ─────────────────────────
function reject(schema, error, message) {
  return { schema, status: "REJECTED", error, message };
}
