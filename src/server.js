// Serveur MCP de Version Clues — 7 outils, tous en LECTURE SEULE et PURS (aucun stockage,
// aucun réseau, aucune horloge, aucun aléa). Streamable HTTP sans état (voir src/index.js).
//
// Le connecteur n'est pas « sans capacité nouvelle » : il garantit un calcul EXACT et
// REPRODUCTIBLE sur les preuves que l'utilisateur fournit (diff, verdict, empreinte, plan de
// preuves, couverture d'une passation) — ce que le modèle approxime mais se trompe à l'échelle.
// Les 10 compétences du plugiciel (skills/) guident QUAND et COMMENT appeler ces outils.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  diffOutputs, diffLines, fixVerdict, versionFingerprint, evidencePlan, handoffAudit,
} from "./tools.js";

const j = (obj) => ({ content: [{ type: "text", text: JSON.stringify(obj, null, 2) }], structuredContent: obj });

// Les bornes d'entrée (caractères + lignes) sont appliquées DANS tools.diffLines, qui signale
// honnêtement toute troncature (lines_truncated). On ne tronque donc pas en amont ici.

const TOOLS = [
  { id: "diff_outputs", skill: "reconstruis-ma-fonction / teste-ma-releve", does: "Exact structured comparison of two keyed result sets (expected vs obtained): matched, differences, missing, unexpected." },
  { id: "diff_lines", skill: "explique-la-difference-entre-apps / combine-deux-corrections", does: "Exact line-level diff of two texts (added / removed / unchanged) via longest-common-subsequence." },
  { id: "fix_verdict", skill: "verifie-la-preuve-de-correction / essaie-le-retour-en-arriere / essaie-le-correctif-ailleurs", does: "Classifies a before/after pair already observed into PROVEN / REGRESSION / NOT_OBTAINED / NOT_DISTINGUISHING / UNDETERMINED. Runs no test itself." },
  { id: "version_fingerprint", skill: "retrouve-la-version-en-image / explique-la-difference-entre-apps", does: "Stable fingerprint of an observation (a set of observable markers) and an exact set comparison of two observations: SAME / DIFFERENT." },
  { id: "evidence_plan", skill: "trouve-la-piece-manquante / reverifie-une-decision", does: "Decision table: which candidate explanations survive what is already known, and the minimal next piece of evidence that discriminates them." },
  { id: "handoff_audit", skill: "teste-ma-releve / reverifie-une-decision", does: "Coverage check of a handoff note against the fields the takeover task requires: present / missing / empty." },
];

