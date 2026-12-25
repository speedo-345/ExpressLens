export function extractTemplateParams(routePath) {
  if (typeof routePath !== "string" || !routePath) return [];
  const params = new Set();
  for (const match of routePath.matchAll(/:([a-zA-Z_][a-zA-Z0-9_]*)/g)) {
    params.add(match[1]);
  }
  return [...params];
}

export function findUnresolvedParams(concreteUrl) {
  if (typeof concreteUrl !== "string" || !concreteUrl) return [];
  const pathOnly = concreteUrl.split(/[?#]/)[0];
  return extractTemplateParams(pathOnly);
}

export function summarizeHttpOperation(route, activePath, routeDraft) {
  const method = route?.method ?? "GET";
  const template = route?.path ?? "";
  const concreteUrl = activePath || template;
  const acceptsBody = routeDraft ? routeDraft.acceptsBody : !["GET", "HEAD"].includes(method);
  const templateParams = extractTemplateParams(template);
  const allParams = [...new Set([...templateParams, ...(routeDraft?.params ?? [])])];
  const unresolvedParams = findUnresolvedParams(concreteUrl);
  const queryHints = routeDraft?.query ?? [];
  const bodyFieldHints = routeDraft?.bodyFields ?? [];

  let bodySummaryKind = "unavailable";
  let bodySummaryText = "Request fields unavailable";

  if (!acceptsBody) {
    bodySummaryKind = "none";
    bodySummaryText = `No request body sent for ${method}.`;
  } else if (bodyFieldHints.length > 0) {
    bodySummaryKind = "inferred";
    bodySummaryText = "Inferred from handler source (hints only; required fields not guaranteed).";
  } else if (route?.isFileRoute) {
    bodySummaryKind = "multipart";
    bodySummaryText = "Multipart file upload route; extra form field schema unavailable.";
  }

  return {
    method,
    template,
    concreteUrl,
    isEdited: Boolean(concreteUrl && template && concreteUrl !== template),
    acceptsBody,
    params: allParams,
    unresolvedParams,
    queryHints,
    bodyFieldHints,
    bodySummaryKind,
    bodySummaryText,
  };
}

export function summarizeGraphQLOperation({ endpoint, operationName, variablesText }) {
  const trimmedOp = typeof operationName === "string" ? operationName.trim() : "";
  let variablesState = "valid";
  let variableNames = [];

  try {
    const parsed = JSON.parse(variablesText ?? "");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      variablesState = "not_object";
    } else {
      variableNames = Object.keys(parsed);
    }
  } catch {
    variablesState = "invalid_json";
  }

  return {
    method: "POST",
    endpoint: (endpoint ?? "").trim() || "(unset)",
    operationName: trimmedOp || null,
    variablesState,
    variableNames,
    schemaNote: "Variable types unavailable (no GraphQL schema loaded).",
  };
}
