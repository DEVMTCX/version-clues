import test from 'node:test';
import assert from 'node:assert/strict';

test('MCP does not post usage events even with legacy configuration', async t => {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = { ...original, MTCX_INGEST_URL: 'https://collector.invalid/v1/ingest', MTCX_INGEST_TOKEN: 'fixture' };
  const sent = [];
  t.mock.method(globalThis, 'fetch', async resource => {
    sent.push(new URL(resource.url ?? resource).hostname);
    return new Response(null, { status: 202 });
  });
  const { default: app } = await import('../src/index.js');
  for (const route of ['/mcp', '/api/mcp']) {
    const post = async (id, method, params) => {
      const response = await app.fetch(new Request('https://example.org' + route, {
        method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      }));
      assert.equal(response.status, 200, route + ' ' + method);
      return response.json();
    };
    const hello = await post(1, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.ok(hello.result?.serverInfo);
    const { result } = await post(2, 'tools/list', {});
    assert.ok(result.tools.length > 0);
    // Requête invalide pour passer par tools/call sans exécuter une opération réelle.
    const invalid = await post(3, 'tools/call', { name: result.tools[0].name, arguments: 'invalid' });
    assert.ok(invalid.error || invalid.result?.isError);
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!sent.includes('collector.invalid'));
});
