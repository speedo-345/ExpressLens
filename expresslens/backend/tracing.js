/**
 * ExpressLens — Opt-in OpenTelemetry W3C Tracing (backend/tracing.js)
 *
 * Uses W3C trace context propagation (traceparent/tracestate) and keeps
 * completed traces in a bounded in-memory store. Records only controlled
 * labels/route templates and timing/outcome metadata — never bodies, query
 * values, raw headers, or credentials.
 */

import { context, propagation, trace, SpanKind, SpanStatusCode } from '@opentelemetry/api';
import { W3CTraceContextPropagator, hrTimeToMilliseconds } from '@opentelemetry/core';
import { BasicTracerProvider, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';

const TRACE_ID_RE = /^[a-f0-9]{32}$/;
const SPAN_ID_RE = /^[a-f0-9]{16}$/;
const INTERNAL_PATH = /^\/(?:docs(?=\/|$)|__expresslens_[^/]+)/i;

const DEFAULT_MAX_TRACES = 100;
const DEFAULT_MAX_AGE_MS = 5 * 60 * 1000;
const DEFAULT_MAX_SPANS_PER_TRACE = 50;

let globalsInitialized = false;

function ensureOtelGlobals() {
  if (globalsInitialized) return;
  globalsInitialized = true;
  const contextManager = new AsyncLocalStorageContextManager();
  contextManager.enable();
  context.setGlobalContextManager(contextManager);
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
}

function roundMs(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 10) / 10;
}

function sanitizeLabel(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().replace(/[\r\n\t]+/g, ' ').slice(0, 120);
  return cleaned || fallback;
}

function spanKindName(kind) {
  if (kind === SpanKind.SERVER) return 'server';
  if (kind === SpanKind.CLIENT) return 'client';
  if (kind === SpanKind.PRODUCER) return 'producer';
  if (kind === SpanKind.CONSUMER) return 'consumer';
  return 'internal';
}

function isSpanEndedStatus(span) {
  const outcome = span.attributes?.['expresslens.outcome'];
  if (outcome === 'error' || outcome === 'ok') return outcome;
  if (span.status?.code === SpanStatusCode.ERROR) return 'error';
  return 'ok';
}

export class TraceStore {
  constructor({
    maxTraces = DEFAULT_MAX_TRACES,
    maxAgeMs = DEFAULT_MAX_AGE_MS,
    maxSpansPerTrace = DEFAULT_MAX_SPANS_PER_TRACE,
    now = () => Date.now(),
  } = {}) {
    this.maxTraces = Math.max(1, Math.floor(maxTraces));
    this.maxAgeMs = Math.max(1, Math.floor(maxAgeMs));
    this.maxSpansPerTrace = Math.max(1, Math.floor(maxSpansPerTrace));
    this.maxExpiredMarkers = Math.max(this.maxTraces * 2, 50);
    this.now = now;
    this.traces = new Map();
    this.expired = new Map();
  }

  _markExpired(traceId, reason) {
    this.expired.delete(traceId);
    this.expired.set(traceId, { reason, at: this.now() });
    while (this.expired.size > this.maxExpiredMarkers) {
      const oldest = this.expired.keys().next().value;
      this.expired.delete(oldest);
    }
  }

  prune() {
    const current = this.now();
    for (const [traceId, entry] of this.traces) {
      if (current - entry.createdAt >= this.maxAgeMs) {
        this.traces.delete(traceId);
        this._markExpired(traceId, 'expired');
      }
    }
  }

  addSpan(rawSpan) {
    if (!rawSpan) return false;
    const { traceId, spanId } = rawSpan;
    if (typeof traceId !== 'string' || !TRACE_ID_RE.test(traceId)) return false;
    if (typeof spanId !== 'string' || !SPAN_ID_RE.test(spanId)) return false;

    const parentSpanId =
      typeof rawSpan.parentSpanId === 'string' && SPAN_ID_RE.test(rawSpan.parentSpanId)
        ? rawSpan.parentSpanId
        : null;
    const startMs = typeof rawSpan.startMs === 'number' && Number.isFinite(rawSpan.startMs) ? rawSpan.startMs : 0;
    const endMs =
      typeof rawSpan.endMs === 'number' && Number.isFinite(rawSpan.endMs)
        ? Math.max(startMs, rawSpan.endMs)
        : startMs;
    const statusCode =
      typeof rawSpan.statusCode === 'number' && Number.isInteger(rawSpan.statusCode) && rawSpan.statusCode >= 100 && rawSpan.statusCode <= 599
        ? rawSpan.statusCode
        : null;

    const sanitized = {
      traceId,
      spanId,
      parentSpanId,
      service: sanitizeLabel(rawSpan.service, 'unknown-service'),
      operation: sanitizeLabel(rawSpan.operation, 'request'),
      kind: sanitizeLabel(rawSpan.kind, 'internal'),
      startMs,
      endMs,
      outcome: rawSpan.outcome === 'error' ? 'error' : 'ok',
      statusCode,
      error: rawSpan.error ? sanitizeLabel(rawSpan.error, 'Error') : null,
    };

    this.prune();

    let entry = this.traces.get(traceId);
    if (!entry) {
      while (this.traces.size >= this.maxTraces) {
        const oldestId = this.traces.keys().next().value;
        this.traces.delete(oldestId);
        this._markExpired(oldestId, 'evicted');
      }
      this.expired.delete(traceId);
      entry = {
        traceId,
        spans: [],
        truncated: false,
        droppedSpans: 0,
        createdAt: this.now(),
        lastUpdatedAt: this.now(),
      };
      this.traces.set(traceId, entry);
    }

    if (entry.spans.length >= this.maxSpansPerTrace) {
      entry.truncated = true;
      entry.droppedSpans += 1;
      const hasRoot = entry.spans.some((s) => s.parentSpanId === null);
      if (sanitized.parentSpanId === null && !hasRoot) {
        entry.spans.pop();
        entry.spans.push(sanitized);
      }
      entry.lastUpdatedAt = this.now();
      return false;
    }

    entry.spans.push(sanitized);
    entry.lastUpdatedAt = this.now();
    return true;
  }

