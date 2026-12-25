export const CHECK_TYPES = ["status", "field_exists", "field_equals", "graphql_no_errors"];

export function validateCheck(check) {
  if (!check || typeof check !== "object" || Array.isArray(check)) return null;
  if (check.type === "status") {
    const code = Number(check.expected);
    if (!Number.isInteger(code) || code < 100 || code > 599) return null;
    return { type: "status", expected: code };
  }
  if (check.type === "field_exists") {
    if (typeof check.path !== "string" || !check.path.trim()) return null;
    return { type: "field_exists", path: check.path.trim() };
  }
  if (check.type === "field_equals") {
    if (typeof check.path !== "string" || !check.path.trim()) return null;
    if (!Object.hasOwn(check, "expected")) return null;
    return { type: "field_equals", path: check.path.trim(), expected: check.expected };
  }
  if (check.type === "graphql_no_errors") {
    return { type: "graphql_no_errors" };
  }
  return null;
}

// Kept self-contained so exported Node regression tests reuse identical semantics.
export function evaluateResponseCheck(check, context) {
  function lookupPath(root, dotPath) {
    let current = root;
    const segments = dotPath.split(".");
    for (const seg of segments) {
      if (current === null || current === undefined || typeof current !== "object") {
        return { found: false, value: undefined };
      }
      if (!Object.hasOwn(current, seg)) {
        return { found: false, value: undefined };
      }
      current = current[seg];
    }
    return { found: true, value: current };
  }

  function deepEqual(a, b) {
    if (Object.is(a, b)) return true;
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      return a.length === b.length && a.every((item, idx) => deepEqual(item, b[idx]));
    }
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    return keysA.length === keysB.length && keysA.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]));
  }

  if (check.type === "status") {
    const passed = context.httpStatus === check.expected;
    return {
      check,
      passed,
      reason: passed
        ? `HTTP status is ${context.httpStatus}.`
        : `Expected HTTP ${check.expected}, got ${context.httpStatus}.`,
    };
  }

  if (check.type === "field_exists") {
    if (!context.hasJson) {
      return {
        check,
        passed: false,
        reason: "Cannot evaluate field check: response body is missing or not valid JSON.",
      };
    }
    const found = lookupPath(context.json, check.path);
    return {
      check,
      passed: found.found,
      reason: found.found
        ? `Field '${check.path}' exists.`
        : `Field '${check.path}' does not exist.`,
    };
  }

  if (check.type === "field_equals") {
    if (!context.hasJson) {
      return {
        check,
        passed: false,
        reason: "Cannot evaluate field check: response body is missing or not valid JSON.",
      };
    }
    const found = lookupPath(context.json, check.path);
    if (!found.found) {
      return {
        check,
        passed: false,
        reason: `Field '${check.path}' does not exist.`,
      };
    }
    const passed = deepEqual(found.value, check.expected);
    return {
      check,
      passed,
      reason: passed
        ? `Field '${check.path}' equals ${JSON.stringify(check.expected)}.`
        : `Expected '${check.path}' to equal ${JSON.stringify(check.expected)}, got ${JSON.stringify(found.value)}.`,
    };
  }

  if (check.type === "graphql_no_errors") {
    if (!context.hasJson) {
      return {
        check,
        passed: false,
        reason: "Cannot evaluate GraphQL errors: response body is missing or not valid JSON.",
      };
    }
    const body = context.json;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return {
        check,
        passed: false,
        reason: "Cannot evaluate GraphQL errors: response is not a valid GraphQL JSON envelope.",
      };
    }
    const hasData = Object.hasOwn(body, "data");
    const hasErrors = Object.hasOwn(body, "errors");
    if (!hasData && !hasErrors) {
      return {
        check,
        passed: false,
        reason: "Cannot evaluate GraphQL errors: response is missing both 'data' and 'errors'.",
      };
    }
    if (hasErrors && !Array.isArray(body.errors)) {
      return {
        check,
        passed: false,
        reason: "Cannot evaluate GraphQL errors: 'errors' is not an array.",
      };
    }
    const count = hasErrors ? body.errors.length : 0;
    if (count > 0) {
      const firstMsg = body.errors[0]?.message ? `: ${body.errors[0].message}` : ".";
      return {
        check,
        passed: false,
        reason: `GraphQL returned ${count} error${count === 1 ? "" : "s"}${firstMsg}`,
      };
    }
    return {
      check,
      passed: true,
      reason: "No GraphQL errors returned.",
    };
  }

  return {
    check,
    passed: false,
    reason: `Unsupported check type '${check.type}'.`,
  };
}

export function evaluateChecks(checks, context) {
  if (!Array.isArray(checks) || checks.length === 0) return [];
  return checks.map((check) => evaluateResponseCheck(check, context));
}

export function describeCheck(check) {
  if (check.type === "status") return `Status == ${check.expected}`;
  if (check.type === "field_exists") return `Exists: ${check.path}`;
  if (check.type === "field_equals") return `${check.path} == ${JSON.stringify(check.expected)}`;
  if (check.type === "graphql_no_errors") return "No GraphQL errors";
  return check.type;
}
