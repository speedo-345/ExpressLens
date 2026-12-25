import { compareShapes, responseShape } from "./change-report.mjs";
import { evaluateResponseCheck } from "./response-checks.mjs";

const secretField = /password|passwd|passphrase|token|authorization|cookie|api[-_]?key|secret/i;

export function createRegressionTest(request, status, fields, shape, checks = []) {
  const secrets = [];
  const reserveSecret = (location, path) => {
    const name = `EXPRESSLENS_SECRET_${secrets.length + 1}`;
    secrets.push({ location, path, name });
    return name;
  };

  function redactBody(value, path = []) {
    if (Array.isArray(value)) return value.map((item, index) => redactBody(item, [...path, index]));
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => {
      const field = [...path, key];
      if (!secretField.test(key)) return [key, redactBody(item, field)];
      return [key, reserveSecret("body", field)];
    }));
  }

  const query = [...new URLSearchParams(request.search)].map(([key, value], index) =>
    [key, secretField.test(key) ? reserveSecret("query", [index]) : value]
  );
  const spec = {
    ...request,
    search: undefined,
    body: request.body === undefined ? undefined : redactBody(JSON.parse(request.body)),
    query,
    status,
    fields,
    shape,
    checks: Array.isArray(checks) ? checks : [],
    secrets,
  };

  return `import assert from 'node:assert/strict';
import test from 'node:test';

// Run against a development server: node --test this-file.test.mjs
const spec = JSON.parse(${JSON.stringify(JSON.stringify(spec))});
${shape ? "const compare = (" + compareShapes.toString() + ");\nconst describe = (" + responseShape.toString() + ");" : ""}
${spec.checks.length ? "const evaluateCheck = (" + evaluateResponseCheck.toString() + ");" : ""}

function requiredEnv(name, label) {
  const value = process['env'][name];
  assert.ok(value, \`Set \${name} for \${label}.\`);
  return value;
}

test(\`\${spec.method} \${spec.pathname} returns \${spec.status}\`, async () => {
  const url = new URL(process['env'].EXPRESSLENS_BASE_URL || 'http://127.0.0.1:3000');
  assert.ok(['http:', 'https:'].includes(url.protocol), 'Use an HTTP(S) base URL.');
  url.pathname = spec.pathname;
  url.search = '';
  url.hash = '';

  const headers = {};
  if (spec.bearer) {
    headers.Authorization = 'Bearer ' + requiredEnv('EXPRESSLENS_BEARER_TOKEN', 'bearer authentication');
  }
  for (const { location, path, name } of spec.secrets) {
    const value = requiredEnv(name, location === 'query' ? spec.query[path[0]][0] : path.join('.'));
    if (location === 'query') {
      spec.query[path[0]][1] = value;
    } else {
      const parent = path.slice(0, -1).reduce((current, key) => current[key], spec.body);
      parent[path.at(-1)] = value;
    }
  }
  for (const [key, value] of spec.query) url.searchParams.append(key, value);
  if (spec.body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(url, {
    method: spec.method,
    headers,
    body: spec.body === undefined ? undefined : JSON.stringify(spec.body),
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, spec.status, 'HTTP status');

  if (spec.fields.length || spec.shape || spec.checks.length) {
    const rawText = await response.text();
    let json;
    let hasJson = false;
    if (rawText && response.headers.get('content-type')?.includes('json')) {
      try {
        json = JSON.parse(rawText);
        hasJson = true;
      } catch {
        // Leave hasJson false so checks report invalid JSON cleanly.
      }
    }
    if (spec.fields.length || spec.shape) {
      assert.ok(hasJson, 'Expected a JSON response');
      ${shape ? "assert.deepEqual(compare(spec.shape, describe(json)), [], 'JSON response shape');" : ""}
      for (const field of spec.fields) {
        let value = json;
        for (const key of field.split('.')) {
          assert.ok(value != null && typeof value === 'object' && Object.hasOwn(value, key),
            \`Expected JSON field \${field}\`);
          value = value[key];
        }
      }
    }
    for (const check of spec.checks) {
      const outcome = evaluateCheck(check, { httpStatus: response.status, hasJson, json });
      assert.equal(outcome.passed, true, outcome.reason);
    }
  } else {
    await response.body?.cancel();
  }
});
`;
}