  getTrace(traceId) {
    if (typeof traceId !== 'string' || !TRACE_ID_RE.test(traceId)) {
      return { status: 'invalid', trace: null };
    }

    this.prune();

    const entry = this.traces.get(traceId);
    if (!entry) {
      const marker = this.expired.get(traceId);
      if (marker) {
        return { status: marker.reason, trace: null };
      }
      return { status: 'not_found', trace: null };
    }

    const rootSpan = entry.spans.find((s) => s.parentSpanId === null) ?? null;
    const minStart = Math.min(...entry.spans.map((s) => s.startMs));
    const maxEnd = Math.max(...entry.spans.map((s) => s.endMs));
    const anchorStart = rootSpan ? rootSpan.startMs : minStart;
    const rootDurationMs = rootSpan
      ? roundMs(rootSpan.endMs - rootSpan.startMs)
      : roundMs(maxEnd - minStart);

    const sorted = [...entry.spans].sort((a, b) => {
      if (a.startMs !== b.startMs) return a.startMs - b.startMs;
      if (a.parentSpanId === null && b.parentSpanId !== null) return -1;
      if (b.parentSpanId === null && a.parentSpanId !== null) return 1;
      return a.spanId.localeCompare(b.spanId);
    });

    const spans = sorted.map((s) => ({
      traceId: s.traceId,
      spanId: s.spanId,
      parentSpanId: s.parentSpanId,
      service: s.service,
      operation: s.operation,
      kind: s.kind,
      startOffsetMs: roundMs(Math.max(0, s.startMs - anchorStart)),
      durationMs: roundMs(Math.max(0, s.endMs - s.startMs)),
      outcome: s.outcome,
      statusCode: s.statusCode,
      error: s.error,
    }));

    const outcome = spans.some((s) => s.outcome === 'error') ? 'error' : 'ok';

    return {
      status: 'ok',
      trace: {
        traceId,
        rootDurationMs,
        hasRoot: Boolean(rootSpan),
        spanCount: spans.length,
        truncated: entry.truncated,
        droppedSpans: entry.droppedSpans,
        outcome,
        recordedAt: new Date(entry.createdAt).toISOString(),
        spans,
      },
    };
  }

  clear() {
    this.traces.clear();
    this.expired.clear();
  }
}

class StoreSpanExporter {
  constructor(store, serviceName) {
    this.store = store;
    this.serviceName = serviceName;
  }

  export(spans, resultCallback) {
    for (const span of spans) {
      const ctx = span.spanContext();
      const parentSpanId = span.parentSpanContext?.spanId ?? span.parentSpanId ?? null;
      const attrs = span.attributes ?? {};
      this.store.addSpan({
        traceId: ctx.traceId,
        spanId: ctx.spanId,
        parentSpanId,
        service: attrs['expresslens.service'] || this.serviceName,
        operation: span.name,
        kind: spanKindName(span.kind),
        startMs: hrTimeToMilliseconds(span.startTime),
        endMs: hrTimeToMilliseconds(span.endTime),
        outcome: isSpanEndedStatus(span),
        statusCode: attrs['expresslens.status_code'] ?? null,
        error: attrs['expresslens.error'] ?? null,
      });
    }
    resultCallback({ code: 0 });
  }

  shutdown() {
    return Promise.resolve();
  }

  forceFlush() {
    return Promise.resolve();
  }
}

