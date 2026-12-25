import { validateCheck } from "./response-checks.mjs";

export const SAVED_REQUESTS_KEY = "expresslens.saved-requests.v1";
export const SAVED_REQUESTS_VERSION = 1;
const MAX_SAVED_REQUESTS = 50;

// Reuse existing ExpressLens credential key conventions.
export const SECRET_KEY_RE = /password|passwd|passphrase|token|authorization|cookie|api[-_]?key|secret/i;
const EMBEDDED_CREDENTIAL_VALUE_RE = /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}|\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/i;
const GRAPHQL_SECRET_ARG_RE = /\b(password|passwd|passphrase|token|authorization|cookie|api[-_]?key|secret)\s*:\s*"([^"]+)"/i;

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasNonEmptyValue(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  return true;
}

function findSecretInValue(value, prefix) {
  if (typeof value === "string") {
    if (EMBEDDED_CREDENTIAL_VALUE_RE.test(value)) return prefix;
    return null;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findSecretInValue(value[i], `${prefix}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      const fieldPath = prefix ? `${prefix}.${key}` : key;
      if (SECRET_KEY_RE.test(key) && hasNonEmptyValue(item)) {
        return fieldPath;
      }
      const nested = findSecretInValue(item, fieldPath);
      if (nested) return nested;
    }
  }
  return null;
}

function findSecretInQueryString(search) {
  const params = new URLSearchParams(search || "");
  for (const [key, value] of params.entries()) {
    if (SECRET_KEY_RE.test(key) && hasNonEmptyValue(value)) {
      return `query parameter "${key}"`;
    }
    if (EMBEDDED_CREDENTIAL_VALUE_RE.test(value)) {
      return `query parameter "${key}"`;
    }
  }
  return null;
}

export function detectEmbeddedSecret(entry) {
  if (!entry || typeof entry !== "object") return null;

  if (entry.kind === "rest") {
    const queryHit = findSecretInQueryString(entry.query);
    if (queryHit) return queryHit;
    if (entry.body !== null && entry.body !== undefined) {
      const bodyHit = findSecretInValue(entry.body, "body");
      if (bodyHit) return `field "${bodyHit}"`;
    }
    return null;
  }

  if (entry.kind === "graphql") {
    const qIdx = typeof entry.endpoint === "string" ? entry.endpoint.indexOf("?") : -1;
    if (qIdx >= 0) {
      const queryHit = findSecretInQueryString(entry.endpoint.slice(qIdx));
      if (queryHit) return queryHit;
    }
    if (typeof entry.document === "string") {
      if (EMBEDDED_CREDENTIAL_VALUE_RE.test(entry.document)) {
        return "GraphQL document";
      }
      const argMatch = GRAPHQL_SECRET_ARG_RE.exec(entry.document);
      if (argMatch && hasNonEmptyValue(argMatch[2])) {
        return `GraphQL document field "${argMatch[1]}"`;
      }
    }
    if (entry.variables !== undefined) {
      const varHit = findSecretInValue(entry.variables, "variables");
      if (varHit) return `field "${varHit}"`;
    }
  }

  return null;
}

function normalizeChecks(checks) {
  if (!Array.isArray(checks)) return [];
  return checks.map(validateCheck).filter(Boolean);
}

export function validateSavedEntry(raw) {
  if (!isPlainObject(raw)) return null;
  if (typeof raw.id !== "string" || !raw.id.trim()) return null;
  if (typeof raw.name !== "string" || !raw.name.trim()) return null;
  const checks = normalizeChecks(raw.checks);
  const updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString();

  if (raw.kind === "rest") {
    if (typeof raw.method !== "string" || !/^[A-Z]+$/.test(raw.method)) return null;
    if (typeof raw.path !== "string" || !raw.path.startsWith("/")) return null;
    const query = typeof raw.query === "string" ? raw.query : "";
    const body = raw.body === undefined ? null : raw.body;
    return {
      id: raw.id.trim(),
      name: raw.name.trim(),
      kind: "rest",
      method: raw.method,
      path: raw.path,
      query,
      body,
      checks,
      updatedAt,
    };
  }

  if (raw.kind === "graphql") {
    if (typeof raw.endpoint !== "string" || !raw.endpoint.startsWith("/")) return null;
    if (typeof raw.document !== "string" || !raw.document.trim()) return null;
    if (!isPlainObject(raw.variables)) return null;
    const operationName = typeof raw.operationName === "string" ? raw.operationName.trim() : "";
    return {
      id: raw.id.trim(),
      name: raw.name.trim(),
      kind: "graphql",
      endpoint: raw.endpoint,
      document: raw.document,
      variables: raw.variables,
      operationName,
      checks,
      updatedAt,
    };
  }

  return null;
}

export function loadSavedRequests(storage = globalThis.localStorage) {
  if (!storage) return { items: [], warning: null };
  let rawText;
  try {
    rawText = storage.getItem(SAVED_REQUESTS_KEY);
  } catch {
    return { items: [], warning: "Could not read saved requests from browser storage." };
  }
  if (!rawText) return { items: [], warning: null };

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { items: [], warning: "Saved requests storage contained invalid JSON and was ignored." };
  }

  if (!isPlainObject(parsed) || parsed.version !== SAVED_REQUESTS_VERSION || !Array.isArray(parsed.requests)) {
    return { items: [], warning: "Saved requests storage format is unrecognized and was ignored." };
  }

  const items = [];
  let skipped = 0;
  for (const entry of parsed.requests) {
    const validated = validateSavedEntry(entry);
    if (validated) items.push(validated);
    else skipped += 1;
  }

  const warning =
    skipped > 0
      ? `Skipped ${skipped} invalid saved request entr${skipped === 1 ? "y" : "ies"}.`
      : null;

  return { items, warning };
}

export function persistSavedRequests(items, storage = globalThis.localStorage) {
  if (!storage) throw new Error("Browser storage is unavailable.");
  const payload = {
    version: SAVED_REQUESTS_VERSION,
    requests: items,
  };
  storage.setItem(SAVED_REQUESTS_KEY, JSON.stringify(payload));
}

export function saveRequestEntry(existingItems, draft, storage = globalThis.localStorage) {
  const secretField = detectEmbeddedSecret(draft);
  if (secretField) {
    return {
      ok: false,
      field: secretField,
      error: `Refused to save: remove embedded credential from ${secretField} before saving.`,
    };
  }

  const id = draft.id || `sr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const normalized = validateSavedEntry({
    ...draft,
    id,
    updatedAt: new Date().toISOString(),
  });
  if (!normalized) {
    return { ok: false, error: "Request entry is incomplete or invalid." };
  }

  const withoutSame = existingItems.filter((item) => item.id !== id);
  if (withoutSame.length >= MAX_SAVED_REQUESTS) {
    return { ok: false, error: `Limit reached (${MAX_SAVED_REQUESTS} saved requests). Delete one first.` };
  }

  const next = [normalized, ...withoutSame];
  persistSavedRequests(next, storage);
  return { ok: true, entry: normalized, items: next };
}

export function deleteRequestEntry(existingItems, id, storage = globalThis.localStorage) {
  const next = existingItems.filter((item) => item.id !== id);
  persistSavedRequests(next, storage);
  return next;
}
