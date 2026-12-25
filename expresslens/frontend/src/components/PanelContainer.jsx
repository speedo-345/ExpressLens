import { useState, useCallback, useMemo, useEffect, useRef } from "react";
import RequestPanel from "./RequestPanel.jsx";
import GraphQLPanel from "./GraphQLPanel.jsx";
import { evaluateChecks } from "../response-checks.mjs";
import { routeTemplate } from "../diagnostics.mjs";
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  AI_REQUEST_TIMEOUT_MS,
  BATCH_AI_REQUEST_TIMEOUT_MS,
  PING_TIMEOUT_MS,
  buildRouteDraft,
  fetchWithTimeout,
  formatFetchError,
  isTimeoutError,
  prepareRequestPayload,
  RequestBodyError,
  validateBodyText,
} from "../request-utils.mjs";

/**
 * Substitutes Express-style URL params (e.g. :id, :userId) with values
 * from the current panel response context.
 */
function substituteParams(routePath, context) {
  if (!routePath || !context || Object.keys(context).length === 0) return routePath;
  return routePath.replace(/:([a-zA-Z_][a-zA-Z_0-9]*)/g, (match, paramName) => {
    const aliases = { id: context._id, userId: context.id };
    const value = Object.hasOwn(context, paramName)
      ? context[paramName]
      : Object.hasOwn(aliases, paramName) ? aliases[paramName] : undefined;
    return value == null ? match : encodeURIComponent(value);
  });
}

