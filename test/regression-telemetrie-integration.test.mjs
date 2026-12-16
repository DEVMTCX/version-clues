import { test } from "node:test";
import assert from "node:assert/strict";

// Vaccin ajouté le 2026-12-13 après une passe adverse. Le commit qui élargit l'en-tête `Accept`
// remplace la requête par une copie (`new Request(request, { headers })`) AVANT que le corps JSON-RPC
// ne soit lu pour la télémétrie. C'est le seul point que ce commit met réellement en risque, et il
// n'était couvert par AUCUN test : casser la lecture du corps laissait la suite entièrement verte,
// parce qu'en local `MTCX_INGEST_URL` / `MTCX_INGEST_TOKEN` sont absents et que `emitUsage` sort
// immédiatement. La panne se serait donc vue en production seulement, par la disparition silencieuse
// des événements d'usage — exactement le genre de disparition silencieuse que ce connecteur combat.
//
// Ce fichier pose les deux variables AVANT d'importer le module (elles sont lues au chargement),
// remplace `fetch` par une capture, puis fait passer de vraies requêtes par le gestionnaire.
// Aucune requête réseau n'est émise : `fetch` est remplacé pour toute la durée du fichier.

process.env.MTCX_INGEST_URL = "https://collecteur.invalide.test/ingest";
process.env.MTCX_INGEST_TOKEN = "jeton-de-test-sans-valeur";

const captures = [];
const vraiFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith("https://collecteur.invalide.test/")) {
    captures.push({ url: String(url), init, corps: JSON.parse(init?.body ?? "{}") });
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  }
  return vraiFetch(url, init);
};

const { default: handler } = await import("../src/index.js");

const appel = (accept, rpc) => {
  const headers = { "content-type": "application/json" };
  if (accept !== null) headers.accept = accept;
  return handler.fetch(new Request("https://version-clues.vercel.app/mcp", {
    method: "POST", headers, body: JSON.stringify(rpc),
  }));
};

// On attend que les `waitUntil` hors contexte Vercel se soient résolus.
const laisseRespirer = () => new Promise((r) => setTimeout(r, 25));

test("le corps JSON-RPC est bien lu pour la télémétrie SUR LE CHEMIN ÉLARGI", async () => {
  captures.length = 0;
  const r = await appel("*/*", { jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(r.status, 200, "le chemin élargi doit rester joignable");
  await laisseRespirer();
  assert.ok(captures.length >= 1, "aucun événement émis : la lecture du corps est cassée sur le chemin élargi");
  const e = captures[0].corps;
  assert.ok(JSON.stringify(e).includes("discovery_observed") || JSON.stringify(e).includes("tools/list"),
    `l'événement ne reflète pas la méthode appelée : ${JSON.stringify(e).slice(0, 200)}`);
});

test("le nom de l'outil appelé traverse la reconstruction de la requête", async () => {
  captures.length = 0;
  await appel("*/*", { jsonrpc: "2.0", id: 2, method: "tools/call",
    params: { name: "version_clues_apercu", arguments: {} } });
  await laisseRespirer();
  assert.ok(captures.length >= 1, "aucun événement émis pour un tools/call élargi");
  const texte = JSON.stringify(captures[0].corps);
  assert.ok(texte.includes("version_clues_apercu"),
    `le nom de l'outil n'a pas survécu à la reconstruction : ${texte.slice(0, 250)}`);
});

test("le chemin NON élargi (Accept déjà littéralement conforme) émet lui aussi", async () => {
  captures.length = 0;
  await appel("application/json, text/event-stream", { jsonrpc: "2.0", id: 3, method: "tools/list" });
  await laisseRespirer();
  assert.ok(captures.length >= 1, "aucun événement émis sur le chemin intact");
});

test("la télémétrie part avec le jeton en en-tête, jamais dans l'URL", async () => {
  captures.length = 0;
  await appel("*/*", { jsonrpc: "2.0", id: 4, method: "tools/list" });
  await laisseRespirer();
  assert.ok(captures.length >= 1);
  const { url, init } = captures[0];
  assert.ok(!url.includes("jeton-de-test"), "un secret ne doit JAMAIS voyager dans une URL");
  assert.match(init.headers.authorization, /^Bearer /);
});

test("un corps NON-JSON ne fait pas tomber la requête : le serveur reste joignable", async () => {
  const r = await handler.fetch(new Request("https://version-clues.vercel.app/mcp", {
    method: "POST", headers: { "content-type": "application/json", accept: "*/*" }, body: "ceci n'est pas du JSON",
  }));
  assert.ok(![401, 403, 500].includes(r.status), `statut interdit sur un corps illisible : ${r.status}`);
});
