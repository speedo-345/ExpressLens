/**
 * ExpressLens — Core Middleware (backend/index.js)
 *
 * Usage (one line in your server):
 *   import expresslens from './backend/index.js';
 *   expresslens(app, { geminiApiKey: 'YOUR_KEY' });
 *
 * Serves:
 *   GET  /docs                       → Pre-built React UI
 *   GET  /__expresslens_routes        → All extracted routes (JSON)
 *   POST /__expresslens_analyze       → AI payload generator (Gemini)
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

import { analyzeRoute, generateFuzzPayloads, analyzeFuzzResults, generateSeedPayloads } from './llm.js';
import { getCached, setCached, getDiskCacheStats, clearDiskCache } from './local-cache.js';
import { recordLatency, getAllStats, getStats } from './analytics.js';
import { generateOpenAPIYaml } from './export-yaml.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ── Internal route paths (excluded from reflection) ───────────────────────────
const INTERNAL_PATHS = [
  '/docs',
  '/__expresslens_routes',
  '/__expresslens_analyze',
  '/__expresslens_fuzz',
  '/__expresslens_ping',
  '/__expresslens_analytics',
  '/__expresslens_export_yaml',
  '/__expresslens_cache_stats',
  '/__expresslens_auth',
  '/__expresslens_seed',
];

/**
 * extractRoutes
 * Uses JavaScript Reflection to dive into Express's internal router stack
 * and extract all user-defined routes with method, path, and raw handler source.
 *
 * @param {object} app - The Express app instance
 * @returns {Array}    - Array of { method, path, rawCodeString, id }
 */
function extractRoutes(app) {
  const routes = [];
  const stack = app._router ? app._router.stack : [];

  stack.forEach((layer) => {
    if (!layer.route) return;

    const routePath = layer.route.path;
    if (INTERNAL_PATHS.some((p) => routePath.startsWith(p.replace('*', '')))) return;

    const methodsMap = {};

    layer.route.stack.forEach((routeLayer) => {
      const method = routeLayer.method.toUpperCase();
      const handlerStr = routeLayer.handle.toString();
      
      if (!methodsMap[method]) {
        methodsMap[method] = {
          rawCodeString: handlerStr,
          isFileRoute: handlerStr.includes('req.file') || handlerStr.includes('req.files') || routeLayer.handle.name === 'multerMiddleware'
        };
      } else {
        methodsMap[method].rawCodeString += '\n\n// Next Middleware\n' + handlerStr;
        if (handlerStr.includes('req.file') || handlerStr.includes('req.files') || routeLayer.handle.name === 'multerMiddleware') {
          methodsMap[method].isFileRoute = true;
        }
      }
    });

    Object.keys(methodsMap).forEach(method => {
      routes.push({
        method,
        path: routePath,
        rawCodeString: methodsMap[method].rawCodeString,
        isFileRoute: methodsMap[method].isFileRoute,
        id: `${method}_${routePath.replace(/\//g, '_').replace(/^_/, '').replace(/:/g, '')}`,
      });
    });
  });

  return routes;
}

/**
 * generateCodeHash
 * Generates an MD5 hash of a code string.
 */
function generateCodeHash(codeStr) {
  return crypto.createHash('md5').update(codeStr || '').digest('hex');
}

/**
 * expresslens (default export)
 * The plug-and-play middleware factory.
 * Call this AFTER all your routes are registered.
 *
 * @param {object} app     - Your Express app instance
 * @param {object} options - { groqApiKey, groqModel, jwtSecret }
 */
