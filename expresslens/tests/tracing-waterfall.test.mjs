import assert from "node:assert/strict";
import test from "node:test";
import { startWaterfallFixture } from "../fixtures/waterfall-demo.mjs";
import { TraceStore } from "../backend/tracing.js";

test("Stage 1: 3-service waterfall propagates W3C traceparent, isolates concurrent traces, and strips sensitive data", async () => {
  const fixture = await startWaterfallFixture({ availabilityDelayMs: 12, inventoryDelayMs: 8 });
  try {
    // Two concurrent requests (one healthy, one with a secret-like query value and header)
    const [r1, r2] = await Promise.all([
      fetch(`${fixture.gatewayBase}/api/demo/order-preview?sku=demo-1`, {
        headers: { Authorization: "Bearer super-secret-token", "X-Custom-Secret": "hidden-value" },
      }),
      fetch(`${fixture.gatewayBase}/api/demo/order-preview?sku=demo-2`),
    ]);

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const body1 = await r1.json();
    const body2 = await r2.json();
    assert.equal(body1.sku, "demo-1");
    assert.equal(body1.preview.canOrder, true);
    assert.equal(body2.sku, "demo-2");

    const traceId1 = r1.headers.get("x-expresslens-trace-id");
    const traceId2 = r2.headers.get("x-expresslens-trace-id");
    assert.match(traceId1, /^[a-f0-9]{32}$/);
    assert.match(traceId2, /^[a-f0-9]{32}$/);
    assert.notEqual(traceId1, traceId2);

    // Downstream availability service received valid W3C traceparent headers for both traces
    assert.equal(fixture.seenAvailabilityTraceparents.length, 2);
    for (const tp of fixture.seenAvailabilityTraceparents) {
      assert.match(tp, /^00-[a-f0-9]{32}-[a-f0-9]{16}-0[01]$/);
    }
    const seenTraceIds = new Set(fixture.seenAvailabilityTraceparents.map((tp) => tp.split("-")[1]));
    assert.deepEqual(seenTraceIds, new Set([traceId1, traceId2]));

    // Allow final finish event ticks to flush
    await new Promise((r) => setTimeout(r, 30));

    const tr1Res = await fetch(`${fixture.gatewayBase}/__expresslens_traces/${traceId1}`, {
      headers: { Authorization: fixture.authHeader },
    });
    const tr2Res = await fetch(`${fixture.gatewayBase}/__expresslens_traces/${traceId2}`, {
      headers: { Authorization: fixture.authHeader },
    });
    assert.equal(tr1Res.status, 200);
    assert.equal(tr2Res.status, 200);
    const { trace: tr1 } = await tr1Res.json();
    const { trace: tr2 } = await tr2Res.json();

    // Verify 5-span parent-child chain across 3 services
    assert.equal(tr1.hasRoot, true);
    assert.equal(tr1.outcome, "ok");
    assert.equal(tr1.truncated, false);
    assert.equal(tr1.spanCount, 5);
    assert.ok(tr1.rootDurationMs >= 10);

    const root = tr1.spans.find((s) => s.parentSpanId === null);
    assert.ok(root);
    assert.equal(root.service, "api-gateway");
    assert.equal(root.operation, "GET /api/demo/order-preview");
    assert.equal(root.kind, "server");

    const gwClient = tr1.spans.find((s) => s.parentSpanId === root.spanId);
    assert.ok(gwClient);
    assert.equal(gwClient.service, "api-gateway");
    assert.equal(gwClient.kind, "client");
    assert.equal(gwClient.operation, "GET /inventory/:sku");

    const invServer = tr1.spans.find((s) => s.parentSpanId === gwClient.spanId);
    assert.ok(invServer);
    assert.equal(invServer.service, "inventory-service");
    assert.equal(invServer.kind, "server");
    assert.equal(invServer.operation, "GET /inventory/:sku");

    const invClient = tr1.spans.find((s) => s.parentSpanId === invServer.spanId);
    assert.ok(invClient);
    assert.equal(invClient.service, "inventory-service");
    assert.equal(invClient.kind, "client");
    assert.equal(invClient.operation, "GET /availability/:sku");

    const availServer = tr1.spans.find((s) => s.parentSpanId === invClient.spanId);
    assert.ok(availServer);
    assert.equal(availServer.service, "availability-service");
    assert.equal(availServer.kind, "server");
    assert.equal(availServer.operation, "GET /availability/:sku");

    // Verify zero span ID overlap between concurrent traces
    const spanIds1 = new Set(tr1.spans.map((s) => s.spanId));
    for (const s of tr2.spans) {
      assert.equal(spanIds1.has(s.spanId), false);
      assert.equal(s.traceId, traceId2);
    }

    // Verify no query values, bodies, raw headers, or credentials leaked into trace JSON
    const serialized = JSON.stringify(tr1);
    assert.equal(serialized.includes("demo-1"), false);
    assert.equal(serialized.includes("super-secret-token"), false);
    assert.equal(serialized.includes("hidden-value"), false);
    assert.equal(serialized.includes("local-wh-1"), false);
    assert.equal(serialized.includes("estimatedUnitPrice"), false);
  } finally {
    await fixture.close();
  }
});

