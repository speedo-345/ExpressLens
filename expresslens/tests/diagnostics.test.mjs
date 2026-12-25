import assert from 'node:assert/strict';
import test from 'node:test';
import { createDiagnosticLogs } from '../backend/index.js';
import { startGraphQLFixture } from '../fixtures/graphql-demo.mjs';
import { createCIReport, diagnosticEntry, filterDiagnostics, routeTemplate, withEvidence } from '../frontend/src/diagnostics.mjs';
import { evaluateChecks } from '../frontend/src/response-checks.mjs';

test('diagnostics filters combine route, protocol, method, outcome and age', () => {
  const template = routeTemplate([{ method: 'GET', path: '/users/:id' }], 'GET', '/users/private-value');
  assert.equal(template, '/users/:id');
  assert.equal(routeTemplate([], 'GET', '/users/private-value'), null);
  const entry = diagnosticEntry({ path: '/users/private-value', template, method: 'GET', protocol: 'HTTP', status: 200 });
  const failed = withEvidence(entry, { outcome: 'error' }, []);
  const timedOut = diagnosticEntry({ method: 'POST', path: '/graphql', protocol: 'GraphQL', kind: 'timeout' });
  const entries = [entry, failed, timedOut];
  const filters = { route: ':id', protocol: 'HTTP', method: 'GET', outcome: 'Failed', minutes: 5 };
  assert.deepEqual(filterDiagnostics(entries, filters), [failed]);
  assert.deepEqual(filterDiagnostics(entries, filters, failed.timestamp + 301000), []);
  assert.deepEqual(filterDiagnostics(entries, { outcome: 'Passed' }), [entry]);
  assert.deepEqual(timedOut.failures, ['Timeout']);
});

test('CI report contains failed checks without paths, values, bodies, headers or free-form messages', () => {
  const secret = 'fixture-private-value';
  const body = { token: secret };
  const checks = evaluateChecks([{ type: 'field_equals', path: 'token', expected: 'other-secret' }], {
    httpStatus: 200, hasJson: true, json: body,
  });
  const entry = diagnosticEntry({
    method: 'POST', protocol: 'GraphQL', path: '/graphql?token=' + secret, template: '/graphql',
    status: 200, elapsed: 22, body: JSON.stringify(body), checks, kind: 'partial',
    headers: new Headers({ authorization: secret, cookie: secret }),
  });
  const result = withEvidence(entry, {
    outcome: 'error', truncated: false,
    spans: [{ service: 'inventory', operation: 'GET /inventory/:id', error: secret, statusCode: 503, outcome: 'error' }],
  }, [{ level: 'error', code: 'LOOKUP_FAILED', message: secret, timestamp: 0 }]);
  const report = createCIReport([result, { failures: [] }]);
  assert.equal(report.failures.length, 1);
  assert.deepEqual(report.failures[0].failedChecks, [{ index: 1, type: 'field_equals' }]);
  assert.equal(report.failures[0].trace.spans[0].statusCode, 503);
  assert.equal(report.failures[0].logs[0].code, 'LOOKUP_FAILED');
  assert.doesNotMatch(JSON.stringify(report), /fixture-private-value|other-secret|token|cookie|authorization/);
});

test('host events are scoped by request and trace, authenticated, and isolated across parallel requests', async t => {
  const fixture = await startGraphQLFixture();
  t.after(() => fixture.close());
  const send = id => fetch(fixture.baseUrl + '/graphql', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: 'query Product { product { id } }', variables: { id } }),
  });
  const [failed, healthy] = await Promise.all([send('partial-1'), send('demo-1')]);
  await Promise.all([failed.json(), healthy.json()]);
  const url = id => fixture.baseUrl + '/__expresslens_logs/' + id;
  const headers = { Authorization: fixture.authHeader };
  const requestId = failed.headers.get('x-expresslens-request-id');
  const traceId = failed.headers.get('x-expresslens-trace-id');
  assert.equal((await fetch(url(requestId))).status, 401);
  assert.equal((await fetch(url(requestId), { headers: { ...headers, Origin: 'https://example.invalid' } })).status, 403);
  assert.equal((await fetch(url('invalid'), { headers })).status, 400);
  const read = async id => (await (await fetch(url(id), { headers })).json()).events;
  const events = await read(requestId);
  assert.equal(events.length, 1);
  assert.equal(events[0].code, 'INVENTORY_UNAVAILABLE');
  assert.deepEqual(await read(traceId), events);
  assert.deepEqual(await read(healthy.headers.get('x-expresslens-request-id')), []);
});

test('log store drops unapproved fields and events, bounds retention, and expires old entries', t => {
  const clock = t.mock.method(Date, 'now', () => 1000);
  const logs = createDiagnosticLogs({ codes: ['TEST_EVENT'] });
  const res = { getHeader: name => name === 'X-ExpressLens-Request-Id' ? 'request' : undefined };
  assert.equal(logs.record(res, { level: 'info', code: 'UNAPPROVED' }), false);
  for (let i = 0; i < 501; i++) logs.record(res, { level: 'info', code: 'TEST_EVENT', message: 'private' });
  assert.equal(logs.read('request').length, 500);
  assert.deepEqual(logs.read('request')[0], { level: 'info', code: 'TEST_EVENT', timestamp: 1000 });
  clock.mock.mockImplementation(() => 301001);
  assert.deepEqual(logs.read('request'), []);
});
