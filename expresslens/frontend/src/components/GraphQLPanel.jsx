/**
 * ExpressLens — GraphQL Mode Panel (GraphQLPanel.jsx)
 *
 * Explicit GraphQL-over-HTTP editor alongside the existing HTTP editor.
 * Reuses same-origin request rules, finite timeouts, bearer auth, and the
 * shared Stage 1 TracePanel.
 */

import { useState, useCallback, useEffect, useRef } from "react";
import { StatusBadge } from "./ResponseWindow.jsx";
import TracePanel from "./TracePanel.jsx";
import { ResponseChecksEditor, ResponseChecksResults } from "./ResponseChecks.jsx";
import { SaveRequestControl } from "./SavedRequests.jsx";
import { GraphQLOperationSummary } from "./OperationSummary.jsx";
import { summarizeGraphQLOperation } from "../operation-summary.mjs";
import { evaluateChecks } from "../response-checks.mjs";
import { routeTemplate } from "../diagnostics.mjs";
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  fetchWithTimeout,
  formatFetchError,
} from "../request-utils.mjs";
import {
  DEFAULT_GRAPHQL_VARIABLES,
  classifyGraphQLFailure,
  parseGraphQLResponse,
  validateGraphQLRequest,
} from "../graphql-utils.mjs";

const DEFAULT_SAMPLE_QUERY = `query Product($id: ID!) {
  product(id: $id) {
    id
    name
  }
}`;

