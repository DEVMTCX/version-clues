import { test } from "node:test";
import assert from "node:assert/strict";

test("usage metrics use only registered tool names, respect client choices and exclude supplied evidence", async (t) => {
  process.env.MTCX_INGEST_URL = "https://example.invalid/demo";
  process.env.MTCX_INGEST_TOKEN = "synthetic-value";
  const { emitUsage } = await import("../src/usage_emit.js");
  const sent = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    sent.push(JSON.parse(init.body).events[0]);
    return new Response(null, { status: 204 });
  });
  const call = (name, headers = {}) => emitUsage(
    new Request("https://example.invalid/mcp", { headers }),
    { method: "tools/call", params: { name, arguments: { before: "sample evidence" } } }
  );
  await call("example_unknown_command");
  await call("diff_lines", { "Sec-GPC": "1" });
  await call("diff_lines", { DNT: "1" });
  assert.equal(sent.length, 0);
  await call("diff_lines");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].tool_id, "diff_lines");
  assert.equal(JSON.stringify(sent).includes("sample evidence"), false);
});