test("Stage 1: controlled availability failure marks failing span and preserves host response", async () => {
  const fixture = await startWaterfallFixture({ availabilityDelayMs: 5, inventoryDelayMs: 5 });
  try {
    const res = await fetch(`${fixture.gatewayBase}/api/demo/order-preview?sku=fail-1`);
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.upstreamStatus, 502);

    const traceId = res.headers.get("x-expresslens-trace-id");
    assert.match(traceId, /^[a-f0-9]{32}$/);
    await new Promise((r) => setTimeout(r, 30));

    const trRes = await fetch(`${fixture.gatewayBase}/__expresslens_traces/${traceId}`, {
      headers: { Authorization: fixture.authHeader },
    });
    assert.equal(trRes.status, 200);
    const { trace } = await trRes.json();
    assert.equal(trace.outcome, "error");
    const availSpan = trace.spans.find((s) => s.service === "availability-service");
    assert.ok(availSpan);
    assert.equal(availSpan.outcome, "error");
    assert.equal(availSpan.statusCode, 503);
    assert.equal(availSpan.error, "HTTP 503");
  } finally {
    await fixture.close();
  }
});

test("Stage 1: uninstrumented downstream shows observed outbound client span without inventing internal spans", async () => {
  const fixture = await startWaterfallFixture({ availabilityUninstrumented: true, availabilityDelayMs: 5, inventoryDelayMs: 5 });
  try {
    const res = await fetch(`${fixture.gatewayBase}/api/demo/order-preview?sku=demo-1`);
    assert.equal(res.status, 200);
    const traceId = res.headers.get("x-expresslens-trace-id");
    await new Promise((r) => setTimeout(r, 30));

    // Uninstrumented availability still received the propagated W3C traceparent header
    assert.match(fixture.seenAvailabilityTraceparents[0], new RegExp(`^00-${traceId}-[a-f0-9]{16}-0[01]$`));

    const trRes = await fetch(`${fixture.gatewayBase}/__expresslens_traces/${traceId}`, {
      headers: { Authorization: fixture.authHeader },
    });
    const { trace } = await trRes.json();
    assert.equal(trace.spanCount, 4);
    assert.equal(trace.spans.some((s) => s.service === "availability-service"), false);
    const observedCall = trace.spans.find((s) => s.service === "inventory-service" && s.kind === "client");
    assert.ok(observedCall);
    assert.equal(observedCall.operation, "GET /availability/:sku");
    assert.equal(observedCall.statusCode, 200);
    assert.equal(observedCall.outcome, "ok");
  } finally {
    await fixture.close();
  }
});

