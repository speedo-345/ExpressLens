import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import expresslens from '../backend/index.js';

async function listen(app, t) {
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

test('seed validates the entire provider batch before sending any writes', async (t) => {
  let content;
  let providerCalls = 0;
  const provider = express();
  provider.post('/chat/completions', (_req, res) => {
    providerCalls++;
    res.json({ choices: [{ message: { content } }] });
  });
  const providerUrl = await listen(provider, t);

  const records = [];
  const app = express();
  app.post('/records', express.json(), (req, res) => {
    records.push(req.body);
    res.status(201).json(req.body);
  });
  const accessKey = 'seed-fixture-access';
  expresslens(app, {
    accessKey,
    ai: { baseURL: providerUrl, apiKey: 'seed-fixture-provider', model: 'fixture' },
  });
  const baseUrl = await listen(app, t);
  const seed = (count) => fetch(`${baseUrl}/__expresslens_seed`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`expresslens:${accessKey}`).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ rawCodeString: 'req.body.name', targetPath: '/records', method: 'POST', count }),
  });

  for (const count of [0, -1, 11, 1.5, '2abc', null, true]) {
    const response = await seed(count);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).success, false);
  }
  assert.equal(providerCalls, 0);

  for (const output of [
    'invalid JSON',
    'null',
    '{"payloads":{}}',
    '{"payloads":[{"name":"first"}]}',
    '{"payloads":[{"name":"first"},null]}',
    '{"payloads":[{"name":"first"},[]]}',
    '{"payloads":[{"name":"first"},"second"]}',
    '{"payloads":[{"name":"first"},{"name":"second"},{"name":"extra"}]}',
    JSON.stringify({ payloads: [{ name: 'first' }, { name: 'x'.repeat(101 * 1024) }] }),
  ]) {
    content = output;
    const response = await seed(2);
    assert.equal(response.status, 502);
    assert.equal((await response.json()).success, false);
    assert.deepEqual(records, []);
  }

  const expected = [{ name: 'first' }, { name: 'second' }];
  content = JSON.stringify({ payloads: expected });
  const response = await seed('2');
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.success, true);
  assert.deepEqual(result.report.map(({ status }) => status), [201, 201]);
  assert.deepEqual(records, expected);
});
