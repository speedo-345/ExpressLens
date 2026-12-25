export const TRACE_BASELINES_KEY = "expresslens.trace-baselines.v1";
const MAX_BASELINES = 25;

function roundMs(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

/**
 * Strip a trace down to ExpressLens's allowlisted metadata only.
 * Never persists bodies, prompts, query values, raw headers, or credentials.
 */
export function sanitizeTraceForBaseline(trace) {
  if (!trace || typeof trace !== "object" || !Array.isArray(trace.spans)) return null;
  const spans = trace.spans
    .filter((s) => s && typeof s.spanId === "string" && typeof s.service === "string" && typeof s.operation === "string")
    .map((s) => ({
      spanId: s.spanId,
      parentSpanId: typeof s.parentSpanId === "string" ? s.parentSpanId : null,
      service: s.service,
      operation: s.operation,
      kind: typeof s.kind === "string" ? s.kind : "internal",
      startOffsetMs: roundMs(Math.max(0, s.startOffsetMs ?? 0)),
      durationMs: roundMs(Math.max(0, s.durationMs ?? 0)),
      outcome: s.outcome === "error" ? "error" : "ok",
      statusCode: Number.isInteger(s.statusCode) ? s.statusCode : null,
      error: typeof s.error === "string" ? s.error : null,
    }));

  return {
    traceId: typeof trace.traceId === "string" ? trace.traceId : "",
    rootDurationMs: roundMs(Math.max(0, trace.rootDurationMs ?? 0)),
    hasRoot: Boolean(trace.hasRoot),
    spanCount: spans.length,
    truncated: Boolean(trace.truncated),
    droppedSpans: Number.isInteger(trace.droppedSpans) && trace.droppedSpans > 0 ? trace.droppedSpans : 0,
    outcome: trace.outcome === "error" ? "error" : "ok",
    recordedAt: typeof trace.recordedAt === "string" ? trace.recordedAt : new Date().toISOString(),
    spans,
  };
}

/**
 * Derive hierarchy-aware structural keys so repeated service/operation names in
 * separate branches are never silently merged.
 */
export function indexTraceByHierarchy(trace) {
  const spans = trace?.spans ?? [];
  const byId = new Map(spans.map((s) => [s.spanId, s]));
  const children = new Map();
  const roots = [];

  for (const span of spans) {
    if (span.parentSpanId && byId.has(span.parentSpanId)) {
      if (!children.has(span.parentSpanId)) children.set(span.parentSpanId, []);
      children.get(span.parentSpanId).push(span);
    } else {
      roots.push(span);
    }
  }

  const entries = new Map();
  const visited = new Set();

  function walk(list, parentPath) {
    const sorted = [...list].sort((a, b) => {
      if (a.startOffsetMs !== b.startOffsetMs) return a.startOffsetMs - b.startOffsetMs;
      return a.spanId.localeCompare(b.spanId);
    });
    const siblingCounts = new Map();

    for (const span of sorted) {
      if (visited.has(span.spanId)) continue;
      visited.add(span.spanId);
      const baseSeg = `${span.service}|${span.kind}|${span.operation}`;
      const occ = (siblingCounts.get(baseSeg) ?? 0) + 1;
      siblingCounts.set(baseSeg, occ);
      const seg = occ === 1 ? baseSeg : `${baseSeg}#${occ}`;
      const key = parentPath ? `${parentPath} > ${seg}` : seg;
      entries.set(key, { key, depth: parentPath ? parentPath.split(" > ").length : 0, span });
      if (children.has(span.spanId)) walk(children.get(span.spanId), key);
    }
  }

  walk(roots, "");
  for (const span of spans) {
    if (!visited.has(span.spanId)) walk([span], "(orphan)");
  }
  return entries;
}

export function diffTraces(baselineTrace, currentTrace) {
  const baseline = sanitizeTraceForBaseline(baselineTrace);
  const current = sanitizeTraceForBaseline(currentTrace);
  if (!baseline || !current) {
    throw new Error("Both baseline and current traces are required to compare.");
  }

  const incompleteBaseline = !baseline.hasRoot || baseline.truncated;
  const incompleteCurrent = !current.hasRoot || current.truncated;
  const isPartial = incompleteBaseline || incompleteCurrent;

  const beforeMap = indexTraceByHierarchy(baseline);
  const afterMap = indexTraceByHierarchy(current);
  const allKeys = [...new Set([...beforeMap.keys(), ...afterMap.keys()])];

  const added = [];
  const absent = [];
  const statusChanges = [];
  const matched = [];

  for (const key of allKeys) {
    const b = beforeMap.get(key);
    const c = afterMap.get(key);

    if (!b && c) {
      added.push({
        key,
        depth: c.depth,
        service: c.span.service,
        kind: c.span.kind,
        operation: c.span.operation,
        statusCode: c.span.statusCode,
        outcome: c.span.outcome,
        currentDurationMs: c.span.durationMs,
        label: incompleteBaseline ? "Added (not observed in partial baseline)" : "Added",
      });
      continue;
    }

    if (b && !c) {
      absent.push({
        key,
        depth: b.depth,
        service: b.span.service,
        kind: b.span.kind,
        operation: b.span.operation,
        statusCode: b.span.statusCode,
        outcome: b.span.outcome,
        baselineDurationMs: b.span.durationMs,
        label: incompleteCurrent ? "Not observed" : "Absent in new trace",
      });
      continue;
    }

    const deltaMs = roundMs(c.span.durationMs - b.span.durationMs);
    let change = "unchanged";
    if (b.span.outcome === "ok" && c.span.outcome === "error") change = "failure_appeared";
    else if (b.span.outcome === "error" && c.span.outcome === "ok") change = "failure_cleared";
    else if (b.span.statusCode !== c.span.statusCode) change = "status_changed";

    const row = {
      key,
      depth: c.depth,
      service: c.span.service,
      kind: c.span.kind,
      operation: c.span.operation,
      baselineOutcome: b.span.outcome,
      currentOutcome: c.span.outcome,
      baselineStatusCode: b.span.statusCode,
      currentStatusCode: c.span.statusCode,
      baselineDurationMs: b.span.durationMs,
      currentDurationMs: c.span.durationMs,
      deltaMs,
      change,
      timingNote: "Single-run observation",
    };

    if (change !== "unchanged") statusChanges.push(row);
    matched.push(row);
  }

  return {
    baselineTraceId: baseline.traceId,
    currentTraceId: current.traceId,
    baselineRootDurationMs: baseline.rootDurationMs,
    currentRootDurationMs: current.rootDurationMs,
    rootDeltaMs: roundMs(current.rootDurationMs - baseline.rootDurationMs),
    timingLabel: "Single-run observation",
    incompleteBaseline,
    incompleteCurrent,
    isPartial,
    added,
    absent,
    statusChanges,
    matched,
  };
}

export function loadTraceBaseline(operationKey, storage = globalThis.localStorage) {
  if (!storage || !operationKey) return null;
  try {
    const raw = JSON.parse(storage.getItem(TRACE_BASELINES_KEY) || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    return sanitizeTraceForBaseline(raw[operationKey]);
  } catch {
    return null;
  }
}

export function saveTraceBaseline(operationKey, trace, storage = globalThis.localStorage) {
  if (!storage || !operationKey) return null;
  const clean = sanitizeTraceForBaseline(trace);
  if (!clean) return null;
  let map = {};
  try {
    const parsed = JSON.parse(storage.getItem(TRACE_BASELINES_KEY) || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) map = parsed;
  } catch {
    map = {};
  }
  delete map[operationKey];
  map[operationKey] = clean;
  const keys = Object.keys(map);
  while (keys.length > MAX_BASELINES) {
    delete map[keys.shift()];
  }
  storage.setItem(TRACE_BASELINES_KEY, JSON.stringify(map));
  return clean;
}

export function clearTraceBaseline(operationKey, storage = globalThis.localStorage) {
  if (!storage || !operationKey) return;
  try {
    const parsed = JSON.parse(storage.getItem(TRACE_BASELINES_KEY) || "{}");
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      delete parsed[operationKey];
      storage.setItem(TRACE_BASELINES_KEY, JSON.stringify(parsed));
    }
  } catch {
    // Ignore corrupt storage on clear.
  }
}
