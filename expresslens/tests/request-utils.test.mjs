import assert from "node:assert/strict";
import test from "node:test";
import {
  buildRouteDraft,
  classifyRoutesResponse,
  fetchWithTimeout,
  formatFetchError,
  prepareRequestPayload,
  RequestBodyError,
  validateBodyText,
} from "../frontend/src/request-utils.mjs";
import { createRegressionTest } from "../frontend/src/regression-test.mjs";

test("buildRouteDraft keeps comments out of JSON editor and initializes valid JSON for body routes", () => {
  const draft = buildRouteDraft({
    method: "POST",
    path: "/api/users/:id/note",
    rawCodeString: `
      function handler(req, res) {
        const { id } = req.params;
        const { dryRun } = req.query;
        const { title, count = 1, label: lbl, ...rest } = req.body ?? {};
        req.body.extra = true;
        req.body["tag"] = "a";
        return res.json({ id, dryRun, title, count, lbl, rest });
      }
    `,
  });

  assert.equal(draft.acceptsBody, true);
  assert.deepEqual(draft.params, ["id"]);
  assert.deepEqual(draft.query, ["dryRun"]);
  assert.deepEqual(draft.bodyFields, ["title", "count", "label", "extra", "tag"]);
  assert.equal(draft.initialBody.includes("//"), false);
  assert.deepEqual(JSON.parse(draft.initialBody), {
    title: "",
    count: "",
    label: "",
    extra: "",
    tag: "",
  });
});

test("buildRouteDraft leaves bodyless DELETE, POST without fields, and GET empty without comments", () => {
  const del = buildRouteDraft({
    method: "DELETE",
    path: "/api/products/:id",
    rawCodeString: "function del(req, res) { const { id } = req.params; res.status(204).end(); }",
  });
  assert.equal(del.acceptsBody, true);
  assert.equal(del.initialBody, "");
  assert.equal(del.bodyFields.length, 0);
  assert.match(del.noBodyReason, /URL params/i);

  const emptyPost = buildRouteDraft({
    method: "POST",
    path: "/api/logout",
    rawCodeString: "function logout(_req, res) { res.json({ ok: true }); }",
  });
  assert.equal(emptyPost.acceptsBody, true);
  assert.equal(emptyPost.initialBody, "");

  const get = buildRouteDraft({
    method: "GET",
    path: "/api/products",
    rawCodeString: "function list(_req, res) { res.json([]); }",
  });
  assert.equal(get.acceptsBody, false);
  assert.equal(get.initialBody, "");
  assert.match(get.noBodyReason, /GET requests do not send a request body/i);
});

test("prepareRequestPayload supports bodyless DELETE/POST, JSON POST, malformed JSON feedback, and multipart uploads", () => {
  const bodylessDelete = prepareRequestPayload({
    method: "DELETE",
    isFileRoute: false,
    bodyText: "   ",
    selectedFile: null,
    jwtToken: "tok123",
  });
  assert.equal(bodylessDelete.body, undefined);
  assert.equal(bodylessDelete.headers["Content-Type"], undefined);
  assert.equal(bodylessDelete.headers.Authorization, "Bearer tok123");

  const jsonPost = prepareRequestPayload({
    method: "POST",
    isFileRoute: false,
    bodyText: '{"name":"Widget"}',
    selectedFile: null,
    jwtToken: null,
  });
  assert.equal(jsonPost.headers["Content-Type"], "application/json");
  assert.equal(jsonPost.body, '{"name":"Widget"}');

  assert.throws(
    () =>
      prepareRequestPayload({
        method: "POST",
        isFileRoute: false,
        bodyText: "// comment\n{}",
        selectedFile: null,
        jwtToken: null,
      }),
    error => error instanceof RequestBodyError && /Fix the JSON body before sending the request\./.test(error.message)
  );

  const file = new Blob(["hello"], { type: "text/plain" });
  const uploadOnly = prepareRequestPayload({
    method: "POST",
    isFileRoute: true,
    bodyText: "",
    selectedFile: file,
    jwtToken: null,
  });
  assert.ok(uploadOnly.body instanceof FormData);
  assert.equal(uploadOnly.headers["Content-Type"], undefined);
  assert.ok(uploadOnly.body.has("file"));

  const uploadWithFields = prepareRequestPayload({
    method: "POST",
    isFileRoute: true,
    bodyText: '{"caption":"hi","meta":{"a":1}}',
    selectedFile: file,
    jwtToken: null,
  });
  assert.equal(uploadWithFields.body.get("caption"), "hi");
  assert.equal(uploadWithFields.body.get("meta"), '{"a":1}');

  assert.throws(
    () =>
      prepareRequestPayload({
        method: "POST",
        isFileRoute: true,
        bodyText: '["not-an-object"]',
        selectedFile: file,
        jwtToken: null,
      }),
    error => error instanceof RequestBodyError && /Multipart form fields must be a JSON object\./.test(error.message)
  );
});

