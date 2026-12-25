import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import express from "express";
import expresslens from "../backend/index.js";
import { clearAnalytics, getAllStats, getStats, isValidLatency, recordLatency } from "../backend/analytics.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.join(__dirname, "..", "frontend");

test("analytics validates finite nonnegative latencies and preserves 50-sample FIFO window", () => {
  clearAnalytics();

  assert.equal(isValidLatency(0), true);
  assert.equal(isValidLatency(-0), true);
  assert.equal(isValidLatency(12.4), true);
  assert.equal(isValidLatency(-1), false);
  assert.equal(isValidLatency(NaN), false);
  assert.equal(isValidLatency(Infinity), false);
  assert.equal(isValidLatency(-Infinity), false);
  assert.equal(isValidLatency("10"), false);
  assert.equal(isValidLatency(null), false);

  assert.equal(recordLatency("", 10), false);
  assert.equal(recordLatency("   ", 10), false);
  assert.equal(recordLatency(null, 10), false);
  assert.equal(recordLatency("GET_%2Fapi%2Fitems", -5), false);
  assert.equal(recordLatency("GET_%2Fapi%2Fitems", NaN), false);
  assert.equal(recordLatency("GET_%2Fapi%2Fitems", Infinity), false);
  assert.deepEqual(getAllStats(), {});

  for (let i = 1; i <= 55; i++) {
    assert.equal(recordLatency("GET_%2Fapi%2Fitems", i), true);
  }
  const stats = getStats("GET_%2Fapi%2Fitems");
  assert.equal(stats.count, 50);
  assert.equal(stats.min, 6);
  assert.equal(stats.max, 55);
  assert.equal(stats.last, 55);
  assert.equal(stats.avg, Math.round((6 + 55) / 2));
  assert.deepEqual(stats.spark, [51, 52, 53, 54, 55]);

  assert.equal(recordLatency("GET_%2Fzero", -0), true);
  assert.equal(Object.is(getStats("GET_%2Fzero").last, 0), true);

  assert.equal(recordLatency("__proto__", 5), true);
  const all = getAllStats();
  assert.equal(Object.getPrototypeOf(all), Object.prototype);
  assert.equal(Object.hasOwn(all, "__proto__"), true);
  assert.equal(all["__proto__"].last, 5);
  assert.equal(Object.prototype.last, undefined);

  clearAnalytics();
});

test("POST /__expresslens_ping rejects unknown routes and invalid latencies while recording known routes", async () => {
  clearAnalytics();
  const accessKey = "test-access-key-analytics";
  const authHeader = "Basic " + Buffer.from(`expresslens:${accessKey}`).toString("base64");

  const app = express();
  app.use(express.json());
  app.get("/api/items", (_req, res) => res.json({ items: [] }));
  app.delete("/api/items/:id", (_req, res) => res.status(204).end());
  expresslens(app, { accessKey });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const postPing = (body, extraHeaders = {}) =>
      fetch(`${base}/__expresslens_ping`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: authHeader,
          ...extraHeaders,
        },
        body: typeof body === "string" ? body : JSON.stringify(body),
      });

    // Invalid payloads rejected with 400
    assert.equal((await postPing({ routeId: "GET_%2Fapi%2Fmissing", latencyMs: 10 })).status, 400);
    assert.equal((await postPing({ routeId: "__proto__", latencyMs: 10 })).status, 400);
    assert.equal((await postPing({ routeId: "GET_%2Fapi%2Fitems", latencyMs: -1 })).status, 400);
    assert.equal((await postPing({ routeId: "GET_%2Fapi%2Fitems", latencyMs: "10" })).status, 400);
    assert.equal((await postPing({ routeId: "GET_%2Fapi%2Fitems", latencyMs: null })).status, 400);
    assert.equal((await postPing('{"routeId":"GET_%2Fapi%2Fitems","latencyMs":1e309}')).status, 400);
    assert.equal((await postPing({ routeId: "", latencyMs: 10 })).status, 400);
    assert.equal((await postPing([])).status, 400);

    // Cross-origin check still enforced
    assert.equal(
      (await postPing({ routeId: "GET_%2Fapi%2Fitems", latencyMs: 5 }, { Origin: "http://evil.example" })).status,
      403
    );

    // Valid submissions recorded and returned cleanly
    const ok1 = await postPing({ routeId: "GET_%2Fapi%2Fitems", latencyMs: 0 });
    assert.equal(ok1.status, 200);
    assert.deepEqual(await ok1.json(), { success: true });

    const ok2 = await postPing({ routeId: "DELETE_%2Fapi%2Fitems%2F%3Aid", latencyMs: 14.6 });
    assert.equal(ok2.status, 200);
    assert.deepEqual(await ok2.json(), { success: true });

    const analyticsRes = await fetch(`${base}/__expresslens_analytics`, {
      headers: { Authorization: authHeader },
    });
    assert.equal(analyticsRes.status, 200);
    const analyticsData = await analyticsRes.json();
    assert.equal(analyticsData.success, true);
    assert.equal(analyticsData.stats["GET_%2Fapi%2Fitems"].last, 0);
    assert.equal(analyticsData.stats["GET_%2Fapi%2Fitems"].count, 1);
    assert.equal(analyticsData.stats["DELETE_%2Fapi%2Fitems%2F%3Aid"].last, 15);
    assert.equal(analyticsData.stats["DELETE_%2Fapi%2Fitems%2F%3Aid"].count, 1);
    assert.equal(Object.hasOwn(analyticsData.stats, "GET_%2Fapi%2Fmissing"), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    clearAnalytics();
  }
});

