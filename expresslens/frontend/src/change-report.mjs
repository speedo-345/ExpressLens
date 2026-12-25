export const safeMethods = ["GET", "HEAD"];

export function reportTarget(request, origin) {
  const url = new URL(request.pathname + request.search, origin);
  const reserved = /^\/(?:docs(?:\/|$)|__expresslens_)/i;
  if (!safeMethods.includes(request.method) || url.origin !== origin ||
      reserved.test(url.pathname) || reserved.test(decodeURIComponent(url.pathname))) {
    throw new Error("Only GET and HEAD requests to API routes on this server can be replayed.");
  }
  for (const key of url.searchParams.keys()) {
    if (/password|passwd|token|authorization|cookie|api[-_]?key|secret/i.test(key)) {
      throw new Error("Remove credentials from the query before saving this request.");
    }
  }
  return url;
}

export function responseShape(value, depth = 0) {
  if (depth >= 12) return { type: "unknown" };
  if (value === null) return { type: "null" };
  if (Array.isArray(value)) {
    return { type: "array", item: value.length ? responseShape(value[0], depth + 1) : null };
  }
  if (typeof value === "object") {
    return {
      type: "object",
      fields: Object.fromEntries(Object.keys(value).sort().map(
        (key) => [key, responseShape(value[key], depth + 1)]
      )),
    };
  }
  return { type: typeof value };
}

// Kept self-contained so downloaded Node tests use the same comparison.
export function compareShapes(expected, actual, path = "$") {
  if (expected.type === "unknown" || actual.type === "unknown") return [];
  if (expected.type !== actual.type) return [path + ": expected " + expected.type + ", got " + actual.type];
  if (expected.type === "array" && expected.item && actual.item) {
    return compareShapes(expected.item, actual.item, path + "[0]");
  }
  if (expected.type !== "object") return [];
  return Object.entries(expected.fields).flatMap(([key, shape]) => {
    const field = path + "[" + JSON.stringify(key) + "]";
    return Object.hasOwn(actual.fields, key)
      ? compareShapes(shape, actual.fields[key], field)
      : [field + ": missing"];
  });
}

export async function replayBaseline(baseline, origin, bearerToken) {
  const url = reportTarget(baseline.request, origin);
  if (baseline.request.bearer && !bearerToken) {
    throw new Error("Generate a test token before replaying this request.");
  }
  const headers = baseline.request.bearer ? { Authorization: "Bearer " + bearerToken } : {};
  const start = performance.now();
  const response = await fetch(url, {
    method: baseline.request.method,
    headers,
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  if (response.type === "opaqueredirect") throw new Error("The endpoint returned a redirect.");
  const body = await response.text();
  const elapsed = Math.round(performance.now() - start);
  const issues = baseline.status === response.status ? [] : [
    "HTTP status changed from " + baseline.status + " to " + response.status,
  ];
  if (baseline.shape) {
    let actual;
    try {
      if (response.headers.get("content-type")?.includes("json")) actual = responseShape(JSON.parse(body));
    } catch {
      // An invalid JSON body is reported below.
    }
    issues.push(...(actual ? compareShapes(baseline.shape, actual) : ["Expected a JSON response."]));
  }
  return { status: response.status, elapsed, issues };
}
