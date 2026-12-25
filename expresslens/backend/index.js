/**
 * ExpressLens — Core Middleware (backend/index.js)
 *
 * Usage (one line in your server):
 *   import expresslens from './backend/index.js';
 *   expresslens(app, { accessKey: process.env.EXPRESSLENS_ACCESS_KEY });
 *
 * Serves:
 *   GET  /docs                       → Pre-built React UI
 *   GET  /__expresslens_routes        → All extracted routes (JSON)
 *   POST /__expresslens_analyze       → AI payload generator
 *   POST /__expresslens_ping          → Latency data recorder
 *   GET  /__expresslens_analytics     → Per-route latency stats
 *   GET  /__expresslens_export_yaml   → Download OpenAPI YAML
 *   GET  /__expresslens_cache_stats   → Disk cache metadata
 */

import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

import { ProviderError, analyzeRoute, generateFuzzPayloads, analyzeFuzzResults, generateSeedPayloads } from './llm.js';
import { getCached, setCached, getDiskCacheStats, clearDiskCache } from './local-cache.js';
import { isValidLatency, recordLatency, getAllStats, getStats } from './analytics.js';
import { generateOpenAPIYaml } from './export-yaml.js';
export { createTracing, TraceStore } from './tracing.js';
export { createDiagnosticLogs } from './diagnostic-logs.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const INTERNAL_PATH = /^\/(?:docs(?=\/|$)|__expresslens_[^/]+)/i;
const lensRouters = new WeakSet();

function authorize(accessKey) {
  const digest = (value) => crypto.createHash('sha256').update(value).digest();
  const expected = digest(Buffer.from(`expresslens:${accessKey}`).toString('base64'));
  const session = crypto.randomBytes(32).toString('hex');
  const expectedSession = digest(session);

  return (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const credentials = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(req.get('authorization') || '');
    const cookie = /(?:^|;\s*)expresslens_session=([a-f0-9]{64})(?:;|$)/.exec(req.get('cookie') || '');
    const validCredentials = credentials && crypto.timingSafeEqual(digest(credentials[1]), expected);
    const validSession = cookie && crypto.timingSafeEqual(digest(cookie[1]), expectedSession);
    const origin = req.get('origin');
    if (['same-site', 'cross-site'].includes(req.get('sec-fetch-site')) ||
        (origin && origin !== `${req.protocol}://${req.get('host')}`)) {
      return res.status(403).json({ success: false, error: 'Cross-origin request denied.' });
    }
    if (!validCredentials && !validSession) {
      return res.set('WWW-Authenticate', 'Basic realm="ExpressLens", charset="UTF-8"')
        .status(401).json({ success: false, error: 'ExpressLens authentication required.' });
    }
    if (validCredentials && !validSession) {
      res.cookie('expresslens_session', session, {
        httpOnly: true, sameSite: 'strict', secure: req.secure,
      });
    }
    next();
  };
}

function localRequestTarget(app, req, targetPath, method) {
  if (!['POST', 'PUT', 'PATCH'].includes(method) ||
      typeof targetPath !== 'string' || !/^\/(?:[A-Za-z0-9_~-]+\/)*[A-Za-z0-9_~-]*$/.test(targetPath) ||
      INTERNAL_PATH.test(targetPath) || !req.socket.localPort) {
    return null;
  }

  const route = (app._router ?? app.router)?.stack.find((layer) =>
    layer.route?.path === targetPath && layer.route.methods[method.toLowerCase()]
  );
  if (!route) return null;

  const loopback = req.socket.localAddress === '::1' ? '[::1]' : '127.0.0.1';
  return `http://${loopback}:${req.socket.localPort}${targetPath}`;
}

/**
 * extractRoutes
 * Uses JavaScript Reflection to dive into Express's internal router stack
 * and extract all user-defined routes with method, path, and raw handler source.
 *
 * @param {object} app - The Express app instance
 * @returns {Array}    - Array of { method, path, rawCodeString, id }
 */