test("Vite dev server proxies Lens snapshot and host API through one origin while preserving origin checks", async () => {
  clearAnalytics();
  const accessKey = "test-access-key-proxy";
  const authHeader = "Basic " + Buffer.from(`expresslens:${accessKey}`).toString("base64");

  const app = express();
  app.use(express.json());
  app.get("/api/products", (_req, res) => res.json({ success: true, products: [{ id: "p1" }] }));
  app.delete("/api/products/:id", (req, res) => res.json({ success: true, deleted: req.params.id }));
  expresslens(app, { accessKey });

  const backend = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const backendPort = backend.address().port;

  const viteBin = path.join(frontendDir, "node_modules", "vite", "bin", "vite.js");
  const vite = spawn(process.execPath, [viteBin, "--port", "0", "--strictPort"], {
    cwd: frontendDir,
    env: { ...process.env, EXPRESSLENS_DEV_TARGET: `http://127.0.0.1:${backendPort}` },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let viteUrl = null;
  let viteLogs = "";
  try {
    viteUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Vite failed to start:\n${viteLogs}`)), 15000);
      const onData = (chunk) => {
        const text = chunk.toString("utf8").replace(/\u001b\[[0-9;]*m/g, "");
        viteLogs += text;
        const match = text.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) {
          clearTimeout(timer);
          resolve(match[0]);
        }
      };
      vite.stdout.on("data", onData);
      vite.stderr.on("data", onData);
      vite.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Vite exited early (${code}):\n${viteLogs}`));
      });
    });

    // Dev UI loads through the single dev origin
    const docsRes = await fetch(`${viteUrl}/docs/`);
    assert.equal(docsRes.status, 200);
    assert.match(await docsRes.text(), /<div id="root"><\/div>/);

    // Unauthenticated Lens snapshot request still returns 401
    const unauthRes = await fetch(`${viteUrl}/__expresslens_route_snapshot`);
    assert.equal(unauthRes.status, 401);

    // Same-origin Lens snapshot request succeeds
    const snapRes = await fetch(`${viteUrl}/__expresslens_route_snapshot`, {
      headers: {
        Authorization: authHeader,
        Origin: viteUrl,
        "Sec-Fetch-Site": "same-origin",
      },
    });
    assert.equal(snapRes.status, 200);
    const snap = await snapRes.json();
    assert.equal(snap.format, "expresslens-route-snapshot");
    assert.equal(snap.version, 1);
    assert.deepEqual(snap.routes, [
      { method: "GET", path: "/api/products" },
      { method: "DELETE", path: "/api/products/:id" },
    ]);

    // Same-origin mutating Lens request succeeds
    const pingRes = await fetch(`${viteUrl}/__expresslens_ping`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: authHeader,
        Origin: viteUrl,
        "Sec-Fetch-Site": "same-origin",
      },
      body: JSON.stringify({ routeId: "GET_%2Fapi%2Fproducts", latencyMs: 7 }),
    });
    assert.equal(pingRes.status, 200);

    // Cross-origin and cross-site requests are still denied with 403
    const badOriginRes = await fetch(`${viteUrl}/__expresslens_route_snapshot`, {
      headers: { Authorization: authHeader, Origin: "http://evil.example" },
    });
    assert.equal(badOriginRes.status, 403);

    const crossSiteRes = await fetch(`${viteUrl}/__expresslens_route_snapshot`, {
      headers: { Authorization: authHeader, "Sec-Fetch-Site": "cross-site" },
    });
    assert.equal(crossSiteRes.status, 403);

    // Normal host API request works through the same dev origin
    const apiRes = await fetch(`${viteUrl}/api/products`, {
      headers: { Origin: viteUrl, "Sec-Fetch-Site": "same-origin" },
    });
    assert.equal(apiRes.status, 200);
    assert.deepEqual(await apiRes.json(), { success: true, products: [{ id: "p1" }] });
  } finally {
    vite.kill();
    await new Promise((resolve) => backend.close(resolve));
    clearAnalytics();
  }
});
