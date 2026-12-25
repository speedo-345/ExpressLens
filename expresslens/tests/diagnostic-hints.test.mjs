import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnosticHints } from '../frontend/src/diagnostic-hints.mjs';
import { createCIReport, diagnosticEntry, withEvidence } from '../frontend/src/diagnostics.mjs';
import { evaluateChecks } from '../frontend/src/response-checks.mjs';

const http = { method: 'GET', protocol: 'HTTP', path: '/items' };

test('HTTP failures suggest a relevant next check for the observed status', () => {
  for (const [status, pattern] of [
    [400, /validation/], [401, /authentication/], [403, /permissions/],
    [404, /mount prefix/], [409, /conflicting update/], [415, /Content-Type/],
    [422, /rejected field/], [429, /Retry-After/], [500, /server error log/],
    [502, /gateway/], [503, /readiness/], [504, /timeout/],
  ]) {
    const hints = diagnosticHints(diagnosticEntry({ ...http, status }));
    assert.match(hints[0].evidence, new RegExp(String(status)));
    assert.match(hints[0].action, pattern);
  }
});

test('timeouts and transport errors distinguish uncertain writes from safe reads', () => {
  const timeout = diagnosticEntry({ ...http, method: 'POST', kind: 'timeout' });
  assert.match(diagnosticHints(timeout)[0].action, /completed before retrying/);
  const network = diagnosticEntry({ ...http, kind: 'transport' });
  assert.match(diagnosticHints(network)[0].action, /listener/);
  assert.doesNotMatch(diagnosticHints(network)[0].action, /retry/);
});

test('successful responses and pending evidence do not show hints, failed checks and malformed JSON do', () => {
  const success = diagnosticEntry({ ...http, status: 200 });
  assert.deepEqual(diagnosticHints(success), []);
  const checks = evaluateChecks([{ type: 'field_exists', path: 'items' }], { hasJson: true, json: {} });
  const failure = diagnosticEntry({ ...http, status: 200, checks });
  assert.deepEqual(diagnosticHints({ ...failure, pending: true }), []);
  assert.match(diagnosticHints(failure)[0].action, /contract/);
  const malformed = diagnosticEntry({ ...http, status: 200, kind: 'invalid_json' });
  assert.match(diagnosticHints(malformed)[0].evidence, /could not be parsed/);
});

test('GraphQL partial errors use the field path and preserve uncertainty without a trace', () => {
  const entry = diagnosticEntry({
    method: 'POST', protocol: 'GraphQL', status: 200, kind: 'partial',
    graphqlErrorPath: ['products', 0, 'inventory'], body: 'private-fixture-value',
  });
  const hints = diagnosticHints(entry);
  assert.match(hints[0].evidence, /products\.0\.inventory/);
  assert.match(hints[0].action, /resolver/);
  assert.match(hints[1].evidence, /cause is unknown/);
  assert.doesNotMatch(JSON.stringify(createCIReport([entry])), /inventory|private-fixture-value|resolver/);
});

test('failed spans identify the observed service without repeating its caller or assuming a root cause', () => {
  const entry = diagnosticEntry({ ...http, status: 502 });
  const root = { spanId: 'a', kind: 'server', service: 'gateway', outcome: 'error', statusCode: 502 };
  const client = { spanId: 'b', parentSpanId: 'a', kind: 'client', service: 'gateway', outcome: 'error', operation: 'GET /stock', statusCode: 503 };
  const server = { ...client, spanId: 'c', parentSpanId: 'b', service: 'stock', kind: 'server' };
  const trace = { outcome: 'error', hasRoot: true, spans: [root, client, server] };
  const hints = diagnosticHints(withEvidence(entry, trace, [{ level: 'error', code: 'STOCK_UNAVAILABLE' }]));
  assert.equal(hints.length, 3);
  assert.match(hints[1].evidence, /stock · GET \/stock · HTTP 503/);
  assert.match(hints[2].evidence, /STOCK_UNAVAILABLE/);
  const partial = diagnosticHints(withEvidence(entry, { ...trace, spans: [root, client], truncated: true }, []));
  assert.match(partial[1].evidence, /Outbound call from gateway/);
  assert.match(partial[1].action, /unknown/);
  assert.match(partial[2].evidence, /incomplete/);
});
