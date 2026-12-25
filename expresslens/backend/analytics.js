/**
 * ExpressLens — Latency Analytics (backend/analytics.js)
 *
 * Tracks request latency per route ID and provides rolling statistics.
 * Zero external dependencies — pure Node.js in-memory tracking.
 *
 * Demonstrates: performance analytics, rolling window data structures,
 * statistical computation (avg/min/max).
 */

// ── Storage ───────────────────────────────────────────────────────────────────
// Maps routeId → Array<{ timestamp: string, latencyMs: number }>
// Each route keeps at most MAX_SAMPLES entries (FIFO eviction).
const store = new Map();
const MAX_SAMPLES = 50;

export function isValidLatency(latencyMs) {
  return typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0;
}

/**
 * recordLatency
 * Called by the frontend via POST /__expresslens_ping after each test request.
 *
 * @param {string} routeId  - Unique route ID (e.g. "POST_api_users_register")
 * @param {number} latencyMs - Round-trip time in milliseconds
 * @returns {boolean} Whether the sample was accepted and recorded
 */
export function recordLatency(routeId, latencyMs) {
  if (typeof routeId !== 'string' || !routeId.trim() || !isValidLatency(latencyMs)) {
    return false;
  }

  if (!store.has(routeId)) {
    store.set(routeId, []);
  }

  const samples = store.get(routeId);
  samples.push({
    timestamp: new Date().toISOString(),
    latencyMs: Math.max(0, Math.round(latencyMs)),
  });

  // FIFO eviction — keep only the last MAX_SAMPLES
  if (samples.length > MAX_SAMPLES) {
    samples.shift();
  }
  return true;
}

/**
 * getStats
 * Computes statistics for a given route's latency samples.
 *
 * @param {string} routeId
 * @returns {{ avg: number, min: number, max: number, last: number, count: number, spark: number[] }}
 */
export function getStats(routeId) {
  if (!store.has(routeId) || store.get(routeId).length === 0) {
    return { avg: null, min: null, max: null, last: null, count: 0, spark: [] };
  }

  const samples = store.get(routeId);
  const values = samples.map((s) => s.latencyMs);

  const avg = Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const last = values[values.length - 1];

  // Last 5 data points for the sparkline
  const spark = values.slice(-5);

  return { avg, min, max, last, count: samples.length, spark };
}

/**
 * getAllStats
 * Returns stats for every tracked route.
 * Used by GET /__expresslens_analytics
 *
 * @returns {object} Map of routeId → stats
 */
export function getAllStats() {
  const result = {};
  for (const routeId of store.keys()) {
    Object.defineProperty(result, routeId, {
      value: getStats(routeId),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return result;
}

/**
 * clearAnalytics
 * Wipes all recorded latency data (useful for testing).
 */
export function clearAnalytics() {
  store.clear();
  console.log('[ExpressLens/Analytics] 📊 Latency data cleared.');
}
