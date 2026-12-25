import { DEFAULT_REQUEST_TIMEOUT_MS, isTimeoutError } from "./request-utils.mjs";

export const DEFAULT_GRAPHQL_VARIABLES = "{}";

export function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function validateGraphQLRequest({ endpoint, query, variablesText, operationName, origin }) {
  const trimmedEndpoint = (endpoint ?? "").trim();
  if (!trimmedEndpoint) {
    return { ok: false, error: "Enter a GraphQL endpoint path.", field: "endpoint" };
  }

  let url;
  try {
    url = new URL(trimmedEndpoint, origin);
  } catch {
    return { ok: false, error: "Enter a valid same-origin GraphQL endpoint path.", field: "endpoint" };
  }
  if (url.origin !== origin || !["http:", "https:"].includes(url.protocol)) {
    return { ok: false, error: "GraphQL endpoint must be on this server origin.", field: "endpoint" };
  }

  if (typeof query !== "string" || !query.trim()) {
    return { ok: false, error: "GraphQL query document is required.", field: "query" };
  }

  let parsedVariables;
  try {
    parsedVariables = JSON.parse(variablesText ?? "");
  } catch {
    return { ok: false, error: "Variables must be valid JSON object.", field: "variables" };
  }
  if (!isPlainObject(parsedVariables)) {
    return { ok: false, error: "Variables must parse as a JSON object.", field: "variables" };
  }

  const trimmedOp = typeof operationName === "string" ? operationName.trim() : "";
  const payload = {
    query,
    variables: parsedVariables,
  };
  if (trimmedOp) {
    payload.operationName = trimmedOp;
  }

  return {
    ok: true,
    url,
    payload,
    body: JSON.stringify(payload),
    headers: {
      "Content-Type": "application/json",
      Accept: "application/graphql-response+json, application/json",
    },
  };
}

export function parseGraphQLResponse(contentType, rawText) {
  const isJsonMediaType =
    typeof contentType === "string" &&
    /(?:application\/graphql-response\+json|application\/json|\+json)\b/i.test(contentType);

  if (!isJsonMediaType) {
    return {
      kind: "non_json",
      error: "Server returned a non-JSON response.",
      rawText: rawText ?? "",
      hasData: false,
      hasErrors: false,
      data: undefined,
      errors: [],
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      kind: "non_json",
      error: "Server returned invalid JSON.",
      rawText: rawText ?? "",
      hasData: false,
      hasErrors: false,
      data: undefined,
      errors: [],
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      kind: "invalid_envelope",
      error: "Invalid GraphQL response envelope: expected a JSON object.",
      raw: parsed,
      hasData: false,
      hasErrors: false,
      data: undefined,
      errors: [],
    };
  }

  const hasData = Object.hasOwn(parsed, "data");
  const hasErrorsKey = Object.hasOwn(parsed, "errors");

  if (!hasData && !hasErrorsKey) {
    return {
      kind: "invalid_envelope",
      error: "Invalid GraphQL response envelope: missing both 'data' and 'errors'.",
      raw: parsed,
      hasData: false,
      hasErrors: false,
      data: undefined,
      errors: [],
    };
  }

  if (hasData && parsed.data !== null && !isPlainObject(parsed.data)) {
    return {
      kind: "invalid_envelope",
      error: "Invalid GraphQL response envelope: 'data' must be an object or null.",
      raw: parsed,
      hasData: false,
      hasErrors: false,
      data: undefined,
      errors: [],
    };
  }

  if (hasErrorsKey && !Array.isArray(parsed.errors)) {
    return {
      kind: "invalid_envelope",
      error: "Invalid GraphQL response envelope: 'errors' must be an array.",
      raw: parsed,
      hasData: false,
      hasErrors: false,
      data: undefined,
      errors: [],
    };
  }

  const errors = hasErrorsKey ? parsed.errors : [];
  const hasErrors = errors.length > 0;
  const kind = hasData && hasErrors ? "partial" : hasErrors ? "graphql_error" : "ok";

  return {
    kind,
    error: null,
    hasData,
    hasErrors,
    data: hasData ? parsed.data : undefined,
    errors,
    extensions: Object.hasOwn(parsed, "extensions") ? parsed.extensions : undefined,
    raw: parsed,
  };
}

export function classifyGraphQLFailure(error, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
  if (isTimeoutError(error)) {
    const seconds = Math.round(timeoutMs / 1000);
    return {
      kind: "timeout",
      error: `GraphQL request timed out after ${seconds} second${seconds === 1 ? "" : "s"}.`,
    };
  }
  return {
    kind: "transport",
    error: error?.message || "Could not reach GraphQL endpoint.",
  };
}