test("Stage 1: trace-read endpoint enforces auth, origin checks, validation, and disabled mode", async () => {
  const fixture = await startWaterfallFixture({ tracingEnabled: true });
  const disabledFixture = await startWaterfallFixture({ tracingEnabled: false });
  try {
    const validId = "a".repeat(32);

    assert.equal((await fetch(`${fixture.gatewayBase}/__expresslens_traces/${validId}`)).status, 401);
    assert.equal(
      (await fetch(`${fixture.gatewayBase}/__expresslens_traces/${validId}`, {
        headers: { Authorization: fixture.authHeader, Origin: "http://evil.example" },
      })).status,
      403
    );
    assert.equal(
      (await fetch(`${fixture.gatewayBase}/__expresslens_traces/${validId}`, {
        headers: { Authorization: fixture.authHeader, "Sec-Fetch-Site": "cross-site" },
      })).status,
      403
    );
    assert.equal(
      (await fetch(`${fixture.gatewayBase}/__expresslens_traces/not-a-trace-id`, {
        headers: { Authorization: fixture.authHeader },
      })).status,
      400
    );
    const missing = await fetch(`${fixture.gatewayBase}/__expresslens_traces/${validId}`, {
      headers: { Authorization: fixture.authHeader },
    });
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).status, "not_found");

    // Tracing disabled still allows normal HTTP requests and returns disabled status on trace read
    const normalRes = await fetch(`${disabledFixture.gatewayBase}/api/demo/order-preview?sku=demo-1`);
    assert.equal(normalRes.status, 200);
    assert.equal(normalRes.headers.get("x-expresslens-trace-id"), null);
    const disabledRead = await fetch(`${disabledFixture.gatewayBase}/__expresslens_traces/${validId}`, {
      headers: { Authorization: disabledFixture.authHeader },
    });
    assert.equal(disabledRead.status, 404);
    assert.equal((await disabledRead.json()).status, "disabled");
  } finally {
    await Promise.all([fixture.close(), disabledFixture.close()]);
  }
});

test("Stage 1: TraceStore caps trace count, age, and spans per trace and surfaces evicted/expired/truncated", () => {
  let clock = 1000;
  const store = new TraceStore({ maxTraces: 2, maxAgeMs: 500, maxSpansPerTrace: 2, now: () => clock });
  const t1 = "1".repeat(32);
  const t2 = "2".repeat(32);
  const t3 = "3".repeat(32);

  // Truncation + root preservation
  store.addSpan({ traceId: t1, spanId: "a".repeat(16), parentSpanId: "f".repeat(16), service: "s", operation: "c1", kind: "client", startMs: 10, endMs: 20, outcome: "ok" });
  store.addSpan({ traceId: t1, spanId: "b".repeat(16), parentSpanId: "f".repeat(16), service: "s", operation: "c2", kind: "client", startMs: 15, endMs: 25, outcome: "ok" });
  store.addSpan({ traceId: t1, spanId: "f".repeat(16), parentSpanId: null, service: "gw", operation: "root", kind: "server", startMs: 0, endMs: 30, outcome: "ok" });
  const tr1 = store.getTrace(t1);
  assert.equal(tr1.status, "ok");
  assert.equal(tr1.trace.truncated, true);
  assert.equal(tr1.trace.droppedSpans, 1);
  assert.equal(tr1.trace.hasRoot, true);
  assert.equal(tr1.trace.spanCount, 2);
  assert.equal(tr1.trace.rootDurationMs, 30);

  // Eviction when exceeding maxTraces
  store.addSpan({ traceId: t2, spanId: "c".repeat(16), parentSpanId: null, service: "gw", operation: "op2", kind: "server", startMs: 0, endMs: 10, outcome: "ok" });
  store.addSpan({ traceId: t3, spanId: "d".repeat(16), parentSpanId: null, service: "gw", operation: "op3", kind: "server", startMs: 0, endMs: 10, outcome: "ok" });
  assert.equal(store.getTrace(t1).status, "evicted");
  assert.equal(store.getTrace(t2).status, "ok");
  assert.equal(store.getTrace(t3).status, "ok");

  // Expiration after maxAgeMs
  clock = 1600;
  assert.equal(store.getTrace(t2).status, "expired");
  assert.equal(store.getTrace(t3).status, "expired");
});