function express4MountPath(layer) {
  if (layer.regexp?.fast_slash) return '';
  const suffix = String.raw`\/?(?=\/|$)`;
  const source = layer.regexp?.source;
  if (!source?.startsWith('^') || !source.endsWith(suffix)) return null;

  let key = 0;
  const mount = source.slice(1, -suffix.length)
    .replaceAll(String.raw`(?:\/([^/]+?))`, () => `/:${layer.keys[key++]?.name ?? ''}`)
    .replaceAll(String.raw`\/`, '/');
  return key === layer.keys.length && /^\/(?:[\w~-]+|:\w+)(?:\/(?:[\w~-]+|:\w+))*$/.test(mount)
    ? mount
    : null;
}

function extractRoutes(app, { reflect = true, onGap = () => {} } = {}) {
  const routes = [];
  const seen = new Map();

  function walk(stack, prefix = '', ancestors = new Set()) {
    if (ancestors.has(stack)) {
      onGap('cyclic-router', prefix);
      return;
    }
    const nextAncestors = new Set(ancestors).add(stack);

    for (const layer of stack) {
      if (!layer.route) {
        if (lensRouters.has(layer.handle)) continue;
        if (Array.isArray(layer.handle?.stack)) {
          const mount = express4MountPath(layer);
          if (mount === null) onGap('unsupported-router-mount', prefix);
          else walk(layer.handle.stack, prefix + mount, nextAncestors);
        } else if (layer.handle?.name === 'mounted_app') {
          onGap('mounted-sub-app', prefix);
        }
        continue;
      }

      const paths = [layer.route.path].flat();
      const methods = layer.route.methods._all
        ? ['delete', 'get', 'head', 'options', 'patch', 'post', 'put', 'trace']
        : Object.keys(layer.route.methods);

      for (const path of paths) {
        if (typeof path !== 'string' || !path.startsWith('/')) {
          onGap('unsupported-route-path', prefix);
          continue;
        }
        const routePath = prefix && path === '/' ? prefix : prefix + path;
        if (INTERNAL_PATH.test(routePath)) continue;

        for (const verb of methods) {
          const method = verb.toUpperCase();
          const id = `${method}_${encodeURIComponent(routePath)}`;
          if (!reflect) {
            if (!seen.has(id)) {
              const route = { method, path: routePath };
              seen.set(id, route);
              routes.push(route);
            }
            continue;
          }
          const handlers = layer.route.stack.filter((handler) => !handler.method || handler.method === verb);
          const rawCodeString = handlers.map(({ handle }) => Function.prototype.toString.call(handle))
            .join('\n\n// Next Middleware\n');
          const isFileRoute = /\breq\.files?\b/.test(rawCodeString) ||
            handlers.some(({ handle }) => handle.name === 'multerMiddleware');
          const existing = seen.get(id);
          if (existing) {
            existing.rawCodeString += `\n\n// Next Route\n${rawCodeString}`;
            existing.isFileRoute ||= isFileRoute;
          } else {
            const route = { method, path: routePath, rawCodeString, isFileRoute, id };
            seen.set(id, route);
            routes.push(route);
          }
        }
      }
    }
  }

  walk((app._router ?? app.router)?.stack ?? []);
  return routes;
}

/**
 * generateCodeHash
 * Generates an MD5 hash of a code string.
 */
function generateCodeHash(codeStr) {
  return crypto.createHash('md5').update(codeStr || '').digest('hex');
}

function sendProviderError(res, error) {
  if (error instanceof ProviderError) {
    if (error.retryAfter && /^\d+$/.test(error.retryAfter)) res.set('Retry-After', error.retryAfter);
    return res.status(error.status).json({ success: false, error: error.message });
  }
  return res.status(500).json({ success: false, error: 'ExpressLens could not complete the request.' });
}

