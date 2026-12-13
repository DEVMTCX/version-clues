// Pages d'information (landing / privacy / terms). Fond BLANC + blocs colorés encadrés
// (jamais de thème sombre). Style inline uniquement (compatible CSP verrouillée). Contenu EN
// (répertoire OpenAI). Tout y est EXACT : le connecteur est sans état, ne conserve rien et
// n'appelle aucun service externe.

const UPDATED = "2026-12-12";
const BASE_STYLE = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #ffffff; color: #1a1a2e; font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  .wrap { max-width: 820px; margin: 0 auto; padding: 40px 22px 64px; }
  h1 { font-size: 30px; margin: 0 0 6px; letter-spacing: -0.3px; }
  h2 { font-size: 19px; margin: 28px 0 10px; }
  .sub { color: #5b5b77; margin: 0 0 26px; font-size: 15px; }
  .card { border: 1px solid #e3e3ef; border-left: 5px solid #4f46e5; border-radius: 12px; padding: 16px 18px; margin: 12px 0; background: #fbfbff; }
  .card h3 { margin: 0 0 4px; font-size: 16px; color: #3730a3; }
  .card p { margin: 0; color: #35354d; font-size: 14.5px; }
  .card code { background: #eef0ff; border-radius: 5px; padding: 1px 6px; font-size: 13px; color: #3730a3; }
  .tag { display: inline-block; font-size: 12px; color: #6b6b8a; margin-top: 6px; }
  .pill { display: inline-block; background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; border-radius: 999px; padding: 2px 10px; font-size: 12.5px; margin: 2px 6px 2px 0; }
  .note { border: 1px solid #fde68a; border-left: 5px solid #f59e0b; background: #fffbeb; border-radius: 12px; padding: 14px 18px; margin: 18px 0; color: #713f12; font-size: 14.5px; }
  a { color: #4f46e5; }
  footer { margin-top: 34px; padding-top: 16px; border-top: 1px solid #ededf5; color: #8a8aa0; font-size: 13px; }
`;

function shell(title, body) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><style>${BASE_STYLE}</style></head>
<body><div class="wrap">${body}
<footer>Version Clues · a free mmcco connector · updated ${UPDATED} · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/health">Health</a></footer>
</div></body></html>`;
}

const TOOL_CARDS = [
  ["diff_outputs", "Exact structured comparison of two keyed result sets (expected vs obtained): matched, differences, missing, unexpected. Deep value equality."],
  ["diff_lines", "Exact line-level diff of two texts (added / removed / unchanged) via a longest-common-subsequence alignment."],
  ["fix_verdict", "Classifies a before/after pair already observed — PROVEN, REGRESSION, NOT_OBTAINED, NOT_DISTINGUISHING or UNDETERMINED. Runs no test itself."],
  ["version_fingerprint", "Stable fingerprint of an observation from its observable markers, and an exact SAME/DIFFERENT comparison of two observations."],
  ["evidence_plan", "Which candidate explanations survive what you already know, and the minimal next piece of evidence that would discriminate them."],
  ["handoff_audit", "Coverage check of a handoff note against the fields a takeover task needs: present / missing / empty."],
].map(([id, d]) => `<div class="card"><h3><code>${id}</code></h3><p>${d}</p></div>`).join("");

export const LANDING_HTML = shell("Version Clues", `
<h1>Version Clues</h1>
<p class="sub">Deterministic checks on the evidence of a software change. Exact, reproducible, and never fabricated — so a conclusion rests on a computed fact, not a guess.</p>
<div>
  <span class="pill">Public · no login</span>
  <span class="pill">Stateless · stores nothing</span>
  <span class="pill">Tools: no external calls</span>
  <span class="pill">Read-only · pure functions</span>
</div>
<h2>What it computes</h2>
${TOOL_CARDS}
<div class="note"><strong>Why a tool and not just an answer?</strong> A model can describe a diff or a verdict, but it drifts on exact counts, large sets and reproducibility. These tools guarantee an exact, auditable result over the evidence you provide — and say plainly when the evidence does not decide. The connector reaches into no repository, no website and no host files; it only computes on what you give it.</div>
<p class="sub">Version Clues also ships 10 skills that guide <em>when</em> and <em>how</em> to use these tools — rebuilding a function from its behaviour, explaining the first difference between two apps, verifying a proof of fix, testing a handoff note, and more.</p>
`);

export const PRIVACY_HTML = shell("Version Clues — Privacy", `
<h1>Privacy</h1>
<p class="sub">Updated ${UPDATED}</p>
<div class="card"><h3>No personal data collected</h3><p>Version Clues is a stateless MCP connector. Its tools are pure functions of the input you pass in a single request. The server keeps no database and writes nothing to disk: inputs and outputs exist only for the duration of that request and are then discarded.</p></div>
<div class="card"><h3>No external calls</h3><p>The tools do not contact any third-party service, do not browse the web, and never reach into a repository, a website, or host files. They compute only on the evidence provided in the request.</p></div>
<div class="card"><h3>Public endpoint</h3><p>The <code>/mcp</code> endpoint is public: no account, no sign-in, no key. Because there is no account, there is no profile, no history, and nothing linked to you.</p></div>
<div class="card"><h3>Optional usage measurement</h3><p>If configured, the server sends individual usage events to the operator’s MTCX Usage service. An event includes an event ID, time, event type, registered tool name where applicable, platform category, audience class and connector metadata. Tool arguments, results, IP addresses and user identifiers are excluded from the event. The measurement is disabled when the client supplies the Global Privacy Control or Do Not Track header with a value of 1. The comparison runs in memory; tool arguments and results are discarded at the end of the request. <strong>Retention:</strong> usage events are kept for at most 30 days — a nightly automated job deletes every event older than 30 days, and no copy is kept afterwards. No other personal data is stored by this connector.</p></div>
<div class="card"><h3>Contact</h3><p>Questions: <a href="https://github.com/DEVMTCX/version-clues/issues">github.com/DEVMTCX/version-clues/issues</a> · <a href="mailto:infodev@mmcco.co">infodev@mmcco.co</a>.</p></div>
`);

export const TERMS_HTML = shell("Version Clues — Terms", `
<h1>Terms of Service</h1>
<p class="sub">Updated ${UPDATED}</p>
<div class="card"><h3>What this is</h3><p>Version Clues is a free MCP connector offered by mmcco. It provides deterministic, read-only computations (diffs, a proof-of-fix verdict, a version fingerprint, an evidence plan, a handoff-coverage audit) over the evidence you supply.</p></div>
<div class="card"><h3>As-is, no warranty</h3><p>The service is provided "as is", without warranty of any kind. Its outputs are deterministic computations on your input and are meant to support — not replace — your own judgement. Verify important conclusions against the underlying evidence.</p></div>
<div class="card"><h3>Acceptable use</h3><p>Use the connector lawfully. Do not submit content you are not entitled to process. The endpoint is rate-limited by the hosting platform; do not attempt to disrupt or overload it.</p></div>
<div class="card"><h3>Availability &amp; changes</h3><p>The service may change or be withdrawn at any time. Continued use after a change constitutes acceptance of the updated terms.</p></div>
<div class="card"><h3>Contact</h3><p><a href="https://github.com/DEVMTCX/version-clues/issues">github.com/DEVMTCX/version-clues/issues</a> · <a href="mailto:infodev@mmcco.co">infodev@mmcco.co</a>.</p></div>
`);

export const APERCU = { updated: UPDATED };
