import { CHECK_TYPES } from './response-checks.mjs';

export const maxRequests = 50;

// Use only registered templates in exports. Never fall back to the concrete URL.
export function routeTemplate(routes, method, path) {
  const candidates = routes.filter(route => route.method === method);
  const exact = candidates.find(route => route.path === path);
  if (exact) return exact.path;
  const parts = path.split('/');
  const matches = candidates.filter(route => {
    const segments = route.path.split('/');
    return segments.length === parts.length && segments.every((segment, i) =>
      segment === parts[i] || (/^:\w+$/.test(segment) && parts[i])
    );
  });
  return matches.length === 1 ? matches[0].path : null;
}

export function diagnosticEntry({ method, path, template, protocol, status, elapsed, body, checks = [], kind, headers, graphqlErrorPath }) {
  const traceId = headers?.get('x-expresslens-trace-id');
  const requestId = headers?.get('x-expresslens-request-id');
  const failures = [];
  if (status >= 400) failures.push('HTTP error');
  if (kind === 'timeout') failures.push('Timeout');
  if (kind === 'transport') failures.push('Network error');
  if (kind === 'partial' || kind === 'graphql_error') failures.push('GraphQL error');
  if (kind === 'invalid_envelope' || kind === 'non_json') failures.push('Invalid GraphQL response');
  if (kind === 'invalid_json') failures.push('Invalid JSON');
  if (checks.some(result => !result.passed)) failures.push('Failed check');
  return {
    method, path, template, protocol, status, elapsed, failures, checks, kind,
    graphqlPath: Array.isArray(graphqlErrorPath) && graphqlErrorPath.length <= 16 &&
      graphqlErrorPath.every(part => typeof part === 'string' && /^[_a-zA-Z]\w{0,63}$/.test(part) || Number.isSafeInteger(part))
      ? graphqlErrorPath.join('.') : null,
    timestamp: Date.now(),
    preview: body?.slice(0, 16384),
    truncated: body?.length > 16384,
    traceId: /^[a-f0-9]{32}$/.test(traceId) ? traceId : null,
    requestId: /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(requestId) ? requestId : null,
  };
}

export function withEvidence(entry, trace, logs) {
  const failures = [...entry.failures];
  if (trace?.outcome === 'error') failures.push('Failed span');
  if (logs?.some(event => event.level === 'error')) failures.push('Error log');
  return { ...entry, failures, trace, logs, pending: false };
}

export function filterDiagnostics(entries, { route, method, protocol, outcome, minutes }, now = Date.now()) {
  return entries.filter(entry =>
    (!route || [entry.path, entry.template].some(value => value?.toLowerCase().includes(route.toLowerCase()))) &&
    (!method || entry.method === method) &&
    (!protocol || entry.protocol === protocol) &&
    (!minutes || now - entry.timestamp <= minutes * 60000) &&
    (!outcome || (outcome === 'Failed' ? entry.failures.length > 0 : !entry.pending && !entry.failures.length))
  );
}

// Build a new object from approved metadata. Never serialize the browser's request snapshot.
export function createCIReport(entries) {
  const failures = entries.filter(entry => entry.failures.length).map(entry => ({
    timestamp: new Date(entry.timestamp).toISOString(),
    protocol: entry.protocol,
    method: entry.method,
    route: entry.template ?? null,
    httpStatus: entry.status || null,
    durationMs: entry.elapsed,
    failures: entry.failures,
    failedChecks: entry.checks.flatMap(({ check, passed }, index) => passed ? [] : [{
      index: index + 1,
      type: CHECK_TYPES.includes(check.type) ? check.type : 'unknown',
      ...(check.type === 'status' && Number.isInteger(check.expected) ? { expectedStatus: check.expected } : {}),
    }]),
    traceId: entry.traceId,
    requestId: entry.requestId,
    trace: entry.trace ? {
      truncated: entry.trace.truncated,
      spans: entry.trace.spans.map(span => ({
        spanId: span.spanId, parentSpanId: span.parentSpanId, kind: span.kind,
        service: /^[a-zA-Z0-9_-]{1,64}$/.test(span.service) ? span.service : undefined,
        operation: /^[A-Z]+ \/[\w/:~-]*$/.test(span.operation) ? span.operation : undefined,
        durationMs: span.durationMs, statusCode: span.statusCode, outcome: span.outcome,
      })),
    } : null,
    logs: entry.logs?.map(({ timestamp, level, code }) => ({ timestamp, level, code })) ?? null,
  }));
  return { format: 'expresslens-ci-report', version: 1, failures };
}