export default function PanelContainer(props) {
  const [context, setContext] = useState({});
  const [history, setHistory] = useState([]);
  const [mode, setMode] = useState("http");

  useEffect(() => {
    if (!props.savedTicket?.entry) return;
    setMode(props.savedTicket.entry.kind === "graphql" ? "graphql" : "http");
  }, [props.savedTicket?.seq]);

  const modeBar = (
    <div className="flex items-center justify-between gap-3 border-b border-[#252b36] bg-[#161920] px-4 sm:px-5 py-2">
      <div className="flex items-center gap-3">
        <span className="text-xs font-semibold text-[#c9d1dc]">Mode</span>
        <div
          role="group"
          aria-label="Request mode"
          className="inline-flex items-center rounded-lg bg-[#0c0e12] border border-[#2d3544] p-0.5 gap-0.5"
        >
          <button
            type="button"
            id="mode-http-btn"
            aria-pressed={mode === "http"}
            onClick={() => setMode("http")}
            className={`rounded-md px-3.5 py-1 text-[13px] font-medium transition-colors ${
              mode === "http"
                ? "bg-[#3b82f6] text-white"
                : "text-[#c9d1dc] hover:text-white hover:bg-[#1e232d]"
            }`}
          >
            HTTP
          </button>
          <button
            type="button"
            id="mode-graphql-btn"
            aria-pressed={mode === "graphql"}
            onClick={() => setMode("graphql")}
            className={`rounded-md px-3.5 py-1 text-[13px] font-medium transition-colors ${
              mode === "graphql"
                ? "bg-[#3b82f6] text-white"
                : "text-[#c9d1dc] hover:text-white hover:bg-[#1e232d]"
            }`}
          >
            GraphQL
          </button>
        </div>
      </div>
      <span className="hidden sm:inline text-xs text-[#98a3b3]">
        {mode === "graphql" ? "GraphQL over HTTP (POST)" : "REST & HTTP requests"}
      </span>
    </div>
  );

  if (mode === "graphql") {
    return (
      <div
        className="relative flex-1 flex flex-col min-h-0 min-w-0 bg-[#0f1115]"
        onClick={props.onClickFocus}
      >
        {modeBar}
        <GraphQLPanel
          recordDiagnostic={props.recordDiagnostic}
          key={props.savedTicket?.entry?.kind === "graphql" ? `gql-${props.savedTicket.seq}` : "gql-default"}
          routes={props.routes}
          selectedRoute={props.route}
          savedEntry={props.savedTicket?.entry?.kind === "graphql" ? props.savedTicket.entry : null}
          jwtToken={props.jwtToken}
        />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 min-w-0 bg-[#0f1115]">
      {modeBar}
      <RoutePanel
        key={`${props.route?.id ?? "empty"}-${props.savedTicket?.entry?.kind === "rest" ? props.savedTicket.seq : "base"}`}
        {...props}
        savedEntry={props.savedTicket?.entry?.kind === "rest" ? props.savedTicket.entry : null}
        context={context}
        setContext={setContext}
        history={history}
        setHistory={setHistory}
      />
    </div>
  );
}

function collectContext(value, result = {}) {
  if (!value || typeof value !== "object") return result;
  for (const [key, field] of Object.entries(value)) {
    if (["id", "_id", "userId", "productId", "email"].includes(key) && typeof field === "string") {
      result[key] = field;
    } else if (field && typeof field === "object") {
      collectContext(field, result);
    }
  }
  return result;
}

function RoutePanel({ route, routes, recordDiagnostic, savedEntry, onUpdateRoutes, analyticsMap, onUpdateAnalytics, isFocused, onClickFocus, jwtToken, context, setContext, history, setHistory, welcome, onOpenGuide, onDismissGuide }) {
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const rememberContext = useCallback((response) => {
    if (!active.current) return;
    const values = collectContext(response);
    if (Object.keys(values).length) setContext((previous) => ({ ...previous, ...values }));
  }, [setContext]);
  const routeDraft = useMemo(() => buildRouteDraft(route), [route]);
  const [bodyText, setBodyText] = useState(() => {
    if (savedEntry) {
      return savedEntry.body === null || savedEntry.body === undefined
        ? ""
        : JSON.stringify(savedEntry.body, null, 2);
    }
    return routeDraft.initialBody;
  });
  const [bodyError, setBodyError] = useState(null);
  const [aiError, setAiError] = useState(null);
  const [checks, setChecks] = useState(() => savedEntry?.checks ?? []);
  const [checkResults, setCheckResults] = useState([]);
  const [editingSaved, setEditingSaved] = useState(() => savedEntry ?? null);
  const [response, setResponse] = useState(null);
  const [testRequest, setTestRequest] = useState(null);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [fuzzLoading, setFuzzLoading] = useState(false);
  const [fuzzReport, setFuzzReport] = useState(null);
  const [fuzzAnalysis, setFuzzAnalysis] = useState(null);
  const [seedLoading, setSeedLoading] = useState(false);
  const [seedReport, setSeedReport] = useState(null);

  // File Upload State
  const [selectedFile, setSelectedFile] = useState(null);

  const [requestLatency, setRequestLatency] = useState(null);
  const [traceId, setTraceId] = useState(null);
  const [traceState, setTraceState] = useState({ loading: false, error: null, status: null, trace: null });
  const [activeTab, setActiveTab] = useState("body");
  const [pathOverride, setPathOverride] = useState(() =>
    savedEntry ? `${savedEntry.path}${savedEntry.query || ""}` : null
  ); // null means use auto-resolved

  // Auto-resolve the active path by substituting params from the current panel
  const activePath = useMemo(() => {
    if (pathOverride !== null) return pathOverride;
    return substituteParams(route?.path, context);
  }, [route?.path, context, pathOverride]);

  const handleBodyChange = useCallback((nextText) => {
    setBodyText(nextText);
    setBodyError(validateBodyText(nextText));
  }, []);

  const handleGenerateAI = useCallback(async () => {
    if (!route) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetchWithTimeout("/__expresslens_analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawCodeString: route.rawCodeString,
          routeId: route.id,
          globalContext: context
        }),
      }, AI_REQUEST_TIMEOUT_MS);
      const data = await res.json().catch(() => null);
      if (!active.current) return;
      if (res.ok && data?.success) {
        const formatted = JSON.stringify(data.payload, null, 2);
        setBodyText(formatted);
        setBodyError(null);
        onUpdateRoutes();
      } else {
        setAiError(data?.error ? `AI error: ${data.error}` : `AI request failed (HTTP ${res.status}).`);
      }
    } catch (err) {
      if (!active.current) return;
      setAiError(formatFetchError(err, AI_REQUEST_TIMEOUT_MS, "Could not reach AI endpoint."));
    } finally {
      if (active.current) setAiLoading(false);
    }
  }, [route, onUpdateRoutes, context]);

  const handleFuzz = useCallback(async (numPayloads) => {
    if (!route) return;
    setFuzzLoading(true);
    setFuzzReport(null);
    setFuzzAnalysis(null);
    try {
      const res = await fetchWithTimeout("/__expresslens_fuzz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawCodeString: route.rawCodeString,
          routeId: route.id,
          targetPath: route.path,
          method: route.method,
          numPayloads: numPayloads || 3,
          jwtToken
        }),
      }, BATCH_AI_REQUEST_TIMEOUT_MS);
      const data = await res.json().catch(() => null);
      if (!active.current) return;
      if (res.ok && data?.success) {
        setFuzzReport(data.report);
        setFuzzAnalysis(data.analysis);
      } else {
        alert("Fuzz Error: " + (data?.error || `HTTP ${res.status}`));
      }
    } catch (err) {
      if (!active.current) return;
      alert("Could not reach Fuzz endpoint: " + formatFetchError(err, BATCH_AI_REQUEST_TIMEOUT_MS));
    } finally {
      if (active.current) setFuzzLoading(false);
    }
  }, [route, jwtToken]);

  const handleSeed = useCallback(async (count) => {
    if (!route) return;
    setSeedLoading(true);
    setSeedReport(null);
    try {
      const res = await fetchWithTimeout("/__expresslens_seed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawCodeString: route.rawCodeString,
          targetPath: route.path,
          method: route.method,
          count,
          jwtToken
        }),
      }, BATCH_AI_REQUEST_TIMEOUT_MS);
      const data = await res.json().catch(() => null);
      if (!active.current) return;
      if (res.ok && data?.success) {
        setSeedReport(data.report);
        onUpdateRoutes(); // Refresh to see new data in lists
        
        for (const result of data.report ?? []) {
          if (result.success) rememberContext(result.response);
        }
      } else {
        alert("Seed Error: " + (data?.error || `HTTP ${res.status}`));
      }
    } catch (err) {
      if (!active.current) return;
      alert("Could not reach Seed endpoint: " + formatFetchError(err, BATCH_AI_REQUEST_TIMEOUT_MS));
    } finally {
      if (active.current) setSeedLoading(false);
    }
  }, [route, jwtToken, onUpdateRoutes, rememberContext]);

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

  const handleTabChange = useCallback((nextTab) => {
    setActiveTab(nextTab);
    if (nextTab === "trace" && traceId && !traceState.trace && !traceState.loading && !traceState.error) {
      loadTraceById(traceId);
    }
  }, [traceId, traceState.trace, traceState.loading, traceState.error, loadTraceById]);

  const handleOpenTrace = useCallback(() => {
    if (!traceId) return;
    setActiveTab("trace");
    loadTraceById(traceId);
  }, [traceId, loadTraceById]);

  const clearResult = useCallback(() => {
    setTestRequest(null);
    setResponse(null);
    setStatus(null);
    setRequestLatency(null);
    setTraceId(null);
    setTraceState({ loading: false, error: null, status: null, trace: null });
    setCheckResults([]);
  }, []);

  const handleSend = useCallback(async () => {
    if (!route) return;
    setLoading(true);
    const start = performance.now();
    let sent;

    try {
      const requestUrl = new URL(activePath, window.location.origin);
      if (requestUrl.origin !== window.location.origin) {
        throw new Error("Enter a URL on this server.");
      }

      const { headers: reqHeaders, body: reqBody } = prepareRequestPayload({
        method: route.method,
        isFileRoute: route.isFileRoute,
        bodyText,
        selectedFile,
        jwtToken,
      });

      const template = routeTemplate(routes, route.method, requestUrl.pathname);
      sent = { method: route.method, protocol: "HTTP", path: requestUrl.pathname, template };
      setBodyError(null);
      clearResult();
      const res = await fetchWithTimeout(requestUrl, {
        method: route.method,
        headers: reqHeaders,
        body: reqBody,
      }, DEFAULT_REQUEST_TIMEOUT_MS);

      const text = await res.text();
      const elapsed = Math.round(performance.now() - start);
      const responseTraceId = res.headers.get("x-expresslens-trace-id");
      let json = text;
      let hasJson = false;
      const expectsJson = route.method !== "HEAD" && ![204, 205, 304].includes(res.status) &&
        res.headers.get("content-type")?.toLowerCase().includes("json");
      if (expectsJson && text) {
        try {
          json = JSON.parse(text);
          hasJson = true;
        } catch {
          // Keep the original response when the server returns invalid JSON.
        }
      }
      const results = evaluateChecks(checks, { httpStatus: res.status, hasJson, json });
      recordDiagnostic({
        ...sent, status: res.status, elapsed, body: text, checks: results, headers: res.headers,
        kind: expectsJson && !hasJson ? "invalid_json" : undefined,
      });
      if (!active.current) return;
      setRequestLatency(elapsed);
      if (responseTraceId) setTraceId(responseTraceId);
      setStatus(res.status);
      setResponse(json);
      setCheckResults(results);
      if (!res.redirected && !(reqBody instanceof FormData)) {
        setTestRequest({
          routeId: route.id,
          status: res.status,
          hasJson,
          request: {
            method: route.method,
            pathname: requestUrl.pathname,
            search: requestUrl.search,
            body: reqBody,
            bearer: Boolean(reqHeaders.Authorization),
          },
        });
      }
      setActiveTab("response");

      if (res.ok && hasJson) rememberContext(json);

      fetchWithTimeout("/__expresslens_ping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routeId: route.id, latencyMs: elapsed }),
      }, PING_TIMEOUT_MS).then((pingRes) => {
        if (pingRes.ok) onUpdateAnalytics();
      }).catch(() => {});

      setHistory((prev) => [
        {
          id: (prev[0]?.id ?? 0) + 1,
          method: route.method,
          path: requestUrl.pathname + requestUrl.search,
          status: res.status,
          elapsed,
          time: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 19),
      ]);
    } catch (err) {
      if (sent) recordDiagnostic({ ...sent, elapsed: Math.round(performance.now() - start), kind: isTimeoutError(err) ? "timeout" : "transport" });
      if (!active.current) return;
      if (err instanceof RequestBodyError) {
        setBodyError(validateBodyText(bodyText) || err.message);
        setActiveTab("body");
        return;
      }
      if (!sent) clearResult();
      setResponse({ error: formatFetchError(err, DEFAULT_REQUEST_TIMEOUT_MS) });
      setStatus(0);
      setActiveTab("response");
    } finally {
      if (active.current) setLoading(false);
    }
  }, [route, routes, recordDiagnostic, bodyText, activePath, checks, rememberContext, jwtToken, selectedFile, onUpdateAnalytics, setHistory, clearResult]);

  const buildSavedDraft = useCallback(() => {
    if (!route) return { ok: false, error: "Select a route first." };
    let parsedUrl;
    try {
      parsedUrl = new URL(activePath, window.location.origin);
    } catch {
      return { ok: false, error: "Enter a valid relative URL path." };
    }
    if (parsedUrl.origin !== window.location.origin) {
      return { ok: false, error: "Only same-origin relative requests can be saved." };
    }
    const trimmed = (bodyText ?? "").trim();
    let parsedBody = null;
    if (routeDraft.acceptsBody && trimmed !== "") {
      try {
        parsedBody = JSON.parse(trimmed);
      } catch {
        return { ok: false, error: "Fix the JSON body before saving." };
      }
    }
    return {
      ok: true,
      draft: {
        kind: "rest",
        method: route.method,
        path: parsedUrl.pathname,
        query: parsedUrl.search,
        body: parsedBody,
        checks,
      },
    };
  }, [route, activePath, bodyText, routeDraft.acceptsBody, checks]);

  const handleFormatJSON = useCallback(() => {
    const trimmed = bodyText.trim();
    if (!trimmed) {
      setBodyError(null);
      return;
    }
    try {
      setBodyText(JSON.stringify(JSON.parse(trimmed), null, 2));
      setBodyError(null);
    } catch {
      setBodyError("Invalid JSON. Fix the body before formatting or sending, or leave it empty to send without a body.");
    }
  }, [bodyText]);

  if (!route) {
    return (
      <div
        className="flex-1 flex flex-col items-center justify-center text-center p-8"
        onClick={onClickFocus}
      >
        <div className="rounded-xl border border-[#252b36] bg-[#161920] px-7 py-6 max-w-sm space-y-2.5">
          <div className="mx-auto w-10 h-10 rounded-lg bg-[#1e232d] border border-[#364050] flex items-center justify-center">
            <span className="text-xs font-mono font-bold text-[#60a5fa]">EL</span>
          </div>
          <h1 className="text-[15px] font-semibold text-[#f3f4f6]">{welcome ? "Your first request" : "Select an endpoint"}</h1>
          <p className="text-[13px] text-[#b0bac9] leading-relaxed">
            {isFocused
              ? "Choose a route from the sidebar, open a saved request, or switch to GraphQL above."
              : "Click anywhere in this panel to focus it."}
          </p>
          {welcome && (
            <div className="guide-welcome">
              <button type="button" className="guide-next" onClick={onOpenGuide}>Start tour</button>
              <button type="button" onClick={onDismissGuide}>Skip for now</button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const currentLatencyStats = analyticsMap[route.id] ?? null;

  return (
    <div
      className="relative flex-1 flex flex-col min-h-0 min-w-0"
      onClick={onClickFocus}
    >
      <RequestPanel
        selected={route}
        activePath={activePath}
        onPathChange={setPathOverride}
        bodyText={bodyText}
        onBodyChange={handleBodyChange}
        bodyError={bodyError}
        aiError={aiError}
        onDismissAiError={() => setAiError(null)}
        routeDraft={routeDraft}
        selectedFile={selectedFile}
        onFileChange={setSelectedFile}
        onSend={handleSend}
        onGenerateAI={handleGenerateAI}
        onFuzz={handleFuzz}
        onFormatJSON={handleFormatJSON}
        loading={loading}
        aiLoading={aiLoading}
        fuzzLoading={fuzzLoading}
        fuzzReport={fuzzReport}
        fuzzAnalysis={fuzzAnalysis}
        onCloseFuzz={() => {
          setFuzzReport(null);
          setFuzzAnalysis(null);
        }}
        onSeed={handleSeed}
        seedLoading={seedLoading}
        seedReport={seedReport}
        onCloseSeed={() => setSeedReport(null)}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        response={response}
        requestLatency={requestLatency}
        traceId={traceId}
        traceState={traceState}
        onOpenTrace={handleOpenTrace}
        onLoadTrace={() => loadTraceById(traceId)}
        testRequest={testRequest?.routeId === route.id ? testRequest : null}
        status={status}
        checks={checks}
        onChecksChange={setChecks}
        checkResults={checkResults}
        buildSavedDraft={buildSavedDraft}
        editingSaved={editingSaved}
        onSavedEntry={setEditingSaved}
        onClearEditingSaved={() => setEditingSaved(null)}
        history={history}
        latencyStats={currentLatencyStats}
        isFocused={isFocused}
      />
    </div>
  );
}