/**
 * expresslens (default export)
 * The plug-and-play middleware factory.
 * Call this AFTER all your routes are registered.
 *
 * @param {object} app     - Your Express app instance
 * @param {object} options - { accessKey, ai, groqApiKey, groqModel, jwtSecret }
 */
export default function expresslens(app, options = {}) {
  const { ai, groqApiKey, groqModel, jwtSecret, accessKey, tracing, diagnosticLogs } = options;
  const activeTracing = tracing && tracing.enabled && typeof tracing.getTrace === 'function' ? tracing : null;
  if (typeof accessKey !== 'string' || !accessKey.trim()) {
    console.warn('[ExpressLens] Disabled. Configure an accessKey to mount ExpressLens.');
    return;
  }

  const router = express.Router();
  lensRouters.add(router);
  router.use(INTERNAL_PATH, authorize(accessKey));

  // Fallback to legacy groqApiKey if ai object is not provided
  const aiConfig = {
    baseURL: ai?.baseURL || 'https://api.groq.com/openai/v1',
    apiKey: ai?.apiKey || groqApiKey,
    model: ai?.model || groqModel || 'llama-3.3-70b-versatile'
  };

  if (!aiConfig.apiKey || aiConfig.apiKey === 'YOUR_GROQ_API_KEY_HERE') {
    console.warn('\n⚠️  [ExpressLens] No AI API key provided. AI generation disabled.\n');
  }
  if (!jwtSecret) {
    console.warn('\n⚠️  [ExpressLens] No jwtSecret provided. JWT Auto-Signer disabled.\n');
  }

  // ── Serve pre-built React UI ──────────────────────────────────────────────
  const uiDistPath = path.join(__dirname, '..', 'frontend', 'dist');
  router.use('/docs', express.static(uiDistPath));
  router.get(/^\/docs\/.*$/i, (_req, res) => {
    res.sendFile(path.join(uiDistPath, 'index.html'));
  });

  // ── GET /__expresslens_routes — Route Extractor ───────────────────────────
  router.get('/__expresslens_routes', async (req, res) => {
    try {
      const routes = extractRoutes(app);
      // Attach cache & analytics metadata to each route
      const enriched = await Promise.all(
        routes.map(async (r) => {
          const currentCodeHash = generateCodeHash(r.rawCodeString);
          const cached = await getCached(r.id, currentCodeHash, { touch: false });
          const stats = getStats(r.id);
          return {
            ...r,
            isCached: cached !== null,
            latency: stats,
          };
        })
      );
      res.json({ success: true, routes: enriched });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  router.get('/__expresslens_route_snapshot', (_req, res) => {
    const gaps = new Map();
    const routes = extractRoutes(app, {
      reflect: false,
      onGap(reason, prefix) {
        const key = JSON.stringify([reason, prefix]);
        const gap = gaps.get(key) ?? { reason, prefix: prefix || '/', count: 0 };
        gap.count++;
        gaps.set(key, gap);
      },
    });
    routes.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
    const orderedGaps = [...gaps.values()].sort((a, b) =>
      a.prefix.localeCompare(b.prefix) || a.reason.localeCompare(b.reason));
    res.json({ format: 'expresslens-route-snapshot', version: 1, routes, gaps: orderedGaps });
  });

  // ── POST /__expresslens_analyze — AI Payload Generator ────────────────────
  router.post('/__expresslens_analyze', express.json(), async (req, res) => {
    const { rawCodeString, routeId, globalContext } = req.body ?? {};

    if (!rawCodeString) {
      return res.status(400).json({ success: false, error: 'rawCodeString is required' });
    }

    if (!aiConfig.apiKey || aiConfig.apiKey === 'YOUR_GROQ_API_KEY_HERE') {
      return res.status(503).json({
        success: false,
        error: 'AI API key not configured.',
      });
    }

    try {
      const currentCodeHash = generateCodeHash(rawCodeString);

      // Check disk cache first — avoids redundant Gemini calls
      // Bypass cache if we have globalContext to ensure contextual generation works
      const hasContext = globalContext && Object.keys(globalContext).length > 0;
      if (routeId && !hasContext) {
        const cached = await getCached(routeId, currentCodeHash);
        if (cached) {
          console.log(`[ExpressLens] ⚡ Disk cache hit: ${routeId}`);
          return res.json({ success: true, payload: cached.payload, fromCache: true });
        }
      }

      // Call AI (llm.js handles the generic fetch + JSON cleanup)
      const payload = await analyzeRoute(rawCodeString, routeId, aiConfig, globalContext);

      // Persist to disk so future restarts still have the payload
      if (routeId && !hasContext) {
        await setCached(routeId, payload, currentCodeHash);
      }

      res.json({ success: true, payload, fromCache: false });
    } catch (err) {
      sendProviderError(res, err);
    }
  });

  // ── POST /__expresslens_ping — Latency Recorder ───────────────────────────
  // The React UI fires this after every "Send Request" with the measured RTT.
  router.post('/__expresslens_ping', express.json(), (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const { routeId, latencyMs } = body;
    if (typeof routeId !== 'string' || !routeId.trim()) {
      return res.status(400).json({ success: false, error: 'A valid routeId is required.' });
    }
    if (!isValidLatency(latencyMs)) {
      return res.status(400).json({ success: false, error: 'latencyMs must be a finite nonnegative number.' });
    }
    const knownRouteIds = new Set(
      extractRoutes(app, { reflect: false }).map((route) => `${route.method}_${encodeURIComponent(route.path)}`)
    );
    if (!knownRouteIds.has(routeId)) {
      return res.status(400).json({ success: false, error: 'Unknown routeId.' });
    }
    recordLatency(routeId, latencyMs);
    res.json({ success: true });
  });

  // ── GET /__expresslens_analytics — Latency Stats ──────────────────────────
  router.get('/__expresslens_analytics', (_req, res) => {
    res.json({ success: true, stats: getAllStats() });
  });

  router.get('/__expresslens_logs/:id', (req, res) => {
    if (!diagnosticLogs) return res.status(404).json({ success: false, error: 'Host logs disabled.' });
    const { id } = req.params;
    if (!/^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(id)) {
      return res.status(400).json({ success: false, error: 'Invalid correlation ID.' });
    }
    res.json({ success: true, events: diagnosticLogs.read(id) });
  });

  // ── GET /__expresslens_traces/:traceId — Waterfall Trace Reader ───────────
  router.get('/__expresslens_traces/:traceId', (req, res) => {
    if (!activeTracing) {
      return res.status(404).json({
        success: false,
        status: 'disabled',
        error: 'Tracing is disabled.',
      });
    }
    const result = activeTracing.getTrace(req.params.traceId);
    if (result.status === 'invalid') {
      return res.status(400).json({
        success: false,
        status: 'invalid',
        error: 'Invalid trace ID.',
      });
    }
    if (result.status === 'expired' || result.status === 'evicted') {
      return res.status(404).json({
        success: false,
        status: result.status,
        error: `Trace ${result.status} from in-memory store.`,
      });
    }
    if (result.status !== 'ok') {
      return res.status(404).json({
        success: false,
        status: 'not_found',
        error: 'Trace not found.',
      });
    }
    return res.json({ success: true, trace: result.trace });
  });

  // ── GET /__expresslens_export_yaml — Swagger Download ─────────────────────
  router.get('/__expresslens_export_yaml', async (req, res) => {
    try {
      const routes = extractRoutes(app);

      // Collect any cached AI payloads to embed as examples
      const cachedPayloads = {};
      for (const route of routes) {
        const currentCodeHash = generateCodeHash(route.rawCodeString);
        const cached = await getCached(route.id, currentCodeHash, { touch: false });
        if (cached) cachedPayloads[route.id] = cached.payload;
      }

      const serverUrl = `${req.protocol}://${req.get('host')}`;
      const yamlString = generateOpenAPIYaml(routes, serverUrl, cachedPayloads);

      res.setHeader('Content-Type', 'application/yaml');
      res.setHeader('Content-Disposition', 'attachment; filename="expresslens-openapi.yaml"');
      res.send(yamlString);
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ── GET /__expresslens_cache_stats — Cache Metadata ──────────────────────
  router.get('/__expresslens_cache_stats', async (_req, res) => {
    try {
      const stats = await getDiskCacheStats();
      res.json({ success: true, stats });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ── POST /__expresslens_auth — JWT Auto-Signer ───────────────────────────
  router.post('/__expresslens_auth', express.json(), (req, res) => {
    if (!jwtSecret) {
      return res.status(503).json({ 
        success: false, 
        error: 'No jwtSecret configured in ExpressLens options. Please pass { jwtSecret: process.env.JWT_SECRET } to expresslens(app, options).' 
      });
    }

    try {
      const { payload } = req.body;
      if (!payload || typeof payload !== 'object') {
        return res.status(400).json({ success: false, error: 'Invalid payload.' });
      }

      // Generate a token valid for 24 hours
      const token = jwt.sign(payload, jwtSecret, { expiresIn: '24h' });
      res.json({ success: true, token });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ── DELETE /__expresslens_cache — Clear Cache ─────────────────────────────
  router.delete('/__expresslens_cache', async (_req, res) => {
    try {
      await clearDiskCache();
      res.json({ success: true, message: 'Disk cache cleared.' });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ── POST /__expresslens_fuzz — Chaos Fuzzer ─────────────────────────────
  router.post('/__expresslens_fuzz', express.json(), async (req, res) => {
    try {
      const { rawCodeString, routeId, targetPath, method, numPayloads, jwtToken } = req.body ?? {};
      if (!rawCodeString || !targetPath || !method) {
        return res.status(400).json({ success: false, error: 'Missing route parameters for fuzzing' });
      }

      const targetUrl = localRequestTarget(app, req, targetPath, method);
      if (!targetUrl) {
        return res.status(400).json({ success: false, error: 'Select a registered static POST, PUT, or PATCH route.' });
      }

      if (!aiConfig.apiKey || aiConfig.apiKey === 'YOUR_GROQ_API_KEY_HERE') {
        return res.status(503).json({
          success: false,
          error: 'AI API key not configured.',
        });
      }

      console.log(`\n[ExpressLens/Fuzz] 🔥 Generating fuzz payloads via AI for: ${routeId}`);
      const fuzzPayloads = await generateFuzzPayloads(rawCodeString, aiConfig, numPayloads);

      const report = [];

      for (let i = 0; i < fuzzPayloads.length; i++) {
        const payload = fuzzPayloads[i];
        const label = payload._fuzzLabel || `Fuzz #${i + 1}`;

        // Remove the meta-label before sending
        const cleanPayload = { ...payload };
        delete cleanPayload._fuzzLabel;

        const reqHeaders = { 'Content-Type': 'application/json' };
        if (jwtToken) {
          reqHeaders['Authorization'] = `Bearer ${jwtToken}`;
        }

        try {
          const fuzzRes = await fetch(targetUrl, {
            method,
            redirect: 'error',
            signal: AbortSignal.timeout(5000),
            headers: reqHeaders,
            body: JSON.stringify(cleanPayload),
          });

          const statusCode = fuzzRes.status;
          let verdict;
          if (statusCode >= 500) {
            verdict = 'Server error';
          } else if (statusCode >= 400) {
            verdict = 'Request rejected';
          } else {
            verdict = 'Request accepted';
          }

          const responseText = await fuzzRes.text();
          let responseBody = responseText || null;
          if (responseText && fuzzRes.headers.get('content-type')?.includes('json')) {
            try {
              responseBody = JSON.parse(responseText);
            } catch {
              // Keep the response text when the server labels it as invalid JSON.
            }
          }

          report.push({
            index: i + 1,
            label,
            payload: cleanPayload,
            statusCode,
            verdict,
            response: responseBody,
          });
        } catch (fetchErr) {
          report.push({
            index: i + 1,
            label,
            payload: cleanPayload,
            statusCode: 0,
            verdict: 'Request failed',
            response: { error: fetchErr.message },
          });
        }
      }

      console.log(`[ExpressLens/Fuzz] 🧠 Generating security analysis report...`);
      const analysis = await analyzeFuzzResults(rawCodeString, report, aiConfig)
        .catch(() => 'AI summary unavailable. The request results are shown below.');

      console.log(`[ExpressLens/Fuzz] ✅ Fuzz complete — ${report.length} payloads tested`);
      res.json({ success: true, report, analysis });
    } catch (err) {
      sendProviderError(res, err);
    }
  });

  // ── POST /__expresslens_seed — AI Data Seeder ─────────────────────────────
  router.post('/__expresslens_seed', express.json(), async (req, res) => {
    try {
      const { rawCodeString, targetPath, method, count = 5, jwtToken } = req.body ?? {};
      const seedCount = typeof count === 'string' && /^\d+$/.test(count.trim())
        ? Number(count)
        : count;

      if (typeof rawCodeString !== 'string' || !rawCodeString.trim() || !targetPath || !method) {
        return res.status(400).json({ success: false, error: 'Missing parameters for seeding' });
      }
      if (!Number.isInteger(seedCount) || seedCount < 1 || seedCount > 10) {
        return res.status(400).json({ success: false, error: 'Seed count must be an integer from 1 to 10.' });
      }

      const targetUrl = localRequestTarget(app, req, targetPath, method);
      if (!targetUrl) {
        return res.status(400).json({ success: false, error: 'Select a registered static POST, PUT, or PATCH route.' });
      }
      if (!aiConfig.apiKey || aiConfig.apiKey === 'YOUR_GROQ_API_KEY_HERE') {
        return res.status(503).json({ success: false, error: 'AI API key not configured.' });
      }

      console.log(`[ExpressLens/Seed] 🌱 Generating ${seedCount} seed payloads...`);
      const payloads = await generateSeedPayloads(rawCodeString, seedCount, aiConfig);

      const report = [];

      // Send validated records in order within this batch.
      for (const payload of payloads) {
        const reqHeaders = { 'Content-Type': 'application/json' };
        if (jwtToken) {
          reqHeaders['Authorization'] = `Bearer ${jwtToken}`;
        }

        try {
          const fetchRes = await fetch(targetUrl, {
            method,
            redirect: 'error',
            signal: AbortSignal.timeout(5000),
            headers: reqHeaders,
            body: JSON.stringify(payload),
          });
          
          const responseJson = await fetchRes.json().catch(() => null);
          if (!fetchRes.ok) {
            console.error(`[ExpressLens/Seed] Request returned HTTP ${fetchRes.status}.`);
          }
          
          report.push({
            payload,
            status: fetchRes.status,
            success: fetchRes.ok,
            response: responseJson
          });
        } catch (err) {
          report.push({
            payload,
            status: 0,
            error: err.message,
            success: false
          });
        }
      }

      console.log(`[ExpressLens/Seed] ✅ Seed complete — ${report.filter(r => r.success).length} successful`);
      res.json({ success: true, report });
    } catch (err) {
      sendProviderError(res, err);
    }
  });


  app.use(router);

  console.log('✅ [ExpressLens] Middleware mounted.');
  console.log('   → UI:        /docs');
  console.log('   → Routes:    /__expresslens_routes');
  console.log('   → AI:        /__expresslens_analyze');
  console.log('   → Fuzz:      /__expresslens_fuzz');
  console.log('   → Analytics: /__expresslens_analytics');
  console.log('   → Export:    /__expresslens_export_yaml\n');
}
