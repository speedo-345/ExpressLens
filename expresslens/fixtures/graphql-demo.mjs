/**
 * ExpressLens — Local GraphQL-over-HTTP Demo Fixture (fixtures/graphql-demo.mjs)
 *
 * Self-contained loopback GraphQL fixture (no MongoDB, no AI provider, no external deps).
 * Supports:
 *   query Product($id: ID!) { product(id: $id) { id name } }
 *
 * Special synthetic IDs:
 *   - "demo-1"    → HTTP 200 with { data: { product: { id: "demo-1", name: "Demo Widget" } } }
 *   - "partial-1" → HTTP 200 with BOTH partial data and GraphQL errors
 *   - "slow-1"    → Delays response (slowDelayMs) to test browser request timeouts
 */

import { randomBytes } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import express from 'express';
import expresslens, { createDiagnosticLogs, createTracing, TraceStore } from '../backend/index.js';

function listenLoopback(app, port = 0) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1', () => resolve(server));
    server.once('error', reject);
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

export async function startGraphQLFixture({
  accessKey = randomBytes(24).toString('hex'),
  port = 0,
  tracingEnabled = true,
  slowDelayMs = 1500,
} = {}) {
  const store = tracingEnabled ? new TraceStore() : null;
  const catalogTracing = tracingEnabled ? createTracing({ serviceName: 'catalog-service', store }) : null;
  const graphqlTracing = tracingEnabled ? createTracing({ serviceName: 'graphql-gateway', store }) : null;

  // Downstream local catalog service
  const catalogApp = express();
  if (catalogTracing) catalogApp.use(catalogTracing.middleware());
  catalogApp.get('/catalog/:id', async (req, res) => {
    const id = req.params.id;
    if (id === 'partial-1') {
      return res.status(503).json({ success: false, error: 'Inventory lookup unavailable.' });
    }
    res.json({ id, name: id === 'demo-1' ? 'Demo Widget' : `Widget ${id}`, inStock: true });
  });
  const catalogServer = await listenLoopback(catalogApp, 0);
  const catalogBase = `http://127.0.0.1:${catalogServer.address().port}`;

  const receivedRequests = [];

  const app = express();
  const diagnosticLogs = createDiagnosticLogs({ codes: ['INVENTORY_UNAVAILABLE'] });
  app.use(diagnosticLogs.middleware());
  app.use(express.json());
  if (graphqlTracing) app.use(graphqlTracing.middleware());

  app.post('/graphql', async (req, res) => {
    try {
      receivedRequests.push({
        headers: {
          contentType: req.get('content-type') || null,
          accept: req.get('accept') || null,
        },
        body: req.body,
      });

      const { query, variables, operationName } = req.body ?? {};
      res.setHeader('Content-Type', 'application/graphql-response+json; charset=utf-8');

      if (typeof query !== 'string' || !query.trim()) {
        return res.status(200).json({
          errors: [{ message: 'Query document is required.', extensions: { code: 'BAD_REQUEST' } }],
        });
      }
      if (variables !== undefined && (!variables || typeof variables !== 'object' || Array.isArray(variables))) {
        return res.status(200).json({
          errors: [{ message: 'Variables must be a JSON object.', extensions: { code: 'BAD_USER_INPUT' } }],
        });
      }

      const opMatch = query.match(/\b(?:query|mutation)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (operationName && opMatch && opMatch[1] !== operationName) {
        return res.status(200).json({
          errors: [{ message: `Unknown operation named '${operationName}'.`, extensions: { code: 'OPERATION_NOT_FOUND' } }],
        });
      }

      const id = typeof variables?.id === 'string' && variables.id.trim() ? variables.id.trim() : null;
      if (!id) {
        return res.status(200).json({
          errors: [{ message: 'Variable "$id" of required type "ID!" was not provided.', extensions: { code: 'BAD_USER_INPUT' } }],
        });
      }

      if (id === 'slow-1') {
        await new Promise((r) => setTimeout(r, slowDelayMs));
        if (res.writableEnded || res.destroyed) return;
      }

      if (id === 'partial-1') {
        const catUrl = `${catalogBase}/catalog/${encodeURIComponent(id)}`;
        const catRes = graphqlTracing
          ? await graphqlTracing.fetch(catUrl, {}, { operation: 'GET /catalog/:id', timeoutMs: 5000 })
          : await fetch(catUrl, { signal: AbortSignal.timeout(5000) });
        await catRes.body?.cancel();
        diagnosticLogs.record(res, { level: 'error', code: 'INVENTORY_UNAVAILABLE' });
        return res.status(200).json({
          data: {
            product: {
              id: 'partial-1',
              name: 'Partial Widget',
              inventory: null,
            },
          },
          errors: [
            {
              message: 'Inventory lookup failed for product.',
              path: ['product', 'inventory'],
              extensions: { code: 'INVENTORY_UNAVAILABLE', upstreamStatus: catRes.status },
            },
          ],
        });
      }

      const catUrl = `${catalogBase}/catalog/${encodeURIComponent(id)}`;
      const catRes = graphqlTracing
        ? await graphqlTracing.fetch(catUrl, {}, { operation: 'GET /catalog/:id', timeoutMs: 5000 })
        : await fetch(catUrl, { signal: AbortSignal.timeout(5000) });
      const product = await catRes.json();
      if (res.writableEnded || res.destroyed) return;
      return res.status(200).json({
        data: {
          product: {
            id: product.id,
            name: product.name,
          },
        },
      });
    } catch {
      if (!res.headersSent && !res.destroyed) {
        return res.status(502).json({
          errors: [{ message: 'Downstream catalog request failed.', extensions: { code: 'UPSTREAM_ERROR' } }],
        });
      }
    }
  });

  expresslens(app, {
    accessKey,
    diagnosticLogs,
    tracing: graphqlTracing,
  });

  const server = await listenLoopback(app, port);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  return {
    accessKey,
    authHeader: 'Basic ' + Buffer.from(`expresslens:${accessKey}`).toString('base64'),
    baseUrl,
    store,
    receivedRequests,
    close: async () => {
      await Promise.all([closeServer(server), closeServer(catalogServer)]);
      await Promise.all([graphqlTracing, catalogTracing].filter(Boolean).map((t) => t.shutdown()));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 3011;
  const accessKey = process.env.EXPRESSLENS_ACCESS_KEY || randomBytes(24).toString('hex');
  const fixture = await startGraphQLFixture({ accessKey, port });
  console.log('\nExpressLens GraphQL-over-HTTP Demo');
  console.log(`UI:       ${fixture.baseUrl}/docs/`);
  console.log(`Endpoint: POST ${fixture.baseUrl}/graphql`);
  console.log(`Username: expresslens`);
  console.log(`Password: ${fixture.accessKey}\n`);
}
