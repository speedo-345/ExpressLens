import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyGraphQLFailure,
  parseGraphQLResponse,
  validateGraphQLRequest,
} from "../frontend/src/graphql-utils.mjs";
import { startGraphQLFixture } from "../fixtures/graphql-demo.mjs";

test("Stage 2: validateGraphQLRequest enforces same-origin, nonempty query, JSON object variables, and optional operationName", () => {
  const origin = "http://127.0.0.1:3000";

  const okNoOp = validateGraphQLRequest({
    endpoint: "/graphql",
    query: "query Product($id: ID!) { product(id: $id) { id name } }",
    variablesText: '{"id":"demo-1"}',
    operationName: "   ",
    origin,
  });
  assert.equal(okNoOp.ok, true);
  assert.equal(okNoOp.headers["Content-Type"], "application/json");
  assert.equal(okNoOp.headers.Accept, "application/graphql-response+json, application/json");
  assert.deepEqual(okNoOp.payload, {
    query: "query Product($id: ID!) { product(id: $id) { id name } }",
    variables: { id: "demo-1" },
  });
  assert.equal(Object.hasOwn(okNoOp.payload, "operationName"), false);

  const okWithOp = validateGraphQLRequest({
    endpoint: "/graphql",
    query: "query Product($id: ID!) { product(id: $id) { id name } }",
    variablesText: '{"id":"demo-1"}',
    operationName: "Product",
    origin,
  });
  assert.equal(okWithOp.ok, true);
  assert.equal(okWithOp.payload.operationName, "Product");

  // Reject cross-origin, empty query, invalid/non-object variables
  assert.equal(
    validateGraphQLRequest({ endpoint: "http://evil.example/graphql", query: "{ a }", variablesText: "{}", origin }).ok,
    false
  );
  assert.equal(
    validateGraphQLRequest({ endpoint: "/graphql", query: "   ", variablesText: "{}", origin }).ok,
    false
  );
  for (const badVars of ["", "{bad", "[]", "null", '"str"', "123", "true"]) {
    const res = validateGraphQLRequest({ endpoint: "/graphql", query: "{ a }", variablesText: badVars, origin });
    assert.equal(res.ok, false, `Expected invalid variables for ${badVars}`);
  }
});

test("Stage 2: parseGraphQLResponse distinguishes ok, partial, errors, invalid envelope, and non-JSON replies", () => {
  const ok = parseGraphQLResponse(
    "application/graphql-response+json; charset=utf-8",
    JSON.stringify({ data: { product: { id: "demo-1" } } })
  );
  assert.equal(ok.kind, "ok");
  assert.equal(ok.hasData, true);
  assert.equal(ok.hasErrors, false);

  const partial = parseGraphQLResponse(
    "application/json",
    JSON.stringify({ data: { product: { id: "p1", inventory: null } }, errors: [{ message: "boom" }] })
  );
  assert.equal(partial.kind, "partial");
  assert.equal(partial.hasData, true);
  assert.equal(partial.hasErrors, true);
  assert.equal(partial.errors.length, 1);

  const errOnly = parseGraphQLResponse(
    "application/json",
    JSON.stringify({ errors: [{ message: "bad input" }] })
  );
  assert.equal(errOnly.kind, "graphql_error");
  assert.equal(errOnly.hasData, false);
  assert.equal(errOnly.hasErrors, true);

  assert.equal(parseGraphQLResponse("application/json", '{"hello":"world"}').kind, "invalid_envelope");
  assert.equal(parseGraphQLResponse("application/json", '{"data":123}').kind, "invalid_envelope");
  assert.equal(parseGraphQLResponse("application/json", '{"errors":"nope"}').kind, "invalid_envelope");
  assert.equal(parseGraphQLResponse("application/json", "[]").kind, "invalid_envelope");
  assert.equal(parseGraphQLResponse("text/html", "<h1>Oops</h1>").kind, "non_json");
  assert.equal(parseGraphQLResponse("application/json", "{not-json").kind, "non_json");

  const timeoutErr = Object.assign(new Error("timed out"), { name: "TimeoutError" });
  assert.equal(classifyGraphQLFailure(timeoutErr, 10000).kind, "timeout");
  assert.equal(classifyGraphQLFailure(new Error("ECONNREFUSED"), 10000).kind, "transport");
});

test("Stage 2: GraphQL fixture supports named query, partial data+errors at 200, tracing, and disabled tracing", async () => {
  const fixture = await startGraphQLFixture({ tracingEnabled: true });
  const disabled = await startGraphQLFixture({ tracingEnabled: false });
  try {
    const query = "query Product($id: ID!) { product(id: $id) { id name } }";

    const okRes = await fetch(`${fixture.baseUrl}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/graphql-response+json, application/json",
      },
      body: JSON.stringify({ query, variables: { id: "demo-1" }, operationName: "Product" }),
    });
    assert.equal(okRes.status, 200);
    const okTraceId = okRes.headers.get("x-expresslens-trace-id");
    assert.match(okTraceId, /^[a-f0-9]{32}$/);
    const okBody = await okRes.json();
    assert.deepEqual(okBody, { data: { product: { id: "demo-1", name: "Demo Widget" } } });

    const partialRes = await fetch(`${fixture.baseUrl}/graphql`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/graphql-response+json, application/json",
      },
      body: JSON.stringify({ query, variables: { id: "partial-1" }, operationName: "Product" }),
    });
    assert.equal(partialRes.status, 200);
    const partialTraceId = partialRes.headers.get("x-expresslens-trace-id");
    const partialBody = await partialRes.json();
    assert.equal(partialBody.data.product.id, "partial-1");
    assert.equal(partialBody.data.product.inventory, null);
    assert.equal(partialBody.errors.length, 1);

    await new Promise((r) => setTimeout(r, 30));
    const traceRes = await fetch(`${fixture.baseUrl}/__expresslens_traces/${partialTraceId}`, {
      headers: { Authorization: fixture.authHeader },
    });
    assert.equal(traceRes.status, 200);
    const { trace } = await traceRes.json();
    assert.equal(trace.spanCount, 3); // graphql-gateway SERVER, CLIENT, catalog-service SERVER
    assert.equal(trace.spans.some((s) => s.service === "catalog-service" && s.outcome === "error"), true);

    // Tracing disabled still works cleanly
    const disRes = await fetch(`${disabled.baseUrl}/graphql`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { id: "demo-1" } }),
    });
    assert.equal(disRes.status, 200);
    assert.equal(disRes.headers.get("x-expresslens-trace-id"), null);
    assert.equal((await disRes.json()).data.product.id, "demo-1");
  } finally {
    await Promise.all([fixture.close(), disabled.close()]);
  }
});