export function createTracing({
  serviceName = 'express-app',
  store = null,
  maxTraces = DEFAULT_MAX_TRACES,
  maxAgeMs = DEFAULT_MAX_AGE_MS,
  maxSpansPerTrace = DEFAULT_MAX_SPANS_PER_TRACE,
  now = () => Date.now(),
} = {}) {
  ensureOtelGlobals();

  const service = sanitizeLabel(serviceName, 'express-app');
  const traceStore = store ?? new TraceStore({ maxTraces, maxAgeMs, maxSpansPerTrace, now });
  const provider = new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(new StoreSpanExporter(traceStore, service))],
  });
  const tracer = provider.getTracer('expresslens', '1.0.0');

  function resolveServerOperation(req, customLabel) {
    if (typeof customLabel === 'function') {
      const label = customLabel(req);
      if (typeof label === 'string' && label.trim()) return sanitizeLabel(label, `${req.method} request`);
    }
    if (req.route && typeof req.route.path === 'string') {
      const base = typeof req.baseUrl === 'string' ? req.baseUrl : '';
      return sanitizeLabel(`${req.method} ${base}${req.route.path}`, `${req.method} request`);
    }
    return sanitizeLabel(`${req.method} (unmatched)`, 'request');
  }

  function middleware(options = {}) {
    const labelFn = typeof options === 'function' ? options : options.operationLabel;
    return (req, res, next) => {
      if (INTERNAL_PATH.test(req.path)) return next();

      const extractedContext = propagation.extract(context.active(), req.headers);
      context.with(extractedContext, () => {
        const span = tracer.startSpan(`${req.method} request`, {
          kind: SpanKind.SERVER,
          attributes: {
            'expresslens.service': service,
          },
        });
        const spanCtx = span.spanContext();
        if (!res.headersSent) {
          res.setHeader('X-ExpressLens-Trace-Id', spanCtx.traceId);
        }

        let ended = false;
        const finishSpan = (aborted) => {
          if (ended) return;
          ended = true;
          span.updateName(resolveServerOperation(req, labelFn));
          if (aborted) {
            span.setAttribute('expresslens.outcome', 'error');
            span.setAttribute('expresslens.error', 'Request aborted');
            span.setStatus({ code: SpanStatusCode.ERROR, message: 'Request aborted' });
          } else {
            const code = res.statusCode;
            const isError = code >= 400;
            span.setAttribute('expresslens.status_code', code);
            span.setAttribute('expresslens.outcome', isError ? 'error' : 'ok');
            if (isError) {
              span.setAttribute('expresslens.error', `HTTP ${code}`);
              span.setStatus({ code: SpanStatusCode.ERROR, message: `HTTP ${code}` });
            } else {
              span.setStatus({ code: SpanStatusCode.OK });
            }
          }
          span.end();
        };

        res.once('finish', () => finishSpan(false));
        res.once('close', () => {
          if (!res.writableEnded) finishSpan(true);
        });

        const activeSpanContext = trace.setSpan(extractedContext, span);
        context.with(activeSpanContext, () => next());
      });
    };
  }

  async function tracedFetch(url, init = {}, meta = {}) {
    const method = (init.method || 'GET').toUpperCase();
    const operation = sanitizeLabel(meta.operation, `${method} outbound`);
    const timeoutMs = typeof meta.timeoutMs === 'number' && meta.timeoutMs > 0 ? meta.timeoutMs : 5000;
    const spanService = sanitizeLabel(meta.service, service);

    return tracer.startActiveSpan(
      operation,
      {
        kind: SpanKind.CLIENT,
        attributes: {
          'expresslens.service': spanService,
        },
      },
      async (span) => {
        const headers = new Headers(init.headers);
        const carrier = {};
        propagation.inject(context.active(), carrier);
        for (const [key, value] of Object.entries(carrier)) {
          if (value !== undefined) headers.set(key, String(value));
        }

        const signal = init.signal ?? AbortSignal.timeout(timeoutMs);
        try {
          const response = await fetch(url, { ...init, headers, signal });
          const isError = !response.ok;
          span.setAttribute('expresslens.status_code', response.status);
          span.setAttribute('expresslens.outcome', isError ? 'error' : 'ok');
          if (isError) {
            span.setAttribute('expresslens.error', `HTTP ${response.status}`);
            span.setStatus({ code: SpanStatusCode.ERROR, message: `HTTP ${response.status}` });
          } else {
            span.setStatus({ code: SpanStatusCode.OK });
          }
          return response;
        } catch (err) {
          const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
          const label = isTimeout ? 'Timeout' : 'Network error';
          span.setAttribute('expresslens.outcome', 'error');
          span.setAttribute('expresslens.error', label);
          span.setStatus({ code: SpanStatusCode.ERROR, message: label });
          throw err;
        } finally {
          span.end();
        }
      }
    );
  }

  return {
    enabled: true,
    serviceName: service,
    store: traceStore,
    middleware,
    fetch: tracedFetch,
    getTrace: (traceId) => traceStore.getTrace(traceId),
    clear: () => traceStore.clear(),
    shutdown: () => provider.shutdown(),
  };
}
