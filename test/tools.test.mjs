// Tests unitaires des 6 outils purs. Inclut la PARITÉ avec les 2 scripts Python locaux
// (comparer_sorties.py → diff_outputs ; verdict.py → fix_verdict).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  diffOutputs, diffLines, fixVerdict, versionFingerprint, evidencePlan, handoffAudit,
} from "../src/tools.js";

// ───────── diff_outputs ─────────
test("diff_outputs: identical sets", () => {
  const r = diffOutputs({ expected: { a: 1, b: [1, 2], c: { x: true } }, obtained: { a: 1, b: [1, 2], c: { x: true } } });
  assert.equal(r.status, "OK");
  assert.equal(r.identical, true);
  assert.equal(r.matched, 3);
  assert.deepEqual(r.totals, { differences: 0, missing: 0, unexpected: 0 });
});

test("diff_outputs: differences, missing, unexpected", () => {
  const r = diffOutputs({ expected: { a: 1, b: 2, c: 3 }, obtained: { a: 1, b: 99, d: 4 } });
  assert.equal(r.identical, false);
  assert.equal(r.matched, 1);                 // only `a` matches
  assert.deepEqual(r.differences, ["b"]);
  assert.deepEqual(r.missing, ["c"]);
  assert.deepEqual(r.unexpected, ["d"]);
});

test("diff_outputs: deep inequality on nested value", () => {
  const r = diffOutputs({ expected: { k: { n: [1, 2, 3] } }, obtained: { k: { n: [1, 2] } } });
  assert.deepEqual(r.differences, ["k"]);
});

test("diff_outputs: rejects non-object", () => {
  assert.equal(diffOutputs({ expected: [1], obtained: {} }).status, "REJECTED");
  assert.equal(diffOutputs({ expected: {}, obtained: {} }).status, "REJECTED"); // empty expected
});

// ───────── diff_lines ─────────
test("diff_lines: one/two vs one/TWO/three", () => {
  const r = diffLines({ before: "one\ntwo", after: "one\nTWO\nthree" });
  assert.equal(r.summary.unchanged, 1);
  assert.equal(r.summary.removed, 1);
  assert.equal(r.summary.added, 2);
  assert.equal(r.summary.identical, false);
});

test("diff_lines: identical", () => {
  const r = diffLines({ before: "a\nb", after: "a\nb" });
  assert.deepEqual(r.summary, { added: 0, removed: 0, unchanged: 2, identical: true });
  assert.equal(r.chars_truncated, false);
});

test("diff_lines: char cap is flagged honestly (no silent truncation)", () => {
  const big = "x".repeat(200_001);        // > MAX_CHARS
  const r = diffLines({ before: big, after: "x" });
  assert.equal(r.chars_truncated, true);
  assert.equal(r.lines_truncated, true);
});

// ───────── fix_verdict (parité verdict.py) ─────────
test("fix_verdict: comparable table", () => {
  assert.equal(fixVerdict({ before: "fail", after: "pass", conditions: "comparable" }).status, "PROVEN");
  assert.equal(fixVerdict({ before: "fail", after: "pass", conditions: "comparable" }).verdict,
    "The test distinguishes the two versions for this case.");
  assert.equal(fixVerdict({ before: "pass", after: "pass", conditions: "comparable" }).status, "NOT_DISTINGUISHING");
  assert.equal(fixVerdict({ before: "fail", after: "fail", conditions: "comparable" }).status, "NOT_OBTAINED");
  assert.equal(fixVerdict({ before: "pass", after: "fail", conditions: "comparable" }).status, "REGRESSION");
});

test("fix_verdict: non-comparable or unknown → UNDETERMINED", () => {
  assert.equal(fixVerdict({ before: "fail", after: "pass", conditions: "different" }).status, "UNDETERMINED");
  assert.equal(fixVerdict({ before: "fail", after: "pass", conditions: "different" }).verdict, "Comparison undetermined.");
  assert.equal(fixVerdict({ before: "unknown", after: "pass", conditions: "comparable" }).status, "UNDETERMINED");
});

test("fix_verdict: bad input rejected", () => {
  assert.equal(fixVerdict({ before: "maybe", after: "pass", conditions: "comparable" }).status, "REJECTED");
});

// ───────── version_fingerprint ─────────
test("version_fingerprint: stable + order/dupe/whitespace invariant", () => {
  const a = versionFingerprint({ left: ["beta banner", "v2 footer", "dark mode"] });
  const b = versionFingerprint({ left: ["dark mode", "v2  footer ", "beta banner", "beta banner"] });
  assert.equal(a.left.fingerprint, b.left.fingerprint);   // same set → same fingerprint
  assert.equal(a.left.count, 3);
});

