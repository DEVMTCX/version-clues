import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

test('MCP has no collector module, hook or ingestion configuration', () => {
  const file = path => new URL('../src/' + path, import.meta.url);
  assert.equal(existsSync(file('usage_emit.js')), false);
  for (const name of ['index.js', 'server.js']) {
    assert.doesNotMatch(readFileSync(file(name), 'utf8'), /usage_emit|emitUsage|MTCX_INGEST_|mtcx-usage-v2/i);
  }
});
