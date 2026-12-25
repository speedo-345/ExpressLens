import assert from "node:assert/strict";
import test from "node:test";
import { summarizeGraphQLOperation, summarizeHttpOperation } from "../frontend/src/operation-summary.mjs";
import { diffTraces, indexTraceByHierarchy } from "../frontend/src/trace-diff.mjs";
import { startWaterfallFixture } from "../fixtures/waterfall-demo.mjs";

test("Operation summary shows template vs edited URL, unresolved params, hints, and unavailable state", () => {
  const nested = summarizeHttpOperation(
    { method: "GET", path: "/api/v2/orgs/:orgId/projects/:projectId/shifts", rawCodeString: "" },
    "/api/v2/orgs/org-alpha/projects/:projectId/shifts?status=open",
    { acceptsBody: false, params: ["orgId", "projectId"], query: ["status"], bodyFields: [] }
  );
  assert.equal(nested.isEdited, true);
  assert.deepEqual(nested.unresolvedParams, ["projectId"]);
  assert.equal(nested.bodySummaryKind, "none");

  const unknownPost = summarizeHttpOperation(
    { method: "POST", path: "/api/items", rawCodeString: "importedValidator", isFileRoute: false },
    "/api/items",
    { acceptsBody: true, params: [], query: [], bodyFields: [] }
  );
  assert.equal(unknownPost.bodySummaryKind, "unavailable");
  assert.equal(unknownPost.bodySummaryText, "Request fields unavailable");

  const gql = summarizeGraphQLOperation({
    endpoint: "/graphql",
    operationName: "Product",
    variablesText: '{"id":"demo-1","limit":2}',
  });
  assert.equal(gql.method, "POST");
  assert.equal(gql.operationName, "Product");
  assert.deepEqual(gql.variableNames, ["id", "limit"]);
  assert.match(gql.schemaNote, /unavailable/i);
});

test("Trace Diff separates identical operations in different branches and flags partial/truncated traces", () => {
  const baseline = {
    traceId: "1".repeat(32),
    rootDurationMs: 40,
    hasRoot: true,
    truncated: false,
    droppedSpans: 0,
    outcome: "ok",
    spans: [
      { spanId: "r1", parentSpanId: null, service: "gw", kind: "server", operation: "GET /x", startOffsetMs: 0, durationMs: 40, outcome: "ok", statusCode: 200 },
      { spanId: "a1", parentSpanId: "r1", service: "svc-a", kind: "server", operation: "GET /sub", startOffsetMs: 2, durationMs: 10, outcome: "ok", statusCode: 200 },
      { spanId: "b1", parentSpanId: "r1", service: "svc-b", kind: "server", operation: "GET /sub", startOffsetMs: 15, durationMs: 12, outcome: "ok", statusCode: 200 },
    ],
  };
  const current = {
    traceId: "2".repeat(32),
    rootDurationMs: 55,
    hasRoot: true,
    truncated: true,
    droppedSpans: 1,
    outcome: "error",
    spans: [
      { spanId: "r2", parentSpanId: null, service: "gw", kind: "server", operation: "GET /x", startOffsetMs: 0, durationMs: 55, outcome: "error", statusCode: 502 },
      { spanId: "a2", parentSpanId: "r2", service: "svc-a", kind: "server", operation: "GET /sub", startOffsetMs: 2, durationMs: 15, outcome: "error", statusCode: 503 },
    ],
  };

  assert.equal(indexTraceByHierarchy(baseline).size, 3);
  const diff = diffTraces(baseline, current);
  assert.equal(diff.isPartial, true);
  assert.equal(diff.absent.length, 1);
  assert.equal(diff.absent[0].service, "svc-b");
  assert.equal(diff.absent[0].label, "Not observed");
  assert.equal(diff.statusChanges.some((r) => r.service === "svc-a" && r.change === "failure_appeared"), true);
});

test("Trace Diff detects added promotion-service call and availability 200->503 failure on deterministic fixture", async () => {
  const fixture = await startWaterfallFixture({ availabilityDelayMs: 5, inventoryDelayMs: 5 });
  try {
    const r1 = await fetch(`${fixture.gatewayBase}/api/demo/order-preview?sku=demo-1`);
    const r2 = await fetch(`${fixture.gatewayBase}/api/demo/order-preview?sku=diff-1`);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 502);

    const t1Id = r1.headers.get("x-expresslens-trace-id");
    const t2Id = r2.headers.get("x-expresslens-trace-id");
    await new Promise((r) => setTimeout(r, 40));

    const [{ trace: t1 }, { trace: t2 }] = await Promise.all([
      (await fetch(`${fixture.gatewayBase}/__expresslens_traces/${t1Id}`, { headers: { Authorization: fixture.authHeader } })).json(),
      (await fetch(`${fixture.gatewayBase}/__expresslens_traces/${t2Id}`, { headers: { Authorization: fixture.authHeader } })).json(),
    ]);

    const diff = diffTraces(t1, t2);
    assert.equal(diff.isPartial, false);
    assert.equal(diff.added.some((r) => r.service === "promotion-service" && r.operation === "GET /promotions/:sku"), true);
    assert.equal(
      diff.statusChanges.some(
        (r) => r.service === "availability-service" && r.baselineStatusCode === 200 && r.currentStatusCode === 503 && r.change === "failure_appeared"
      ),
      true
    );
    assert.equal(diff.timingLabel, "Single-run observation");
  } finally {
    await fixture.close();
  }
});
