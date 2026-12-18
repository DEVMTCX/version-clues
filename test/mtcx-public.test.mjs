import assert from "node:assert/strict";
import { test } from "node:test";
import service from "../src/index.js";

// Exercise the public HTTP handler without making external calls.
test("both MCP routes expose the same public catalog without credentials", async () => {
  const catalogs = [];
  for (const path of ["/mcp", "/api/mcp"]) {
    const request = new Request("https://example.vercel.app" + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18"
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 41, method: "tools/list", params: {} })
    });
    const response = await service.fetch(request);
    assert.equal(response.status, 200, path);
    const raw = await response.text();
    const data = raw.split("\n").find(line => line.startsWith("data:"));
    const payload = JSON.parse(data ? data.slice(5).trim() : raw);
    assert.equal(payload.id, 41, path);
    assert.equal(payload.error, undefined, path);
    const tools = payload.result.tools;
    assert.ok(Array.isArray(tools), path);
    const names = tools.map(tool => tool.name).sort();
    assert.equal(new Set(names).size, names.length, path);
    assert.ok(names.includes("diff_outputs"), path);
    catalogs.push(names);
  }
  assert.deepEqual(catalogs[0], catalogs[1]);
});