test("validateBodyText allows empty and valid JSON, rejects malformed JSON", () => {
  assert.equal(validateBodyText(""), null);
  assert.equal(validateBodyText("   "), null);
  assert.equal(validateBodyText('{"a":1}'), null);
  assert.match(validateBodyText("{bad"), /Invalid JSON/);
});

test("createRegressionTest preserves JSON POST and bodyless DELETE exports", () => {
  const parseSpec = (source) => {
    const match = source.match(/const spec = JSON\.parse\((.+)\);/);
    assert.ok(match, "Expected embedded spec in generated test");
    return JSON.parse(JSON.parse(match[1]));
  };

  const deleteSource = createRegressionTest(
    { method: "DELETE", pathname: "/api/products/p1", search: "", body: undefined, bearer: false },
    204,
    []
  );
  const deleteSpec = parseSpec(deleteSource);
  assert.equal(deleteSpec.method, "DELETE");
  assert.equal(deleteSpec.pathname, "/api/products/p1");
  assert.equal(Object.hasOwn(deleteSpec, "body"), false);
  assert.equal(deleteSpec.status, 204);
  assert.match(deleteSource, /if \(spec\.body !== undefined\) headers\['Content-Type'\] = 'application\/json';/);

  const postSource = createRegressionTest(
    {
      method: "POST",
      pathname: "/api/auth/login",
      search: "",
      body: '{"email":"a@example.com","password":"secret-value"}',
      bearer: false,
    },
    200,
    ["token"]
  );
  const postSpec = parseSpec(postSource);
  assert.equal(postSpec.method, "POST");
  assert.equal(postSpec.body.email, "a@example.com");
  assert.equal(postSpec.body.password, "EXPRESSLENS_SECRET_1");
  assert.deepEqual(postSpec.fields, ["token"]);
  assert.doesNotMatch(postSource, /secret-value/);
});

test("classifyRoutesResponse handles 401, 403, HTTP errors, empty list, malformed payloads, and success clearing errors", () => {
  const unauth = classifyRoutesResponse(401, { success: false, error: "ExpressLens authentication required." });
  assert.equal(unauth.ok, false);
  assert.equal(unauth.clearRoutes, true);
  assert.match(unauth.error, /Authentication required/i);

  const forbidden = classifyRoutesResponse(403, { success: false, error: "Cross-origin request denied." });
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.clearRoutes, true);
  assert.match(forbidden.error, /403/);
  assert.match(forbidden.error, /Cross-origin request denied/);

  const serverErr = classifyRoutesResponse(500, { success: false, error: "Boom" });
  assert.equal(serverErr.ok, false);
  assert.equal(serverErr.clearRoutes, false);
  assert.match(serverErr.error, /HTTP 500/);

  const nonJsonErr = classifyRoutesResponse(502, null);
  assert.equal(nonJsonErr.ok, false);
  assert.match(nonJsonErr.error, /HTTP 502/);

  const badShape = classifyRoutesResponse(200, { success: true, routes: "nope" });
  assert.equal(badShape.ok, false);
  assert.match(badShape.error, /Unexpected response/);

  const emptySuccess = classifyRoutesResponse(200, { success: true, routes: [] });
  assert.deepEqual(emptySuccess, { ok: true, routes: [], error: null });

  const populatedSuccess = classifyRoutesResponse(200, { success: true, routes: [{ id: "GET_%2F" }] });
  assert.deepEqual(populatedSuccess, { ok: true, routes: [{ id: "GET_%2F" }], error: null });
});

test("fetchWithTimeout attaches an abort signal and formats timeout errors", async () => {
  const originalFetch = globalThis.fetch;
  try {
    let seenSignal;
    globalThis.fetch = async (_url, init) => {
      seenSignal = init.signal;
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
      });
    };

    await assert.rejects(
      () => fetchWithTimeout("http://127.0.0.1:1/never", {}, 30),
      (err) => {
        assert.equal(seenSignal instanceof AbortSignal, true);
        assert.match(formatFetchError(err, 30), /timed out/i);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
