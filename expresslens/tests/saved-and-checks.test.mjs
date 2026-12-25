import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import express from "express";
import {
  SAVED_REQUESTS_KEY,
  SAVED_REQUESTS_VERSION,
  deleteRequestEntry,
  detectEmbeddedSecret,
  loadSavedRequests,
  saveRequestEntry,
} from "../frontend/src/saved-requests.mjs";
import { evaluateChecks } from "../frontend/src/response-checks.mjs";
import { createRegressionTest } from "../frontend/src/regression-test.mjs";

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    dump: () => Object.fromEntries(data),
  };
}

test("Stage 3A: saved requests persist versioned REST and GraphQL entries, reject secrets, handle malformed storage, and delete", () => {
  const storage = createMemoryStorage();

  // Save REST request
  const restSave = saveRequestEntry(
    [],
    {
      name: "Order preview",
      kind: "rest",
      method: "GET",
      path: "/api/demo/order-preview",
      query: "?sku=demo-1",
      body: null,
      checks: [{ type: "status", expected: 200 }, { type: "field_equals", path: "preview.canOrder", expected: true }],
    },
    storage
  );
  assert.equal(restSave.ok, true);
  assert.equal(restSave.items.length, 1);

  // Save GraphQL request
  const gqlSave = saveRequestEntry(
    restSave.items,
    {
      name: "Product query",
      kind: "graphql",
      endpoint: "/graphql",
      document: "query Product($id: ID!) { product(id: $id) { id name } }",
      variables: { id: "demo-1" },
      operationName: "Product",
      checks: [{ type: "graphql_no_errors" }],
    },
    storage
  );
  assert.equal(gqlSave.ok, true);
  assert.equal(gqlSave.items.length, 2);

  // Reload validates versioned format
  const storedRaw = JSON.parse(storage.getItem(SAVED_REQUESTS_KEY));
  assert.equal(storedRaw.version, SAVED_REQUESTS_VERSION);
  const reloaded = loadSavedRequests(storage);
  assert.equal(reloaded.warning, null);
  assert.equal(reloaded.items.length, 2);

  // Update existing entry
  const updated = saveRequestEntry(
    reloaded.items,
    { ...restSave.entry, name: "Order preview v2" },
    storage
  );
  assert.equal(updated.ok, true);
  assert.equal(updated.items.length, 2);
  assert.equal(updated.items.find((i) => i.id === restSave.entry.id).name, "Order preview v2");

  // Reject embedded secrets without modifying storage
  const beforeReject = storage.getItem(SAVED_REQUESTS_KEY);
  const secretCases = [
    { name: "q", kind: "rest", method: "GET", path: "/a", query: "?api_key=sk-123456", body: null },
    { name: "b", kind: "rest", method: "POST", path: "/a", query: "", body: { password: "Password123!" } },
    { name: "jwt", kind: "rest", method: "POST", path: "/a", query: "", body: { note: "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature123" } },
    { name: "gv", kind: "graphql", endpoint: "/graphql", document: "{ a }", variables: { secret: "top-secret" }, operationName: "" },
    { name: "gd", kind: "graphql", endpoint: "/graphql", document: 'mutation { login(password: "hunter2") }', variables: {}, operationName: "" },
  ];
  for (const bad of secretCases) {
    assert.ok(detectEmbeddedSecret(bad), `Expected secret detection for ${bad.name}`);
    const rejected = saveRequestEntry(updated.items, bad, storage);
    assert.equal(rejected.ok, false);
    assert.match(rejected.error, /remove embedded credential/i);
    assert.equal(storage.getItem(SAVED_REQUESTS_KEY), beforeReject);
  }

  // Delete removes entry persistently
  const afterDelete = deleteRequestEntry(updated.items, restSave.entry.id, storage);
  assert.equal(afterDelete.length, 1);
  assert.equal(loadSavedRequests(storage).items.length, 1);

  // Malformed storage data handled cleanly with warning
  storage.setItem(SAVED_REQUESTS_KEY, "{not json");
  assert.match(loadSavedRequests(storage).warning, /invalid JSON/i);
  assert.deepEqual(loadSavedRequests(storage).items, []);

  storage.setItem(SAVED_REQUESTS_KEY, JSON.stringify({ version: 99, requests: [] }));
  assert.match(loadSavedRequests(storage).warning, /unrecognized/i);

  storage.setItem(
    SAVED_REQUESTS_KEY,
    JSON.stringify({
      version: 1,
      requests: [
        { id: "bad", name: "", kind: "rest" },
        gqlSave.entry,
      ],
    })
  );
  const partialLoad = loadSavedRequests(storage);
  assert.equal(partialLoad.items.length, 1);
  assert.match(partialLoad.warning, /Skipped 1 invalid/i);
});

