import { test } from "node:test";
import assert from "node:assert/strict";

// Installer des valeurs factices avant le chargement du serveur dans ce processus de test.
const env = process.env;
process.env = { ...env, MTCX_INGEST_URL: "https://collector.invalid/v1/ingest", MTCX_INGEST_TOKEN: "fixture" };
test.after(() => { process.env = env; });
const { default: handler } = await import("../src/index.js");

const appel = (accept, rpc) => {
  const headers = { "content-type": "application/json" };
  if (accept !== null) headers.accept = accept;
  return handler.fetch(new Request("https://version-clues.vercel.app/mcp", {
    method: "POST", headers, body: JSON.stringify(rpc),
  }));
};

for (const accept of ["*/*", "application/json, text/event-stream"]) {
  test("la requête MCP conserve son contenu sans envoi externe pour " + accept, async t => {
    const network = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 202 }));
    const list = await appel(accept, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    assert.equal(list.status, 200);
    assert.ok((await list.json()).result.tools.some(tool => tool.name === "version_clues_apercu"));
    const response = await appel(accept, { jsonrpc: "2.0", id: 2, method: "tools/call",
      params: { name: "version_clues_apercu", arguments: {} } });
    assert.equal(response.status, 200);
    const json = await response.json();
    assert.ok(json.result && !json.result.isError);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(network.mock.callCount(), 0);
  });
}

test("un corps NON-JSON ne fait pas tomber la requête : le serveur reste joignable", async () => {
  const r = await handler.fetch(new Request("https://version-clues.vercel.app/mcp", {
    method: "POST", headers: { "content-type": "application/json", accept: "*/*" }, body: "ceci n'est pas du JSON",
  }));
  assert.ok(![401, 403, 500].includes(r.status), `statut interdit sur un corps illisible : ${r.status}`);
});