export function creerServeur() {
  const server = new McpServer(
    { name: "version-clues", version: "1.0.2" },
    {
      instructions:
        "Version Clues computes EXACT, reproducible facts about software changes so a conclusion rests on a deterministic check, not a guess. Every tool is read-only and pure: it stores nothing, calls nothing external, and fabricates nothing. diff_outputs and diff_lines give exact diffs; Line counts may cover only a prefix when counts_complete is false. fix_verdict classifies a before/after pair already observed (it runs no test); version_fingerprint makes a stable fingerprint of observable markers and compares two observations; evidence_plan returns the minimal discriminating evidence to request next; handoff_audit checks a handoff note's coverage. The /mcp endpoint is PUBLIC (no login, no OAuth, no key). Inputs are the evidence the user provides; the tools never reach into a repo, a site or host files.",
    },
  );

  // Annotations honnêtes sur CHAQUE outil : lecture seule, monde fermé, non destructif, idempotent
  // (ils sont purs). Le try/catch transforme toute défaillance en objet d'erreur HONNÊTE — jamais
  // un plantage opaque, jamais une donnée inventée.
  const _registerTool = server.registerTool.bind(server);
  server.registerTool = (name, cfg = {}, handler) => _registerTool(name, {
    ...cfg,
    annotations: { readOnlyHint: true, openWorldHint: false, destructiveHint: false, idempotentHint: true, ...(cfg.annotations || {}) },
  }, async (...a) => {
    try { return await handler(...a); }
    catch (e) {
      return { content: [{ type: "text", text: JSON.stringify({ schema: "vc.error/1", status: "ERROR", error: "TOOL_ERROR", tool: name, detail: String((e && e.message) || e), message: `Unexpected failure of "${name}" — no data fabricated.` }, null, 2) }] };
    }
  });

  // 0) Aperçu — à lire en premier.
  server.registerTool("version_clues_apercu",
    {
      title: "About (Version Clues)",
      description: "Returns a static description of Version Clues: each deterministic tool, what it computes, and which of the 10 skills it backs. Pure function over no input.",
      inputSchema: {},
    },
    async () => j({
      schema: "vc.apercu/1",
      name: "Version Clues",
      summary: "Deterministic checks on the evidence of a software change: exact diffs, a proof-of-fix verdict, a version fingerprint, an evidence plan, and a handoff-coverage audit. Read-only, pure, public no-auth.",
      principle: "Exact and reproducible, never fabricated: every tool is a pure function of the evidence you provide. The tools do not retain inputs or results. The public endpoint can send optional usage events without tool inputs or results.",
      tools: TOOLS,
      tool_count: TOOLS.length + 1,
    }),
  );

  // 1) diff_outputs
  server.registerTool("diff_outputs",
    {
      title: "Diff two result sets",
      description: "Exact structured comparison of two keyed result sets: `expected` and `obtained`, each a JSON object mapping a case id to its value. Returns matched count, and the lists of differences, missing and unexpected case ids (deep value equality). Pure function; stores nothing. Use it to test a rebuilt function or a takeover against held-out cases.",
      inputSchema: {
        expected: z.record(z.any()).describe("Map of case id → expected value (1..2000 cases)."),
        obtained: z.record(z.any()).describe("Map of case id → obtained value."),
      },
    },
    async ({ expected, obtained }) => j(diffOutputs({ expected, obtained })),
  );

  // 2) diff_lines
  server.registerTool("diff_lines",
    {
      title: "Diff two texts (line level)",
      description: "Exact line-level diff of two provided texts (`before` vs `after`) using a longest-common-subsequence alignment. Returns a full-text equality flag. Counts cover the processed lines; counts_complete signals whether both inputs were processed fully. Pure function; stores nothing. Use it to pinpoint the first observable difference between two versions or outputs.",
      inputSchema: {
        before: z.string().describe("The first/earlier text."),
        after: z.string().describe("The second/later text."),
        before_label: z.string().max(120).optional(),
        after_label: z.string().max(120).optional(),
      },
    },
    async ({ before, after, before_label, after_label }) =>
      j(diffLines({ before, after, before_label, after_label })),
  );

  // 3) fix_verdict
  server.registerTool("fix_verdict",
    {
      title: "Verdict on a proof of fix",
      description: "Classifies a before/after pair that was ALREADY observed, by applying the same test to both versions. `before` and `after` are each 'pass' | 'fail' | 'unknown'; `conditions` is 'comparable' | 'different' | 'unknown'. Returns PROVEN / REGRESSION / NOT_OBTAINED / NOT_DISTINGUISHING / UNDETERMINED. It runs no test and makes no claim beyond what the two results support. Pure function.",
      inputSchema: {
        before: z.enum(["pass", "fail", "unknown"]).describe("Result on the earlier version."),
        after: z.enum(["pass", "fail", "unknown"]).describe("Result on the fixed version."),
        conditions: z.enum(["comparable", "different", "unknown"]).describe("Were the two runs comparable (same test, same inputs)?"),
      },
    },
    async ({ before, after, conditions }) => j(fixVerdict({ before, after, conditions })),
  );

  // 4) version_fingerprint
  server.registerTool("version_fingerprint",
    {
      title: "Fingerprint / compare versions",
      description: "Computes a STABLE fingerprint of an observation from its observable markers (visible strings, feature flags, asset names — things you can see in a screenshot or a page). With `right` given, it also compares two observations exactly: SAME or DIFFERENT, with the markers that are shared and that differ. Pure function; markers are normalised (trimmed, de-duplicated, sorted) before hashing.",
      inputSchema: {
        left: z.array(z.string()).max(200).describe("Observable markers of the first observation."),
        right: z.array(z.string()).max(200).optional().describe("Observable markers of a second observation, to compare."),
      },
    },
    async ({ left, right }) => j(versionFingerprint({ left, right })),
  );

  // 5) evidence_plan
  server.registerTool("evidence_plan",
    {
      title: "Plan the discriminating evidence",
      description: "Given candidate explanations and what is already known, returns which explanations still survive and the minimal next piece of evidence to request to tell them apart. `hypotheses` is a list of { id, expects: { signal: 'yes'|'no' } }; `known` is a map of signal → 'yes'|'no'. Deterministic decision table; proposes evidence, never collects it.",
      inputSchema: {
        hypotheses: z.array(z.object({ id: z.string().max(80), expects: z.record(z.any()) }).passthrough()).max(60)
          .describe("Each explanation and the yes/no signals it predicts."),
        known: z.record(z.any()).optional().describe("Signals already observed, as signal → 'yes'|'no'."),
      },
    },
    async ({ hypotheses, known }) => j(evidencePlan({ hypotheses, known })),
  );

  // 6) handoff_audit
  server.registerTool("handoff_audit",
    {
      title: "Audit a handoff note's coverage",
      description: "Checks whether a handoff/takeover note covers the fields the next person actually needs. `required` is the list of needed field names; `provided` is a map of field → value from the note. Returns present / missing / empty fields and a coverage ratio. Pure function; no judgement of content quality, only presence.",
      inputSchema: {
        required: z.array(z.string()).max(200).describe("Field names the takeover task requires."),
        provided: z.record(z.any()).optional().describe("Map of field name → value supplied by the handoff note."),
      },
    },
    async ({ required, provided }) => j(handoffAudit({ required, provided })),
  );

  return server;
}