test("Stage 3B: response checks handle pass, fail, missing/invalid JSON, and GraphQL HTTP 200 errors", () => {
  const checks = [
    { type: "status", expected: 200 },
    { type: "field_exists", path: "preview.canOrder" },
    { type: "field_equals", path: "preview.canOrder", expected: true },
  ];

  const passRes = evaluateChecks(checks, {
    httpStatus: 200,
    hasJson: true,
    json: { preview: { canOrder: true } },
  });
  assert.equal(passRes.every((r) => r.passed), true);

  const failField = evaluateChecks(checks, {
    httpStatus: 200,
    hasJson: true,
    json: { preview: { canOrder: false } },
  });
  assert.equal(failField[2].passed, false);
  assert.match(failField[2].reason, /Expected 'preview\.canOrder' to equal true, got false/);

  const missingBody = evaluateChecks(checks, { httpStatus: 200, hasJson: false, json: undefined });
  assert.equal(missingBody[0].passed, true);
  assert.equal(missingBody[1].passed, false);
  assert.match(missingBody[1].reason, /missing or not valid JSON/i);
  assert.equal(missingBody[2].passed, false);
  assert.match(missingBody[2].reason, /missing or not valid JSON/i);

  const gqlPartialFail = evaluateChecks([{ type: "graphql_no_errors" }], {
    httpStatus: 200,
    hasJson: true,
    json: { data: { product: { id: "p1" } }, errors: [{ message: "Partial boom" }] },
  });
  assert.equal(gqlPartialFail[0].passed, false);
  assert.match(gqlPartialFail[0].reason, /Partial boom/);

  const gqlOk = evaluateChecks([{ type: "graphql_no_errors" }], {
    httpStatus: 200,
    hasJson: true,
    json: { data: { product: { id: "p1" } } },
  });
  assert.equal(gqlOk[0].passed, true);

  const gqlNonJson = evaluateChecks([{ type: "graphql_no_errors" }], {
    httpStatus: 200,
    hasJson: false,
    json: undefined,
  });
  assert.equal(gqlNonJson[0].passed, false);
  assert.match(gqlNonJson[0].reason, /missing or not valid JSON/i);
});

test("Stage 3B: exported regression test executes checks against a fixture and fails when field changes", async () => {
  let canOrder = true;
  const app = express();
  app.get("/api/demo/preview", (_req, res) => {
    res.json({ preview: { canOrder, warehouse: "w1" } });
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "el-export-test-"));
  const testFile = path.join(tmpDir, "preview.test.mjs");

  try {
    const source = createRegressionTest(
      { method: "GET", pathname: "/api/demo/preview", search: "", body: undefined, bearer: false },
      200,
      [],
      undefined,
      [
        { type: "status", expected: 200 },
        { type: "field_exists", path: "preview.warehouse" },
        { type: "field_equals", path: "preview.canOrder", expected: true },
      ]
    );
    writeFileSync(testFile, source, "utf8");

    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const childEnv = { ...process.env, EXPRESSLENS_BASE_URL: baseUrl };
    delete childEnv.NODE_TEST_CONTEXT;

    const runExported = () =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, ["--test", testFile], {
          env: childEnv,
          stdio: ["ignore", "pipe", "pipe"],
        });
        let output = "";
        child.stdout.on("data", (d) => (output += d.toString("utf8")));
        child.stderr.on("data", (d) => (output += d.toString("utf8")));
        child.once("close", (code) => resolve({ status: code, output }));
      });

    const passRun = await runExported();
    assert.equal(passRun.status, 0, passRun.output);
    assert.match(passRun.output, /pass 1/);

    canOrder = false;
    const failRun = await runExported();
    assert.notEqual(failRun.status, 0, failRun.output);
    assert.match(failRun.output, /Expected 'preview\.canOrder' to equal true, got false/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
