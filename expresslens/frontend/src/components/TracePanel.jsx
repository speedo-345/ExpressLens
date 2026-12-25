/**
 * ExpressLens — Shared Trace Waterfall Component (TracePanel.jsx)
 *
 * Displays parent-child span hierarchy, relative timing bars, root duration,
 * failure indicators, and explicit expired/evicted/truncated notices.
 * Reused by both REST and GraphQL modes.
 */

import { useEffect, useState } from "react";
import {
  clearTraceBaseline,
  diffTraces,
  loadTraceBaseline,
  saveTraceBaseline,
} from "../trace-diff.mjs";

function orderSpansWithDepth(spans) {
  const byId = new Map(spans.map((s) => [s.spanId, s]));
  const children = new Map();
  const roots = [];

  for (const span of spans) {
    if (span.parentSpanId && byId.has(span.parentSpanId)) {
      if (!children.has(span.parentSpanId)) children.set(span.parentSpanId, []);
      children.get(span.parentSpanId).push(span);
    } else {
      roots.push(span);
    }
  }

  const ordered = [];
  const visited = new Set();

  function visit(span, depth) {
    if (visited.has(span.spanId)) return;
    visited.add(span.spanId);
    ordered.push({ span, depth });
    const kids = (children.get(span.spanId) || []).sort((a, b) => a.startOffsetMs - b.startOffsetMs);
    for (const child of kids) visit(child, depth + 1);
  }

  roots.sort((a, b) => a.startOffsetMs - b.startOffsetMs);
  for (const root of roots) visit(root, 0);
  for (const span of spans) visit(span, 0);
  return ordered;
}

function formatMs(ms) {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return "—";
  return `${Math.round(ms * 10) / 10} ms`;
}