export default function expresslens(app, options = {}) {
  const { ai, groqApiKey, groqModel, jwtSecret } = options;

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
  app.use('/docs', express.static(uiDistPath));
  app.get('/docs/*', (_req, res) => {
    res.sendFile(path.join(uiDistPath, 'index.html'));
  });

  // ── GET /__expresslens_routes — Route Extractor ───────────────────────────
  app.get('/__expresslens_routes', async (req, res) => {
    try {
      const routes = extractRoutes(app);
      // Attach cache & analytics metadata to each route
      const enriched = await Promise.all(
        routes.map(async (r) => {
          const currentCodeHash = generateCodeHash(r.rawCodeString);
          const cached = await getCached(r.id, currentCodeHash);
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

  // ── POST /__expresslens_analyze — AI Payload Generator ────────────────────
  app.post('/__expresslens_analyze', express.json(), async (req, res) => {
    const { rawCodeString, routeId, globalContext } = req.body;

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
      if (routeId) {
        await setCached(routeId, payload, currentCodeHash);
      }

      res.json({ success: true, payload, fromCache: false });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ── POST /__expresslens_ping — Latency Recorder ───────────────────────────
  // The React UI fires this after every "Send Request" with the measured RTT.
  app.post('/__expresslens_ping', express.json(), (req, res) => {
    const { routeId, latencyMs } = req.body;
    if (routeId && typeof latencyMs === 'number') {
      recordLatency(routeId, latencyMs);
    }
    res.json({ success: true });
  });

  // ── GET /__expresslens_analytics — Latency Stats ──────────────────────────
  app.get('/__expresslens_analytics', (_req, res) => {
    res.json({ success: true, stats: getAllStats() });
  });

  // ── GET /__expresslens_export_yaml — Swagger Download ─────────────────────
  app.get('/__expresslens_export_yaml', async (req, res) => {
    try {
      const routes = extractRoutes(app);

      // Collect any cached AI payloads to embed as examples
      const cachedPayloads = {};
      for (const route of routes) {
        const currentCodeHash = generateCodeHash(route.rawCodeString);
        const cached = await getCached(route.id, currentCodeHash);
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
  app.get('/__expresslens_cache_stats', async (_req, res) => {
    try {
      const stats = await getDiskCacheStats();
      res.json({ success: true, stats });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ── POST /__expresslens_auth — JWT Auto-Signer ───────────────────────────
  app.post('/__expresslens_auth', express.json(), (req, res) => {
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
  app.delete('/__expresslens_cache', async (_req, res) => {
    try {
      await clearDiskCache();
      res.json({ success: true, message: 'Disk cache cleared.' });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ── POST /__expresslens_fuzz — Chaos Fuzzer ─────────────────────────────
  app.post('/__expresslens_fuzz', express.json(), async (req, res) => {
    try {
      const { rawCodeString, routeId, targetPath, method, numPayloads, jwtToken } = req.body;
      if (!rawCodeString || !targetPath || !method) {
        return res.status(400).json({ success: false, error: 'Missing route parameters for fuzzing' });
      }

      // Only fuzz endpoints with a body
      if (method === 'GET' || method === 'DELETE') {
        return res.json({ 
          success: false, 
          error: `${method} endpoints typically don't have bodies to fuzz in this context.` 
        });
      }

      if (!aiConfig.apiKey || aiConfig.apiKey === 'YOUR_GROQ_API_KEY_HERE') {
        return res.status(503).json({
          success: false,
          error: 'AI API key not configured.',
        });
      }

      console.log(`\n[ExpressLens/Fuzz] 🔥 Generating fuzz payloads via AI for: ${routeId}`);
      const fuzzPayloads = await generateFuzzPayloads(rawCodeString, aiConfig, numPayloads);

      // Step 2: Fire each payload at the target URL and collect results
      const serverBase = `${req.protocol}://${req.get('host')}`;
      const targetUrl = `${serverBase}${targetPath}`;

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
            method: method.toUpperCase(),
            headers: reqHeaders,
            body: JSON.stringify(cleanPayload),
          });

          const statusCode = fuzzRes.status;
          let verdict;
          if (statusCode >= 500) {
            verdict = '💥 CRASH';
          } else if (statusCode >= 400) {
            verdict = '🛡️ Safely Handled';
          } else {
            verdict = '⚠️ Accepted (no validation)';
          }

          let responseBody;
          try {
            responseBody = await fuzzRes.json();
          } catch {
            responseBody = await fuzzRes.text().catch(() => null);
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
            verdict: '💥 CRASH (Connection Failed)',
            response: { error: fetchErr.message },
          });
        }
      }

      console.log(`[ExpressLens/Fuzz] 🧠 Generating security analysis report...`);
      const analysis = await analyzeFuzzResults(rawCodeString, report, aiConfig);

      console.log(`[ExpressLens/Fuzz] ✅ Fuzz complete — ${report.length} payloads tested`);
      res.json({ success: true, report, analysis });
    } catch (err) {
      console.error('[ExpressLens/Fuzz] Error:', err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ── POST /__expresslens_seed — AI Data Seeder ─────────────────────────────
  app.post('/__expresslens_seed', express.json(), async (req, res) => {
    try {
      const { rawCodeString, targetPath, method, count, jwtToken } = req.body;
      const seedCount = Math.min(parseInt(count) || 5, 10);

      if (!rawCodeString || !targetPath || !method) {
        return res.status(400).json({ success: false, error: 'Missing parameters for seeding' });
      }

      console.log(`[ExpressLens/Seed] 🌱 Generating ${seedCount} seed payloads...`);
      const payloads = await generateSeedPayloads(rawCodeString, seedCount, aiConfig);

      const report = [];
      const serverBase = `${req.protocol}://${req.get('host')}`;

      // Sequential execution to avoid database race conditions
      for (const payload of payloads) {
        const reqHeaders = { 'Content-Type': 'application/json' };
        if (jwtToken) {
          reqHeaders['Authorization'] = `Bearer ${jwtToken}`;
        }

        try {
          const fetchRes = await fetch(`${serverBase}${targetPath}`, {
            method: method.toUpperCase(),
            headers: reqHeaders,
            body: JSON.stringify(payload),
          });
          
          const responseJson = await fetchRes.json().catch(() => null);
          if (!fetchRes.ok) {
            console.error(`[ExpressLens/Seed] Payload failed:`, responseJson);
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
      console.error('[ExpressLens/Seed] Error:', err.message);
      res.status(500).json({ success: false, error: err.message });
    }
  });


  console.log('✅ [ExpressLens] Middleware mounted.');
  console.log('   → UI:        /docs');
  console.log('   → Routes:    /__expresslens_routes');
  console.log('   → AI:        /__expresslens_analyze');
  console.log('   → Fuzz:      /__expresslens_fuzz');
  console.log('   → Analytics: /__expresslens_analytics');
  console.log('   → Export:    /__expresslens_export_yaml\n');
}