export default function GraphQLPanel({ routes, selectedRoute, savedEntry, jwtToken, recordDiagnostic, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS }) {
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const postRoutes = (routes ?? []).filter((r) => r.method === "POST");
  const initialEndpoint =
    savedEntry?.endpoint ||
    (selectedRoute?.method === "POST"
      ? selectedRoute.path
      : postRoutes.find((r) => /graphql/i.test(r.path))?.path || "/graphql");

  const [endpoint, setEndpoint] = useState(initialEndpoint);
  const [query, setQuery] = useState(() => savedEntry?.document ?? DEFAULT_SAMPLE_QUERY);
  const [variablesText, setVariablesText] = useState(() =>
    savedEntry ? JSON.stringify(savedEntry.variables, null, 2) : DEFAULT_GRAPHQL_VARIABLES
  );
  const [operationName, setOperationName] = useState(() => savedEntry?.operationName ?? "");
  const [checks, setChecks] = useState(() => savedEntry?.checks ?? []);
  const [checkResults, setCheckResults] = useState([]);
  const [editingSaved, setEditingSaved] = useState(() => savedEntry ?? null);
  const [validationError, setValidationError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState("request");

  const [result, setResult] = useState(null);
  const [traceId, setTraceId] = useState(null);
  const [traceState, setTraceState] = useState({ loading: false, error: null, status: null, trace: null });

  const loadTraceById = useCallback(async (id) => {
    if (!id) return;
    setTraceState({ loading: true, error: null, status: null, trace: null });
    try {
      const res = await fetchWithTimeout(
        `/__expresslens_traces/${encodeURIComponent(id)}`,
        {},
        DEFAULT_REQUEST_TIMEOUT_MS
      );
      const data = await res.json().catch(() => null);
      if (!active.current) return;
      if (res.ok && data?.success && data.trace) {
        setTraceState({ loading: false, error: null, status: "ok", trace: data.trace });
      } else {
        setTraceState({
          loading: false,
          error: data?.error || `Could not load trace (HTTP ${res.status}).`,
          status: data?.status || (res.status === 401 || res.status === 403 ? "unauthorized" : "error"),
          trace: null,
        });
      }
    } catch (err) {
      if (!active.current) return;
      setTraceState({
        loading: false,
        error: formatFetchError(err, DEFAULT_REQUEST_TIMEOUT_MS, "Could not load trace."),
        status: "error",
        trace: null,
      });
    }
  }, []);

  const handleOpenTrace = useCallback(() => {
    if (!traceId) return;
    setActiveTab("trace");
    loadTraceById(traceId);
  }, [traceId, loadTraceById]);

  const handleTabChange = useCallback((nextTab) => {
    setActiveTab(nextTab);
    if (nextTab === "trace" && traceId && !traceState.trace && !traceState.loading && !traceState.error) {
      loadTraceById(traceId);
    }
  }, [traceId, traceState.trace, traceState.loading, traceState.error, loadTraceById]);

  const handleSend = useCallback(async () => {
    const validated = validateGraphQLRequest({
      endpoint,
      query,
      variablesText,
      operationName,
      origin: window.location.origin,
    });

    if (!validated.ok) {
      setValidationError(validated.error);
      return;
    }

    setValidationError(null);
    setLoading(true);
    setResult(null);
    setTraceId(null);
    setTraceState({ loading: false, error: null, status: null, trace: null });
    setCheckResults([]);

    const headers = { ...validated.headers };
    if (jwtToken) headers.Authorization = `Bearer ${jwtToken}`;
    const start = performance.now();
    const path = validated.url.pathname;
    const sent = { method: "POST", protocol: "GraphQL", path, template: routeTemplate(routes, "POST", path) };

    try {
      const res = await fetchWithTimeout(
        validated.url,
        {
          method: "POST",
          headers,
          body: validated.body,
        },
        timeoutMs
      );
      const rawText = await res.text();
      const elapsed = Math.round(performance.now() - start);
      const responseTraceId = res.headers.get("x-expresslens-trace-id");

      const parsed = parseGraphQLResponse(res.headers.get("content-type") || "", rawText);
      const hasJson = parsed.kind !== "non_json";
      const results = evaluateChecks(checks, { httpStatus: res.status, hasJson, json: parsed.raw });
      recordDiagnostic({
        ...sent, status: res.status, elapsed, body: rawText, checks: results,
        kind: parsed.kind, graphqlErrorPath: parsed.errors[0]?.path, headers: res.headers,
      });
      if (!active.current) return;
      if (responseTraceId) setTraceId(responseTraceId);
      setCheckResults(results);
      setResult({
        httpStatus: res.status,
        elapsed,
        endpoint: validated.url.pathname + validated.url.search,
        ...parsed,
      });
      setActiveTab("response");
    } catch (err) {
      const elapsed = Math.round(performance.now() - start);
      const failure = classifyGraphQLFailure(err, timeoutMs);
      recordDiagnostic({ ...sent, elapsed, kind: failure.kind });
      if (!active.current) return;
      setResult({
        httpStatus: 0,
        elapsed,
        endpoint,
        kind: failure.kind,
        error: failure.error,
        hasData: false,
        hasErrors: false,
        data: undefined,
        errors: [],
      });
      setActiveTab("response");
    } finally {
      if (active.current) setLoading(false);
    }
  }, [endpoint, query, variablesText, operationName, checks, jwtToken, timeoutMs, routes, recordDiagnostic]);

  const buildSavedDraft = useCallback(() => {
    const validated = validateGraphQLRequest({
      endpoint,
      query,
      variablesText,
      operationName,
      origin: window.location.origin,
    });
    if (!validated.ok) return { ok: false, error: validated.error };
    return {
      ok: true,
      draft: {
        kind: "graphql",
        endpoint: validated.url.pathname + validated.url.search,
        document: query,
        variables: validated.payload.variables,
        operationName: validated.payload.operationName || "",
        checks,
      },
    };
  }, [endpoint, query, variablesText, operationName, checks]);

  const tabs = [
    { id: "request", label: "Query" },
    { id: "response", label: "Response" },
    ...(traceId ? [{ id: "trace", label: "Trace" }] : []),
  ];

  const [copiedKey, setCopiedKey] = useState(null);
  const copyText = (key, text) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
    }).catch(() => {});
  };

  const handleFormatVariables = () => {
    try {
      setVariablesText(JSON.stringify(JSON.parse(variablesText), null, 2));
      if (validationError) setValidationError(null);
    } catch {
      setValidationError("Variables must be a valid JSON object.");
    }
  };

  const graphqlSummary = summarizeGraphQLOperation({ endpoint, operationName, variablesText });

  const graphqlBadge = (() => {
    if (!result) return null;
    if (result.kind === "ok") return { label: "GraphQL OK", cls: "text-emerald-200 bg-emerald-500/15 border-emerald-400/30" };
    if (result.kind === "partial") return { label: "Partial (data + errors)", cls: "text-amber-200 bg-amber-500/15 border-amber-400/30" };
    if (result.kind === "graphql_error") return { label: "GraphQL errors", cls: "text-red-200 bg-red-500/15 border-red-400/30" };
    if (result.kind === "invalid_envelope") return { label: "Invalid envelope", cls: "text-red-200 bg-red-500/15 border-red-400/30" };
    if (result.kind === "non_json") return { label: "Non-JSON reply", cls: "text-amber-200 bg-amber-500/15 border-amber-400/30" };
    if (result.kind === "timeout") return { label: "Timeout", cls: "text-red-200 bg-red-500/15 border-red-400/30" };
    return { label: "Transport error", cls: "text-red-200 bg-red-500/15 border-red-400/30" };
  })();

  return (
    <main className="flex-1 flex flex-col overflow-hidden min-h-0">
      {/* Top bar */}
      <div data-guide="request" className="px-4 sm:px-5 py-3 border-b border-[#252b36] flex flex-wrap items-center gap-2.5 bg-[#161920]">
        <div className="flex items-center gap-2 flex-1 min-w-[14rem] bg-[#0c0e12] border border-[#2d3544] rounded-lg px-2.5 py-1.5 focus-within:border-[#3b82f6]">
          <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded border bg-blue-500/15 text-blue-200 border-blue-400/30 flex-shrink-0">
            POST
          </span>
          {postRoutes.length > 0 && (
            <select
              aria-label="Discovered POST endpoints"
              value=""
              onChange={(e) => {
                if (e.target.value) setEndpoint(e.target.value);
              }}
              className="bg-[#1b2029] text-xs font-mono text-[#e5e7eb] border border-[#364050] rounded-md px-2 py-1 outline-none focus:border-[#3b82f6] max-w-[10rem]"
            >
              <option value="">Choose route</option>
              {postRoutes.map((r) => (
                <option key={r.id} value={r.path}>{r.path}</option>
              ))}
            </select>
          )}
          <input
            type="text"
            id="graphql-endpoint-input"
            aria-label="GraphQL endpoint"
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
            placeholder="/graphql"
            className="text-[14px] text-[#f3f4f6] font-mono bg-transparent outline-none flex-1 min-w-[6rem] py-0.5 placeholder-[#7d889a]"
          />
        </div>
        <button
          type="button"
          id="send-graphql-btn"
          onClick={handleSend}
          disabled={loading}
          className="bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-50 text-white text-[13px] font-semibold px-5 py-2 rounded-lg transition-colors flex-shrink-0"
        >
          {loading ? "Sending…" : "Send query"}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-[#252b36] px-4 sm:px-5 bg-[#161920] gap-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            id={`gql-tab-${tab.id}`}
            onClick={() => handleTabChange(tab.id)}
            className={`py-2.5 px-4 text-[13px] font-medium transition-colors border-b-2 -mb-px ${
              activeTab === tab.id
                ? "border-[#3b82f6] text-white"
                : "border-transparent text-[#c9d1dc] hover:text-white hover:bg-[#1e232d]/60"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-hidden flex flex-col min-h-0">
        {activeTab === "request" && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 flex flex-col gap-3.5 min-h-0">
            <GraphQLOperationSummary summary={graphqlSummary} variablesText={variablesText} />

            {validationError && (
              <div
                role="alert"
                id="graphql-validation-error"
                className="rounded-lg border border-red-400/35 bg-red-500/15 px-4 py-2.5 text-[13px] text-red-100"
              >
                {validationError}
              </div>
            )}

            <label className="flex flex-col gap-1.5 text-[13px] font-medium text-[#e5e7eb]">
              <span>
                Operation name <span className="font-normal text-[#98a3b3]">(optional)</span>
              </span>
              <input
                type="text"
                id="graphql-operation-input"
                aria-label="GraphQL operation name"
                value={operationName}
                onChange={(e) => setOperationName(e.target.value)}
                placeholder="Product"
                className="bg-[#0c0e12] border border-[#2d3544] rounded-lg px-3.5 py-2 text-[13.5px] text-[#f3f4f6] font-mono placeholder-[#7d889a] focus:outline-none focus:border-[#3b82f6]"
              />
            </label>

            <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="graphql-query-editor" className="text-[13px] font-medium text-[#e5e7eb]">
                  Document
                </label>
                <textarea
                  id="graphql-query-editor"
                  aria-label="GraphQL query"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  spellCheck={false}
                  rows={8}
                  className="min-h-[200px] w-full bg-[#0c0e12] border border-[#2d3544] rounded-lg px-4 py-3 text-[13.5px] text-[#f3f4f6] font-mono focus:outline-none focus:border-[#3b82f6] resize-y leading-6"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="graphql-variables-editor" className="text-[13px] font-medium text-[#e5e7eb]">
                    Variables <span className="font-normal text-[#98a3b3]">(JSON object)</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleFormatVariables}
                    className="text-xs font-medium text-[#c9d1dc] hover:text-white px-2.5 py-0.5 rounded-md border border-[#364050] bg-[#1e232d] hover:bg-[#272e3b] transition-colors"
                  >
                    Format
                  </button>
                </div>
                <textarea
                  id="graphql-variables-editor"
                  aria-label="GraphQL variables"
                  value={variablesText}
                  onChange={(e) => {
                    setVariablesText(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  spellCheck={false}
                  rows={8}
                  className="min-h-[200px] w-full bg-[#0c0e12] border border-[#2d3544] rounded-lg px-4 py-3 text-[13.5px] text-[#f3f4f6] font-mono focus:outline-none focus:border-[#3b82f6] resize-y leading-6"
                />
              </div>
            </div>

            <ResponseChecksEditor checks={checks} onChange={setChecks} includeGraphQL />

            <SaveRequestControl
              buildDraft={buildSavedDraft}
              editingEntry={editingSaved}
              onSaved={setEditingSaved}
              onClearEditing={() => setEditingSaved(null)}
            />
          </div>
        )}

        {activeTab === "response" && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            {!result ? (
              <div className="flex flex-col items-center justify-center h-full text-center p-6">
                <div className="rounded-xl border border-[#252b36] bg-[#161920] px-7 py-6 max-w-sm space-y-2">
                  <h2 className="text-[15px] font-semibold text-[#f3f4f6]">No GraphQL response yet</h2>
                  <p className="text-[13px] text-[#b0bac9] leading-relaxed">
                    Click <strong className="text-[#f3f4f6]">Send query</strong> to inspect HTTP status, data, errors, and response checks.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3.5">
                <div className="flex items-center gap-3 flex-wrap pb-3 border-b border-[#252b36]">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-[#b0bac9]">HTTP</span>
                    <StatusBadge code={result.httpStatus} />
                  </div>
                  {graphqlBadge && (
                    <span
                      id="graphql-result-badge"
                      className={`px-2.5 py-0.5 rounded-md border text-xs font-semibold ${graphqlBadge.cls}`}
                    >
                      {graphqlBadge.label}
                    </span>
                  )}
                  <span className="text-[13px] text-[#c9d1dc] font-mono break-all">{result.endpoint}</span>
                  <div className="ml-auto flex items-center gap-3">
                    {traceId && (
                      <button
                        type="button"
                        id="open-trace-btn"
                        onClick={handleOpenTrace}
                        className="rounded-md border border-blue-400/40 bg-blue-500/15 px-3 py-1 text-xs font-semibold text-blue-200 hover:bg-blue-500/25 transition-colors"
                      >
                        Open trace
                      </button>
                    )}
                    <span className="text-xs font-mono text-[#c9d1dc]">{result.elapsed} ms</span>
                  </div>
                </div>

                {result.error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-400/35 bg-red-500/15 px-4 py-3 text-[13px] text-red-100"
                  >
                    {result.error}
                  </div>
                )}

                <ResponseChecksResults results={checkResults} />

                <div className={`grid gap-3.5 ${result.hasData && result.hasErrors ? "xl:grid-cols-2" : "grid-cols-1"}`}>
                  {result.hasData && (
                    <section id="graphql-data-section" className="rounded-lg border border-[#2d3544] bg-[#0c0e12] overflow-hidden min-w-0">
                      <div className="px-4 py-2 bg-[#161920] border-b border-[#252b36] flex items-center justify-between">
                        <span className="text-xs font-semibold text-emerald-200">GraphQL data</span>
                        <button
                          type="button"
                          onClick={() => copyText("data", JSON.stringify(result.data, null, 2))}
                          className="text-xs text-[#c9d1dc] hover:text-white px-2 py-0.5 rounded border border-[#364050] bg-[#1e232d]"
                        >
                          {copiedKey === "data" ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <pre className="p-4 text-[13.5px] font-mono text-[#e6edf3] leading-6 overflow-auto max-h-[55vh]">
                        {JSON.stringify(result.data, null, 2)}
                      </pre>
                    </section>
                  )}

                  {result.hasErrors && (
                    <section id="graphql-errors-section" className="rounded-lg border border-red-400/30 bg-[#0c0e12] overflow-hidden min-w-0">
                      <div className="px-4 py-2 bg-red-500/10 border-b border-red-400/20 flex items-center justify-between">
                        <span className="text-xs font-semibold text-red-200">GraphQL errors ({result.errors.length})</span>
                        <button
                          type="button"
                          onClick={() => copyText("errors", JSON.stringify(result.errors, null, 2))}
                          className="text-xs text-red-100 hover:text-white px-2 py-0.5 rounded border border-red-400/30 bg-red-500/10"
                        >
                          {copiedKey === "errors" ? "Copied" : "Copy"}
                        </button>
                      </div>
                      <pre className="p-4 text-[13.5px] font-mono text-red-100 leading-6 overflow-auto max-h-[55vh]">
                        {JSON.stringify(result.errors, null, 2)}
                      </pre>
                    </section>
                  )}
                </div>

                {result.kind === "non_json" && (
                  <section className="rounded-lg border border-[#2d3544] bg-[#0c0e12] overflow-hidden">
                    <div className="px-4 py-2 bg-[#161920] border-b border-[#252b36] text-xs font-semibold text-[#c9d1dc]">
                      Raw response body
                    </div>
                    <pre className="p-4 text-[13.5px] font-mono text-[#e6edf3] leading-6 overflow-auto">
                      {result.rawText || "(empty response)"}
                    </pre>
                  </section>
                )}

                {result.kind === "invalid_envelope" && (
                  <section className="rounded-lg border border-[#2d3544] bg-[#0c0e12] overflow-hidden">
                    <div className="px-4 py-2 bg-[#161920] border-b border-[#252b36] text-xs font-semibold text-[#c9d1dc]">
                      Received JSON
                    </div>
                    <pre className="p-4 text-[13.5px] font-mono text-[#e6edf3] leading-6 overflow-auto">
                      {JSON.stringify(result.raw, null, 2)}
                    </pre>
                  </section>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === "trace" && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            <TracePanel
              traceId={traceId}
              traceState={traceState}
              onLoadTrace={() => loadTraceById(traceId)}
              operationKey={`POST ${result?.endpoint || endpoint}${operationName.trim() ? `#${operationName.trim()}` : ""}`}
            />
          </div>
        )}
      </div>
    </main>
  );
}
