export const DEFAULT_REQUEST_TIMEOUT_MS = 10000;
export const AI_REQUEST_TIMEOUT_MS = 30000;
export const BATCH_AI_REQUEST_TIMEOUT_MS = 90000;
export const PING_TIMEOUT_MS = 5000;

const IDENTIFIER_RE = /^[a-zA-Z_$][a-zA-Z0-9_$]*$/;

export function isTimeoutError(error) {
  return error?.name === "TimeoutError" || error?.name === "AbortError";
}

export function formatFetchError(error, timeoutMs, fallback = "Request failed.") {
  if (isTimeoutError(error)) {
    const seconds = Math.round(timeoutMs / 1000);
    return `Request timed out after ${seconds} second${seconds === 1 ? "" : "s"}.`;
  }
  return error?.message || fallback;
}

export function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
  const signal = options.signal ?? AbortSignal.timeout(timeoutMs);
  return fetch(url, { ...options, signal });
}

function collectDestructuredFields(code, target, set) {
  const pattern = new RegExp(`(?:const|let|var)\\s*\\{([^}]+)\\}\\s*=\\s*req\\.${target}\\b`, "g");
  for (const match of code.matchAll(pattern)) {
    for (const part of match[1].split(",")) {
      const token = part.trim();
      if (!token || token.startsWith("...")) continue;
      const name = token.split(/\s|=|:/)[0].trim();
      if (IDENTIFIER_RE.test(name)) set.add(name);
    }
  }
}

function collectMemberFields(code, target, set) {
  const dotPattern = new RegExp(`req\\.${target}\\??\\.([a-zA-Z_$][\\w$]*)`, "g");
  for (const match of code.matchAll(dotPattern)) set.add(match[1]);

  const bracketPattern = new RegExp(`req\\.${target}\\??\\[['"]([^'"]+)['"]\\]`, "g");
  for (const match of code.matchAll(bracketPattern)) set.add(match[1]);
}

export function buildRouteDraft(route) {
  const method = route?.method ?? "GET";
  const path = route?.path ?? "";
  const acceptsBody = !["GET", "HEAD"].includes(method);
  const code = route?.rawCodeString || "";

  const bodyFields = new Set();
  const paramFields = new Set();
  const queryFields = new Set();

  if (code) {
    collectDestructuredFields(code, "body", bodyFields);
    collectMemberFields(code, "body", bodyFields);
    collectDestructuredFields(code, "params", paramFields);
    collectMemberFields(code, "params", paramFields);
    collectDestructuredFields(code, "query", queryFields);
    collectMemberFields(code, "query", queryFields);
  }

  let initialBody = "";
  let noBodyReason = "";

  if (!acceptsBody) {
    noBodyReason = `${method} requests do not send a request body.`;
  } else if (bodyFields.size > 0) {
    const template = {};
    for (const field of bodyFields) template[field] = "";
    initialBody = JSON.stringify(template, null, 2);
  } else if (route?.isFileRoute) {
    noBodyReason = "Select a file above. Leave JSON empty if there are no extra form fields.";
  } else if (paramFields.size > 0) {
    noBodyReason = "No body fields detected — this route reads from URL params. Leave empty to send without a body.";
  } else {
    noBodyReason = "No body fields detected. Leave empty to send without a body, or enter valid JSON.";
  }

  return {
    method,
    path,
    acceptsBody,
    params: [...paramFields],
    query: [...queryFields],
    bodyFields: [...bodyFields],
    initialBody,
    noBodyReason,
  };
}

export function validateBodyText(bodyText) {
  const trimmed = (bodyText ?? "").trim();
  if (!trimmed) return null;
  try {
    JSON.parse(trimmed);
    return null;
  } catch {
    return "Invalid JSON. Fix the body before sending, or leave it empty to send without a body.";
  }
}

export class RequestBodyError extends Error {}

export function prepareRequestPayload({ method, isFileRoute, bodyText, selectedFile, jwtToken }) {
  const acceptsBody = !["GET", "HEAD"].includes(method);
  const headers = {};
  if (jwtToken) headers.Authorization = `Bearer ${jwtToken}`;

  if (!acceptsBody) {
    return { headers, body: undefined };
  }

  const trimmed = (bodyText ?? "").trim();
  let parsedBody;
  if (trimmed !== "") {
    try {
      parsedBody = JSON.parse(trimmed);
    } catch {
      throw new RequestBodyError("Fix the JSON body before sending the request.");
    }
  }

  if (isFileRoute && selectedFile) {
    const formData = new FormData();
    formData.append("file", selectedFile);
    if (trimmed !== "" && parsedBody !== null) {
      if (typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
        throw new RequestBodyError("Multipart form fields must be a JSON object.");
      }
      for (const [key, value] of Object.entries(parsedBody)) {
        formData.append(key, value !== null && typeof value === "object" ? JSON.stringify(value) : value);
      }
    }
    return { headers, body: formData };
  }

  if (trimmed !== "") {
    headers["Content-Type"] = "application/json";
    return { headers, body: JSON.stringify(parsedBody) };
  }

  return { headers, body: undefined };
}

export function classifyRoutesResponse(status, data) {
  if (status === 401) {
    return {
      ok: false,
      clearRoutes: true,
      error: "Authentication required. Sign in to ExpressLens and retry.",
    };
  }
  if (status === 403) {
    return {
      ok: false,
      clearRoutes: true,
      error: data?.error
        ? `Access denied (HTTP 403): ${data.error}`
        : "Access denied (HTTP 403). Open ExpressLens from its server origin.",
    };
  }
  if (status < 200 || status >= 300) {
    return {
      ok: false,
      clearRoutes: false,
      error: data?.error
        ? `Could not load routes (HTTP ${status}): ${data.error}`
        : `Could not load routes (HTTP ${status}).`,
    };
  }
  if (data?.success === true && Array.isArray(data.routes)) {
    return { ok: true, routes: data.routes, error: null };
  }
  if (data?.success === false) {
    return {
      ok: false,
      clearRoutes: false,
      error: data.error || "Could not load routes.",
    };
  }
  return {
    ok: false,
    clearRoutes: false,
    error: "Unexpected response while loading routes.",
  };
}