test("version_fingerprint: compare SAME / DIFFERENT", () => {
  const same = versionFingerprint({ left: ["x", "y"], right: ["y", "x"] });
  assert.equal(same.comparison.verdict, "SAME");
  const diff = versionFingerprint({ left: ["x", "y"], right: ["x", "z"] });
  assert.equal(diff.comparison.verdict, "DIFFERENT");
  assert.deepEqual(diff.comparison.only_left, ["y"]);
  assert.deepEqual(diff.comparison.only_right, ["z"]);
  assert.deepEqual(diff.comparison.shared, ["x"]);
});

// ───────── evidence_plan ─────────
test("evidence_plan: eliminate + propose discriminating signal", () => {
  const hyps = [
    { id: "A", expects: { deployed: "yes", cache: "no" } },
    { id: "B", expects: { deployed: "yes", cache: "yes" } },
    { id: "C", expects: { deployed: "no" } },
  ];
  const r = evidencePlan({ hypotheses: hyps, known: { deployed: "yes" } });
  assert.deepEqual(r.possible.sort(), ["A", "B"]);
  assert.equal(r.eliminated[0].id, "C");
  assert.equal(r.done, false);
  assert.equal(r.next_evidence[0].signal, "cache");
  assert.equal(r.next_evidence[0].discriminating, true);
});

test("evidence_plan: converges to one", () => {
  const hyps = [
    { id: "A", expects: { deployed: "yes", cache: "no" } },
    { id: "B", expects: { deployed: "yes", cache: "yes" } },
  ];
  const r = evidencePlan({ hypotheses: hyps, known: { deployed: "yes", cache: "yes" } });
  assert.deepEqual(r.possible, ["B"]);
  assert.equal(r.done, true);
});

test("evidence_plan: tolerant boolean signals", () => {
  const r = evidencePlan({ hypotheses: [{ id: "A", expects: { up: true } }], known: { up: false } });
  assert.deepEqual(r.possible, []);           // A eliminated (expects up, observed down)
  assert.equal(r.eliminated[0].id, "A");
});

test("evidence_plan: rejects empty", () => {
  assert.equal(evidencePlan({ hypotheses: [] }).status, "REJECTED");
});

// ───────── handoff_audit ─────────
test("handoff_audit: present / missing / empty / extra", () => {
  const r = handoffAudit({
    required: ["goal", "repo", "branch"],
    provided: { goal: "ship v1", repo: "   ", note: "fyi" },  // repo empty, branch missing, note extra
  });
  assert.deepEqual(r.present, ["goal"]);
  assert.deepEqual(r.empty, ["repo"]);
  assert.deepEqual(r.missing, ["branch"]);
  assert.deepEqual(r.extra, ["note"]);
  assert.equal(r.complete, false);
  assert.equal(r.coverage.present, 1);
  assert.equal(r.coverage.total, 3);
});

test("handoff_audit: complete", () => {
  const r = handoffAudit({ required: ["a", "b"], provided: { a: "x", b: 0 } }); // 0 counts as present
  assert.equal(r.complete, true);
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.empty, []);
});

test("handoff_audit: rejects empty required", () => {
  assert.equal(handoffAudit({ required: [], provided: {} }).status, "REJECTED");
});

test("diff_lines distinguishes full inputs and scopes partial counts", () => {
  for (const prefix of ["line\n".repeat(1200), "v".repeat(200_000)]) {
    const result = diffLines({ before: prefix + "left", after: prefix + "right" });
    assert.equal(result.summary.identical, false);
    assert.equal(result.counts_complete, false);
    assert.equal(diffLines({ before: prefix, after: prefix }).summary.identical, true);
  }
});

test("marker comparisons reject values outside the supported limits", () => {
  const prefix = "v".repeat(200);
  assert.equal(versionFingerprint({ left: [prefix], right: [prefix] }).comparison.verdict, "SAME");
  const result = versionFingerprint({ left: [prefix + "1"], right: [prefix + "2"] });
  assert.equal(result.status, "REJECTED");
  assert.equal(result.comparison, undefined);
});

test("evidence prioritizes the signal with the best worst-case elimination count", () => {
  const hypotheses = [
    { id: "a", expects: { narrow: "yes", broad: "yes" } },
    { id: "b", expects: { narrow: "no", broad: "no" } },
    { id: "c", expects: { broad: "yes" } },
    { id: "d", expects: { broad: "no" } },
    { id: "e", expects: { broad: "yes" } },
    { id: "f", expects: {} },
  ];
  const best = evidencePlan({ hypotheses }).next_evidence[0];
  assert.equal(best.signal, "broad");
  assert.equal(best.minimum_eliminated, 2);
});

test("version fingerprints require observable evidence on each side", () => {
  assert.equal(versionFingerprint({ left: [], right: [] }).status, "REJECTED");
  assert.equal(versionFingerprint({ left: ["a"], right: ["  "] }).status, "REJECTED");
});
