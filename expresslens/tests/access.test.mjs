import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import expresslens from '../backend/index.js';

async function host(t, accessKey) {
  const app = express();
  app.get('/health', (_req, res) => res.json({ ok: true }));
  expresslens(app, { accessKey });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, options) => fetch(base + path, { redirect: 'manual', ...options });
}

test('missing or blank access keys leave the explorer disabled', async t => {
  for (const key of [undefined, '   ']) {
    const request = await host(t, key);
    assert.equal((await request('/docs/')).status, 404);
    assert.equal((await request('/__expresslens_routes')).status, 404);
    assert.equal((await request('/health')).status, 200);
  }
});

test('the explorer protects its UI, assets and internal endpoints while the host controls its own routes', async t => {
  const key = randomUUID();
  const request = await host(t, key);
  const headers = { Authorization: 'Basic ' + Buffer.from('expresslens:' + key).toString('base64') };
  const docs = await request('/docs/', { headers });
  assert.equal(docs.status, 200);
  assert.match(docs.headers.get('cache-control'), /no-store/);
  const cookie = docs.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  const session = { Cookie: cookie.split(';')[0] };
  const asset = (await docs.text()).match(/src="(\/docs\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(asset);
  for (const path of ['/docs/', asset, '/__expresslens_routes', '/__expresslens_route_snapshot',
    '/__expresslens_export_yaml', '/__expresslens_analytics', '/__expresslens_cache_stats',
    '/__expresslens_logs/missing', '/__expresslens_traces/missing']) {
    assert.equal((await request(path)).status, 401, path);
  }
  for (const action of ['auth', 'analyze', 'ping', 'seed', 'fuzz']) {
    assert.equal((await request('/__expresslens_' + action, { method: 'POST' })).status, 401, action);
  }
  assert.equal((await request('/__expresslens_cache', { method: 'DELETE' })).status, 401);
  assert.equal((await request('/health')).status, 200);
  assert.equal((await request('/__expresslens_routes', { headers: session })).status, 200);
  assert.equal((await request('/__expresslens_routes', {
    headers: { ...session, Origin: 'https://example.invalid' },
  })).status, 403);
  assert.equal((await request('/__expresslens_auth', { method: 'POST', headers: session })).status, 503);
  const restarted = await host(t, key);
  assert.equal((await restarted('/__expresslens_routes', { headers: session })).status, 401);
});
