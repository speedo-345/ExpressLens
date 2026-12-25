/**
 * ExpressLens — Local REST Waterfall Demo Fixture (fixtures/waterfall-demo.mjs)
 *
 * Three local loopback Express services (no MongoDB, no AI provider, no external network):
 *   1. api-gateway          GET /api/demo/order-preview?sku=demo-1
 *   2. inventory-service    GET /inventory/:sku
 *   3. availability-service GET /availability/:sku
 *
 * Passing ?sku=fail-1 (or failAvailability: true) returns a controlled HTTP 503
 * from availability-service so the failing span stands out in the waterfall.
 */

import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import express from 'express';
import expresslens, { createTracing, TraceStore } from '../backend/index.js';

const SKU_RE = /^[a-zA-Z0-9_-]{1,32}$/;

function listenLoopback(app, port = 0) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => resolve(server));
    server.once('error', reject);
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

export async function startWaterfallFixture({
  accessKey = randomBytes(24).toString('hex'),
  port = 0,
  tracingEnabled = true,
  failAvailability = false,
  availabilityUninstrumented = false,
  availabilityDelayMs = 15,
  inventoryDelayMs = 10,
  maxTraces = 100,
  maxAgeMs = 5 * 60 * 1000,
  maxSpansPerTrace = 50,
} = {}) {
  const store = tracingEnabled ? new TraceStore({ maxTraces, maxAgeMs, maxSpansPerTrace }) : null;
  const gatewayTracing = tracingEnabled ? createTracing({ serviceName: 'api-gateway', store }) : null;
  const inventoryTracing = tracingEnabled ? createTracing({ serviceName: 'inventory-service', store }) : null;
  const promotionTracing = tracingEnabled ? createTracing({ serviceName: 'promotion-service', store }) : null;
  const availabilityTracing =
    tracingEnabled && !availabilityUninstrumented
      ? createTracing({ serviceName: 'availability-service', store })
      : null;

  // ── Optional Service: promotion-service (used by ?sku=diff-1 for Trace Diff) ─
  const promotionApp = express();
  if (promotionTracing) promotionApp.use(promotionTracing.middleware());
  promotionApp.get('/promotions/:sku', (req, res) => {
    res.json({ success: true, sku: req.params.sku, eligible: true, discountPercent: 10 });
  });
  const promotionServer = await listenLoopback(promotionApp, 0);
  const promotionBase = `http://127.0.0.1:${promotionServer.address().port}`;

  // ── Service 3: availability-service ─────────────────────────────────────────
  const availabilityApp = express();
  if (availabilityTracing) availabilityApp.use(availabilityTracing.middleware());
  const seenAvailabilityTraceparents = [];
  availabilityApp.get('/availability/:sku', async (req, res) => {
    seenAvailabilityTraceparents.push(req.headers.traceparent || null);
    if (availabilityDelayMs > 0) await new Promise((r) => setTimeout(r, availabilityDelayMs));
    const sku = req.params.sku;
    if (failAvailability || sku === 'fail-1' || sku === 'diff-1') {
      return res.status(503).json({
        success: false,
        error: 'Availability service temporarily unavailable.',
        code: 'AVAILABILITY_UNAVAILABLE',
      });
    }
    res.json({
      success: true,
      sku,
      available: true,
      warehouse: 'local-wh-1',
      quantity: 12,
    });
  });
  const availabilityServer = await listenLoopback(availabilityApp, 0);
  const availabilityBase = `http://127.0.0.1:${availabilityServer.address().port}`;

  // ── Service 2: inventory-service ────────────────────────────────────────────
  const inventoryApp = express();
  if (inventoryTracing) inventoryApp.use(inventoryTracing.middleware());
  inventoryApp.get('/inventory/:sku', async (req, res) => {
    const sku = req.params.sku;
    if (!SKU_RE.test(sku)) {
      return res.status(400).json({ success: false, error: 'Invalid SKU.' });
    }
    if (inventoryDelayMs > 0) await new Promise((r) => setTimeout(r, inventoryDelayMs));
    if (sku === 'diff-1') {
      const promoUrl = `${promotionBase}/promotions/${encodeURIComponent(sku)}`;
      const promoRes = inventoryTracing
        ? await inventoryTracing.fetch(promoUrl, {}, { operation: 'GET /promotions/:sku', timeoutMs: 5000 })
        : await fetch(promoUrl, { signal: AbortSignal.timeout(5000) });
      await promoRes.body?.cancel();
    }
    const availUrl = `${availabilityBase}/availability/${encodeURIComponent(sku)}`;
    const availRes = inventoryTracing
      ? await inventoryTracing.fetch(availUrl, {}, { operation: 'GET /availability/:sku', timeoutMs: 5000 })
      : await fetch(availUrl, { signal: AbortSignal.timeout(5000) });
    const availData = await availRes.json().catch(() => null);
    if (!availRes.ok) {
      return res.status(502).json({
        success: false,
        error: 'Downstream availability check failed.',
        upstreamStatus: availRes.status,
      });
    }
    res.json({
      success: true,
      sku,
      inStock: Boolean(availData?.available),
      quantity: availData?.quantity ?? 0,
      warehouse: availData?.warehouse ?? 'local-wh-1',
    });
  });
  const inventoryServer = await listenLoopback(inventoryApp, 0);
  const inventoryBase = `http://127.0.0.1:${inventoryServer.address().port}`;

  // ── Service 1: api-gateway + ExpressLens ────────────────────────────────────
  const gatewayApp = express();
  gatewayApp.use(express.json());
  if (gatewayTracing) gatewayApp.use(gatewayTracing.middleware());

  gatewayApp.get('/api/demo/order-preview', async (req, res) => {
    const rawSku = typeof req.query.sku === 'string' ? req.query.sku.trim() : 'demo-1';
    const sku = rawSku || 'demo-1';
    if (!SKU_RE.test(sku)) {
      return res.status(400).json({ success: false, error: 'Invalid sku query parameter.' });
    }
    const invUrl = `${inventoryBase}/inventory/${encodeURIComponent(sku)}`;
    const invRes = gatewayTracing
      ? await gatewayTracing.fetch(invUrl, {}, { operation: 'GET /inventory/:sku', timeoutMs: 5000 })
      : await fetch(invUrl, { signal: AbortSignal.timeout(5000) });
    const invData = await invRes.json().catch(() => null);
    if (!invRes.ok) {
      return res.status(502).json({
        success: false,
        error: 'Order preview could not verify inventory.',
        upstreamStatus: invRes.status,
      });
    }
    res.json({
      success: true,
      sku,
      preview: {
        canOrder: Boolean(invData?.inStock),
        availableQuantity: invData?.quantity ?? 0,
        warehouse: invData?.warehouse ?? null,
        estimatedUnitPrice: 499,
      },
    });
  });

  expresslens(gatewayApp, {
    accessKey,
    tracing: gatewayTracing,
  });

  const gatewayServer = await listenLoopback(gatewayApp, port);
  const gatewayBase = `http://127.0.0.1:${gatewayServer.address().port}`;

  return {
    accessKey,
    authHeader: 'Basic ' + Buffer.from(`expresslens:${accessKey}`).toString('base64'),
    gatewayBase,
    inventoryBase,
    availabilityBase,
    store,
    seenAvailabilityTraceparents,
    close: async () => {
      await Promise.all([
        closeServer(gatewayServer),
        closeServer(inventoryServer),
        closeServer(promotionServer),
        closeServer(availabilityServer),
      ]);
      await Promise.all(
        [gatewayTracing, inventoryTracing, promotionTracing, availabilityTracing].filter(Boolean).map((t) => t.shutdown())
      );
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3010;
  const accessKey = process.env.EXPRESSLENS_ACCESS_KEY || randomBytes(24).toString('hex');
  const fixture = await startWaterfallFixture({ accessKey, port });
  console.log('\nExpressLens REST Waterfall Demo');
  console.log(`UI:       ${fixture.gatewayBase}/docs/`);
  console.log(`Healthy:  ${fixture.gatewayBase}/api/demo/order-preview?sku=demo-1`);
  console.log(`Failure:  ${fixture.gatewayBase}/api/demo/order-preview?sku=fail-1`);
  console.log(`Username: expresslens`);
  console.log(`Password: ${fixture.accessKey}\n`);
}