export default function TracePanel({ traceId, traceState, onLoadTrace, operationKey }) {
  const [baseline, setBaseline] = useState(() => loadTraceBaseline(operationKey));
  const [showDiff, setShowDiff] = useState(false);

  useEffect(() => {
    setBaseline(loadTraceBaseline(operationKey));
    setShowDiff(false);
  }, [operationKey]);

  if (!traceId) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center p-6 text-xs text-zinc-500">
        No trace reference was returned for this response.
      </div>
    );
  }

  const { loading, error, status, trace } = traceState ?? {};
  const diff = showDiff && baseline && trace ? diffTraces(baseline, trace) : null;

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-3 flex-wrap pb-3 border-b border-[#252b36]">
        <div className="space-y-0.5 min-w-0">
          <div className="text-xs font-medium text-[#98a3b3]">Trace ID</div>
          <div className="text-[13px] font-mono text-[#f3f4f6] break-all">{traceId}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {operationKey && trace && (
            <button
              type="button"
              id="set-trace-baseline-btn"
              onClick={() => {
                const saved = saveTraceBaseline(operationKey, trace);
                if (saved) setBaseline(saved);
              }}
              className="rounded-md border border-[#364050] bg-[#1e232d] px-3 py-1.5 text-xs font-medium text-[#f3f4f6] hover:bg-[#272e3b] transition-colors"
            >
              {baseline?.traceId === trace.traceId ? "Baseline saved" : "Set as baseline"}
            </button>
          )}
          {operationKey && baseline && trace && (
            <button
              type="button"
              id="compare-trace-baseline-btn"
              aria-pressed={showDiff}
              onClick={() => setShowDiff((prev) => !prev)}
              className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                showDiff
                  ? "border-[#3b82f6] bg-[#3b82f6] text-white"
                  : "border-[#364050] bg-[#1e232d] text-[#f3f4f6] hover:bg-[#272e3b]"
              }`}
            >
              {showDiff ? "Hide comparison" : "Compare with baseline"}
            </button>
          )}
          {operationKey && baseline && (
            <button
              type="button"
              onClick={() => {
                clearTraceBaseline(operationKey);
                setBaseline(null);
                setShowDiff(false);
              }}
              className="text-xs font-medium text-[#b0bac9] hover:text-white px-2 py-1.5"
            >
              Clear baseline
            </button>
          )}
          {onLoadTrace && <button
            type="button"
            id="refresh-trace-btn"
            onClick={onLoadTrace}
            disabled={loading}
            className="rounded-md border border-[#364050] bg-[#1e232d] px-3 py-1.5 text-xs font-medium text-[#f3f4f6] hover:bg-[#272e3b] disabled:opacity-50 transition-colors"
          >
            {loading ? "Loading trace…" : trace ? "Refresh trace" : "Load trace"}
          </button>}
        </div>
      </div>

      {diff && (
        <section
          id="trace-diff-panel"
          aria-label="Trace comparison"
          className="rounded-lg border border-[#2a2a2f] bg-[#1a1a1d] p-4 space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-zinc-100">
              Trace diff vs baseline
              <span className="ml-2 font-normal text-zinc-400">
                (single-run observation)
              </span>
            </div>
            <div className="font-mono text-[11px] text-zinc-300">
              End-to-end: {formatMs(diff.baselineRootDurationMs)} → {formatMs(diff.currentRootDurationMs)} (
              {diff.rootDeltaMs >= 0 ? "+" : ""}{formatMs(diff.rootDeltaMs)})
            </div>
          </div>

          {diff.isPartial && (
            <div role="alert" className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-200">
              One or both traces are partial or truncated. Missing spans are marked &ldquo;not observed&rdquo; rather than removed.
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-3">
            <div className="rounded-md border border-[#2a2a2f] bg-[#111113] p-3 space-y-1.5">
              <div className="font-medium text-blue-300">Added ({diff.added.length})</div>
              {diff.added.length === 0 ? (
                <div className="text-zinc-500">None</div>
              ) : (
                <ul className="space-y-1">
                  {diff.added.map((row) => (
                    <li key={row.key} data-diff-added={row.operation} className="font-mono text-[11px] text-zinc-200">
                      <span className="text-zinc-400">{row.service} ({row.kind})</span> {row.operation}
                      {row.statusCode != null ? ` · ${row.statusCode}` : ""}
                      <div className="font-sans text-[10px] text-zinc-500">{row.label}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-md border border-[#2a2a2f] bg-[#111113] p-3 space-y-1.5">
              <div className="font-medium text-zinc-300">
                {diff.incompleteCurrent ? "Not observed" : "Absent"} ({diff.absent.length})
              </div>
              {diff.absent.length === 0 ? (
                <div className="text-zinc-500">None</div>
              ) : (
                <ul className="space-y-1">
                  {diff.absent.map((row) => (
                    <li key={row.key} className="font-mono text-[11px] text-zinc-300">
                      <span className="text-zinc-500">{row.service} ({row.kind})</span> {row.operation}
                      <div className="font-sans text-[10px] text-zinc-500">{row.label}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-md border border-[#2a2a2f] bg-[#111113] p-3 space-y-1.5">
              <div className="font-medium text-amber-300">Status changes ({diff.statusChanges.length})</div>
              {diff.statusChanges.length === 0 ? (
                <div className="text-zinc-500">None</div>
              ) : (
                <ul className="space-y-1">
                  {diff.statusChanges.map((row) => (
                    <li
                      key={row.key}
                      data-diff-status-change={row.change}
                      className="font-mono text-[11px] text-zinc-200"
                    >
                      <span className="text-zinc-400">{row.service} ({row.kind})</span> {row.operation}
                      <div className={row.change === "failure_appeared" ? "text-red-300" : row.change === "failure_cleared" ? "text-emerald-300" : "text-amber-300"}>
                        {row.baselineStatusCode ?? row.baselineOutcome} → {row.currentStatusCode ?? row.currentOutcome}
                        {" · "}
                        {row.change === "failure_appeared"
                          ? "failure appeared"
                          : row.change === "failure_cleared"
                          ? "failure cleared"
                          : "status changed"}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="text-[11px] text-zinc-500">
            Baseline trace <code className="font-mono text-zinc-400">{diff.baselineTraceId.slice(0, 12)}…</code> vs current{" "}
            <code className="font-mono text-zinc-400">{diff.currentTraceId.slice(0, 12)}…</code>. Only allowlisted span metadata is stored.
          </div>
        </section>
      )}

      {loading && !trace && (
        <div role="status" className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 text-xs text-zinc-400">
          Loading trace waterfall…
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200 space-y-1"
        >
          <div className="font-semibold">
            {status === "expired" || status === "evicted"
              ? "Trace no longer in memory"
              : status === "disabled"
              ? "Tracing disabled"
              : "Could not load trace"}
          </div>
          <div>{error}</div>
        </div>
      )}

      {trace && (() => {
        const maxEnd = Math.max(
          trace.rootDurationMs || 0,
          ...trace.spans.map((s) => s.startOffsetMs + s.durationMs),
          0.1
        );
        const rows = orderSpansWithDepth(trace.spans);

        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#2a2a2f] bg-[#1a1a1d] px-3.5 py-2 text-xs">
              <span
                className={`px-2 py-0.5 rounded border font-semibold ${
                  trace.outcome === "error"
                    ? "text-red-300 bg-red-500/10 border-red-500/25"
                    : "text-emerald-300 bg-emerald-500/10 border-emerald-500/25"
                }`}
              >
                {trace.outcome === "error" ? "ERROR" : "OK"}
              </span>
              <span className="text-zinc-300">
                End-to-end: <strong className="font-mono font-semibold text-zinc-100">{formatMs(trace.rootDurationMs)}</strong>
              </span>
              <span className="text-zinc-400">
                Spans: <strong className="font-mono font-semibold text-zinc-200">{trace.spanCount}</strong>
              </span>
              {!trace.hasRoot && (
                <span className="text-amber-300">Root span missing (incomplete trace).</span>
              )}
            </div>

            {trace.truncated && (
              <div
                role="alert"
                className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
              >
                Trace truncated: {trace.droppedSpans} span{trace.droppedSpans === 1 ? "" : "s"} dropped due to per-trace limit.
              </div>
            )}

            <div className="rounded-lg border border-[#2d3544] bg-[#0c0e12] overflow-x-auto">
              <div className="min-w-[36rem]">
                <div className="grid grid-cols-[minmax(16rem,1.4fr)_minmax(10rem,1fr)_5.5rem] gap-3 px-4 py-2.5 bg-[#161920] border-b border-[#252b36] text-xs font-semibold text-[#c9d1dc]">
                  <div>Service / Operation</div>
                  <div>Timeline (0 → {formatMs(maxEnd)})</div>
                  <div className="text-right">Duration</div>
                </div>
                <div className="divide-y divide-[#1f2633]">
                  {rows.map(({ span, depth }) => {
                    const leftPct = Math.min(100, Math.max(0, (span.startOffsetMs / maxEnd) * 100));
                    const widthPct = Math.max(1.5, Math.min(100 - leftPct, (span.durationMs / maxEnd) * 100));
                    const isError = span.outcome === "error";
                    return (
                      <div
                        key={span.spanId}
                        data-span-id={span.spanId}
                        data-parent-span-id={span.parentSpanId ?? ""}
                        data-service={span.service}
                        data-outcome={span.outcome}
                        className={`grid grid-cols-[minmax(16rem,1.4fr)_minmax(10rem,1fr)_5.5rem] items-center gap-3 px-4 py-2.5 text-[13px] ${
                          isError ? "bg-red-500/8" : ""
                        }`}
                      >
                        <div className="min-w-0" style={{ paddingLeft: `${Math.min(depth, 8) * 14}px` }}>
                          <div className="flex items-center gap-2 min-w-0">
                            {depth > 0 && <span className="text-[#6b7688] select-none">└</span>}
                            <span className="font-semibold text-[#f3f4f6] truncate">{span.service}</span>
                            <span className="text-[11px] uppercase font-mono px-1.5 py-0.5 rounded bg-[#1e232d] border border-[#2d3544] text-[#c9d1dc] flex-shrink-0">
                              {span.kind}
                            </span>
                            {span.statusCode != null && (
                              <span
                                className={`text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded border flex-shrink-0 ${
                                  isError
                                    ? "text-red-200 border-red-400/30 bg-red-500/15"
                                    : "text-emerald-200 border-emerald-400/30 bg-emerald-500/15"
                                }`}
                              >
                                {span.statusCode}
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-xs text-[#b0bac9] truncate mt-0.5">
                            {span.operation}
                            {isError && span.error ? (
                              <span className="text-red-200 ml-2">· {span.error}</span>
                            ) : null}
                          </div>
                        </div>

                        <div className="relative h-4 rounded bg-[#161920] overflow-hidden">
                          <div
                            title={`${span.service} · offset ${formatMs(span.startOffsetMs)} · duration ${formatMs(span.durationMs)}`}
                            className={`absolute top-1 bottom-1 rounded-sm ${
                              isError ? "bg-red-500/85" : span.kind === "client" ? "bg-[#60a5fa]/55" : "bg-[#3b82f6]"
                            }`}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          />
                        </div>

                        <div className={`text-right font-mono text-xs font-medium ${isError ? "text-red-200" : "text-[#e5e7eb]"}`}>
                          {formatMs(span.durationMs)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
