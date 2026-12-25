/**
 * ExpressLens — Request Panel Component
 * Body editor, AI generation, code preview, history tab.
 */

import { useRef, useState } from "react";
import { getMethodColor } from "./Sidebar.jsx";
import { StatusBadge } from "./ResponseWindow.jsx";
import LatencyBadge from "./LatencyBadge.jsx";
import RegressionTestExport from "./RegressionTestExport.jsx";
import { SaveBaseline } from "./ChangeReport.jsx";
import TracePanel from "./TracePanel.jsx";
import { ResponseChecksEditor, ResponseChecksResults } from "./ResponseChecks.jsx";
import { SaveRequestControl } from "./SavedRequests.jsx";
import { HttpOperationSummary } from "./OperationSummary.jsx";
import { summarizeHttpOperation } from "../operation-summary.mjs";

export default function RequestPanel({
  selected,
  activePath,
  onPathChange,
  bodyText,
  onBodyChange,
  bodyError,
  aiError,
  onDismissAiError,
  routeDraft,
  selectedFile,
  onFileChange,
  onSend,
  onGenerateAI,
  onFuzz,
  onFormatJSON,
  loading,
  aiLoading,
  fuzzLoading,
  fuzzReport,
  fuzzAnalysis,
  onCloseFuzz,
  onSeed,
  seedLoading,
  seedReport,
  onCloseSeed,
  activeTab,
  onTabChange,
  response,
  requestLatency,
  traceId,
  traceState,
  onOpenTrace,
  onLoadTrace,
  testRequest,
  status,
  checks,
  onChecksChange,
  checkResults,
  buildSavedDraft,
  editingSaved,
  onSavedEntry,
  onClearEditingSaved,
  latencyStats,
  history,
}) {
  const textareaRef = useRef(null);
  const [fuzzCount, setFuzzCount] = useState(3);
  const [seedCount, setSeedCount] = useState(5);
  const [copiedResp, setCopiedResp] = useState(false);

  const copyResponse = () => {
    const text = typeof response === "string" ? response : JSON.stringify(response, null, 2);
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedResp(true);
      setTimeout(() => setCopiedResp(false), 1500);
    }).catch(() => {});
  };

  const acceptsBody = routeDraft ? routeDraft.acceptsBody : !["GET", "HEAD"].includes(selected.method);
  const operationSummary = summarizeHttpOperation(selected, activePath, routeDraft);

  const tabs = [
    { id: "body",     label: "Body" },
    { id: "response", label: "Response" },
    ...(traceId ? [{ id: "trace", label: "Trace" }] : []),
    { id: "history",  label: "History", count: history.length },
  ];

  return (
    <main className="flex-1 flex flex-col overflow-hidden min-h-0">

      {/* ── Top request bar ─────────────────────────────────────────────── */}
      <div data-guide="request" className="px-4 sm:px-5 py-3 border-b border-[#252b36] flex flex-wrap items-center gap-2.5 bg-[#161920]">
        <div className="flex items-center gap-2.5 flex-1 min-w-[14rem] bg-[#0c0e12] border border-[#2d3544] rounded-lg px-2.5 py-1.5 focus-within:border-[#3b82f6]">
          {(() => {
            const mc = getMethodColor(selected.method);
            return (
              <span className={`font-mono text-xs font-semibold px-2 py-0.5 rounded border ${mc.bg} ${mc.text} ${mc.border} flex-shrink-0`}>
                {selected.method}
              </span>
            );
          })()}
          <input
            type="text"
            aria-label="Request URL"
            value={activePath || selected.path}
            onChange={(e) => onPathChange(e.target.value)}
            className="text-[14px] text-[#f3f4f6] font-mono bg-transparent outline-none flex-1 min-w-0 py-0.5"
          />
        </div>

        {/* Live latency badge in header */}
        <div className="hidden xl:block flex-shrink-0">
          <LatencyBadge stats={latencyStats} />
        </div>

        {/* Send button */}
        <button
          id="send-request-btn"
          type="button"
          onClick={onSend}
          disabled={loading}
          className="bg-[#3b82f6] hover:bg-[#2563eb] disabled:opacity-50 text-white text-[13px] font-semibold px-5 py-2 rounded-lg transition-colors flex-shrink-0"
        >
          {loading ? "Sending…" : "Send"}
        </button>
      </div>

      {/* ── Tabs ─────────────────────────────────────────────────────────── */}
      <div className="flex border-b border-[#252b36] px-4 sm:px-5 bg-[#161920] gap-1 overflow-x-auto">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            id={`tab-${tab.id}`}
            onClick={() => onTabChange(tab.id)}
            className={`py-2.5 px-4 text-[13px] font-medium transition-colors border-b-2 -mb-px flex items-center gap-2 flex-shrink-0 ${
              activeTab === tab.id
                ? "border-[#3b82f6] text-white"
                : "border-transparent text-[#c9d1dc] hover:text-white hover:bg-[#1e232d]/60"
            }`}
          >
            {tab.label}
            {tab.count > 0 && (
              <span className="bg-[#252d3b] text-[#f3f4f6] text-[11px] font-semibold px-2 py-px rounded-full">
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ── Tab content ──────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-hidden flex flex-col min-h-0">

        {/* BODY TAB */}
        {activeTab === "body" && (
          <div className="flex-1 flex flex-col p-4 sm:p-5 gap-3.5 overflow-y-auto min-h-0">

            {/* Operation Summary (above editor) */}
            <HttpOperationSummary summary={operationSummary} />

            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[13px] font-medium text-[#e5e7eb]">
                Request body <span className="text-[#98a3b3] font-normal">· JSON</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  id="format-json-btn"
                  type="button"
                  onClick={onFormatJSON}
                  disabled={!acceptsBody}
                  className="text-xs font-medium text-[#e5e7eb] hover:text-white disabled:opacity-45 px-2.5 py-1 rounded-md border border-[#364050] bg-[#1e232d] hover:bg-[#272e3b] transition-colors"
                >
                  Format
                </button>
                {selected.isFileRoute ? (
                  <span className="text-xs font-medium text-amber-200 px-2.5 py-1 rounded-md border border-amber-400/30 bg-amber-500/15">
                    File upload route (AI disabled)
                  </span>
                ) : (
                  <>
                    <button
                      id="generate-ai-btn"
                      type="button"
                      onClick={onGenerateAI}
                      disabled={aiLoading || !acceptsBody}
                      className="text-xs font-medium text-[#e5e7eb] hover:text-white disabled:opacity-45 px-2.5 py-1 rounded-md border border-[#364050] bg-[#1e232d] hover:bg-[#272e3b] transition-colors"
                    >
                      {aiLoading ? "Generating…" : "Generate with AI"}
                    </button>

                    <div className="hidden sm:block w-px h-4 bg-[#2d3544]" />

                    <div className="flex items-center gap-1.5">
                      <label htmlFor="fuzz-count-input" className="text-xs text-[#c9d1dc]">Payloads</label>
                      <input
                        id="fuzz-count-input"
                        type="number"
                        min="1"
                        max="10"
                        value={fuzzCount}
                        onChange={(e) => setFuzzCount(e.target.value)}
                        className="w-12 bg-[#0c0e12] text-[#f3f4f6] text-xs font-mono px-1.5 py-1 rounded-md border border-[#2d3544] outline-none focus:border-[#3b82f6] text-center"
                      />
                      <button
                        type="button"
                        onClick={() => onFuzz(fuzzCount)}
                        disabled={fuzzLoading || !acceptsBody || seedLoading}
                        className="text-xs font-medium text-[#e5e7eb] hover:text-white disabled:opacity-45 px-2.5 py-1 rounded-md border border-[#364050] bg-[#1e232d] hover:bg-[#272e3b] transition-colors"
                      >
                        {fuzzLoading ? "Fuzzing…" : "Fuzz test"}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <label htmlFor="seed-count-input" className="text-xs text-[#c9d1dc]">Seed</label>
                      <input
                        id="seed-count-input"
                        type="number"
                        min="1"
                        max="10"
                        value={seedCount}
                        onChange={(e) => setSeedCount(Math.min(10, parseInt(e.target.value) || 1))}
                        className="w-12 bg-[#0c0e12] text-[#f3f4f6] text-xs font-mono px-1.5 py-1 rounded-md border border-[#2d3544] outline-none focus:border-[#3b82f6] text-center"
                      />
                      <button
                        type="button"
                        onClick={() => onSeed(seedCount)}
                        disabled={seedLoading || !acceptsBody || fuzzLoading}
                        className="text-xs font-medium text-[#e5e7eb] hover:text-white disabled:opacity-45 px-2.5 py-1 rounded-md border border-[#364050] bg-[#1e232d] hover:bg-[#272e3b] transition-colors"
                      >
                        {seedLoading ? "Seeding…" : "Seed data"}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>

            {selected.isFileRoute && (
              <div className="flex flex-wrap items-center gap-3 p-3 bg-[#1a1a1d] border border-[#2a2a2f] rounded-lg">
                <input
                  type="file"
                  aria-label="Upload file"
                  className="text-xs text-zinc-300 file:mr-3 file:py-1 file:px-3 file:rounded-md file:border file:border-[#35353c] file:text-xs file:font-medium file:bg-[#232328] file:text-zinc-200 hover:file:bg-[#2c2c33] cursor-pointer outline-none"
                  onChange={(e) => onFileChange(e.target.files[0] || null)}
                />
                <span className="text-xs text-zinc-400 flex-1 min-w-[10rem]">
                  {selectedFile ? "Selected: " + selectedFile.name : "Select a file to send as multipart/form-data."}
                </span>
              </div>
            )}

            {aiError && (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
              >
                <span>{aiError}</span>
                {onDismissAiError && (
                  <button
                    type="button"
                    onClick={onDismissAiError}
                    aria-label="Dismiss AI error"
                    className="text-amber-300/80 hover:text-amber-100"
                  >
                    Dismiss
                  </button>
                )}
              </div>
            )}

            {bodyError && acceptsBody && (
              <div
                id="request-body-error"
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-200"
              >
                {bodyError}
              </div>
            )}

            {/* Textarea */}
            <textarea
              ref={textareaRef}
              id="request-body-editor"
              aria-label="Request body JSON"
              aria-invalid={Boolean(bodyError && acceptsBody)}
              aria-describedby={bodyError && acceptsBody ? "request-body-error" : undefined}
              disabled={!acceptsBody}
              className={`min-h-[160px] flex-1 w-full bg-[#0c0e12] border rounded-lg px-4 py-3 text-[13.5px] text-[#f3f4f6] font-mono placeholder-[#7d889a] focus:outline-none resize-y transition-colors leading-6 disabled:opacity-65 disabled:cursor-not-allowed ${
                bodyError && acceptsBody
                  ? "border-red-400/60 focus:border-red-400"
                  : "border-[#2d3544] focus:border-[#3b82f6]"
              }`}
              value={bodyText}
              onChange={(e) => onBodyChange(e.target.value)}
              spellCheck={false}
              placeholder={
                acceptsBody
                  ? "Optional JSON body (leave empty to send without a body)"
                  : `No request body is sent for ${selected.method} requests`
              }
            />

            {onChecksChange && (
              <ResponseChecksEditor checks={checks} onChange={onChecksChange} />
            )}

            {buildSavedDraft && (
              <SaveRequestControl
                buildDraft={buildSavedDraft}
                editingEntry={editingSaved}
                onSaved={onSavedEntry}
                onClearEditing={onClearEditingSaved}
              />
            )}

            {/* Route handler source code */}
            <details className="rounded-lg border border-[#2d3544] bg-[#161920] overflow-hidden">
              <summary className="px-4 py-2.5 cursor-pointer text-xs font-medium text-[#e5e7eb] hover:text-white select-none">
                Handler source (reflection)
              </summary>
              <pre className="px-4 py-3 text-xs font-mono text-[#c9d1dc] bg-[#0c0e12] border-t border-[#252b36] overflow-x-auto max-h-48 leading-5">
                {selected.rawCodeString || "// source not available"}
              </pre>
            </details>
          </div>
        )}

        {/* RESPONSE TAB */}
        {activeTab === "response" && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            {status == null && response == null ? (
              <div className="flex flex-col items-center justify-center h-full text-center p-6">
                <div className="rounded-xl border border-[#252b36] bg-[#161920] px-7 py-6 max-w-sm space-y-2">
                  <h2 className="text-[15px] font-semibold text-[#f3f4f6]">No response yet</h2>
                  <p className="text-[13px] text-[#b0bac9] leading-relaxed">
                    Click <strong className="text-[#f3f4f6]">Send</strong> to inspect the status code, response body, checks, and trace.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3.5">
                <div className="flex items-center gap-3 flex-wrap pb-3 border-b border-[#252b36]">
                  {status !== null && <StatusBadge code={status} />}
                  <span className="text-[13px] text-[#e5e7eb] font-mono break-all">
                    {selected.method} {activePath || selected.path}
                  </span>
                  <div className="ml-auto flex items-center gap-3">
                    {traceId && (
                      <button
                        type="button"
                        id="open-trace-btn"
                        onClick={onOpenTrace}
                        className="rounded-md border border-blue-400/40 bg-blue-500/15 px-3 py-1 text-xs font-semibold text-blue-200 hover:bg-blue-500/25 transition-colors"
                      >
                        Open trace
                      </button>
                    )}
                    {requestLatency !== null && (
                      <span className="text-xs font-mono text-[#c9d1dc]">{requestLatency} ms</span>
                    )}
                  </div>
                </div>
                <ResponseChecksResults results={checkResults} />
                <div className="rounded-lg border border-[#2d3544] bg-[#0c0e12] overflow-hidden">
                  <div className="px-4 py-2 bg-[#161920] border-b border-[#252b36] flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#e5e7eb]">Response body</span>
                    <button
                      type="button"
                      onClick={copyResponse}
                      className="text-xs text-[#c9d1dc] hover:text-white px-2 py-0.5 rounded border border-[#364050] bg-[#1e232d]"
                    >
                      {copiedResp ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <pre className="p-4 text-[13.5px] font-mono text-[#e6edf3] leading-6 overflow-auto max-h-[55vh]">
                    {typeof response === "string" ? response || "(empty response)" : JSON.stringify(response, null, 2)}
                  </pre>
                </div>
                {testRequest && (
                  <div className="flex flex-col gap-2">
                    <SaveBaseline snapshot={testRequest} response={response} elapsed={requestLatency} />
                    <RegressionTestExport snapshot={testRequest} checks={checks} />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TRACE TAB */}
        {activeTab === "trace" && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            <TracePanel
              traceId={traceId}
              traceState={traceState}
              onLoadTrace={onLoadTrace}
              operationKey={`${selected.method} ${selected.path}`}
            />
          </div>
        )}

        {/* HISTORY TAB */}
        {activeTab === "history" && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">
            {history.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center p-6">
                <div className="rounded-xl border border-[#252b36] bg-[#161920] px-7 py-6 max-w-sm space-y-2">
                  <h2 className="text-[15px] font-semibold text-[#f3f4f6]">No requests sent yet</h2>
                  <p className="text-[13px] text-[#b0bac9] leading-relaxed">
                    Requests you send in this panel will appear here with status, duration, and timestamp.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {history.map((h) => {
                  const mc = getMethodColor(h.method);
                  return (
                    <div
                      key={h.id}
                      className="flex items-center gap-3 px-4 py-2.5 rounded-lg bg-[#161920] border border-[#2d3544] hover:border-[#3c485c] transition-colors"
                    >
                      <span className={`font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded border ${mc.bg} ${mc.text} ${mc.border} min-w-[50px] text-center flex-shrink-0`}>
                        {h.method}
                      </span>
                      <span className="text-[13px] text-[#f3f4f6] flex-1 truncate font-mono">{h.path}</span>
                      <StatusBadge code={h.status} />
                      <span className="text-xs font-mono text-[#c9d1dc]">
                        {h.elapsed} ms
                      </span>
                      <span className="text-xs text-[#98a3b3]">{h.time}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Seed Report Overlay */}
      {seedReport && (
        <div className="absolute inset-0 z-50 bg-black/70 flex items-center justify-center p-6">
          <div className="bg-[#1a1a1d] border border-[#35353c] rounded-lg w-full max-w-2xl max-h-full flex flex-col overflow-hidden">
            <div className="px-5 py-3 bg-[#1a1a1d] border-b border-[#2a2a2f] flex justify-between items-center">
              <h3 className="text-sm font-semibold text-zinc-100">AI data seed results</h3>
              <button type="button" onClick={onCloseSeed} className="text-xs text-zinc-400 hover:text-zinc-200 px-2 py-1 rounded hover:bg-[#28282e]">Close</button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
              <div className="bg-emerald-900/20 border border-emerald-500/30 rounded-lg p-4 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-emerald-400 mb-1">
                  <span className="text-sm">✓</span>
                  <span className="text-xs font-bold uppercase tracking-widest">Seed Complete</span>
                </div>
                <div className="text-sm text-zinc-300 leading-relaxed">
                  Generated {seedReport.length} unique, realistic payloads and executed them sequentially.
                  Your database should now be populated with these entities.
                </div>
              </div>
              
              <div className="grid grid-cols-1 gap-3">
                {seedReport.map((rep, idx) => (
                  <div key={idx} className="border border-zinc-800 rounded-lg overflow-hidden bg-[#0a0a0c]">
                    <div className="px-3 py-2 bg-zinc-900/50 flex justify-between items-center border-b border-zinc-800">
                      <span className="text-[10px] font-mono text-zinc-500">PAYLOAD #{idx + 1}</span>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        rep.success ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-red-500/20 text-red-400 border border-red-500/30'
                      }`}>
                        {rep.success ? 'SUCCESS' : 'FAILED'} ({rep.status})
                      </span>
                    </div>
                    {!rep.success && rep.response?.error && (
                      <div className="px-3 py-1.5 bg-red-950/30 text-red-400 text-[10px] font-mono border-b border-red-900/30">
                        Error: {rep.response.error}
                      </div>
                    )}
                    <div className="p-3">
                      <pre className="text-[11px] text-zinc-400 overflow-x-auto">
                        {JSON.stringify(rep.payload, null, 2)}
                      </pre>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Fuzz Report Modal ────────────────────────────────────────────── */}
      {fuzzReport && (
        <div className="absolute inset-0 z-50 bg-black/70 flex items-center justify-center p-6">
          <div className="bg-[#1a1a1d] border border-[#35353c] rounded-lg w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col">
            <div className="px-5 py-3 border-b border-[#2a2a2f] flex items-center justify-between bg-[#1a1a1d]">
              <h3 className="text-sm font-semibold text-zinc-100">Chaos fuzz report</h3>
              <button type="button" onClick={onCloseFuzz} className="text-xs text-zinc-400 hover:text-zinc-200 px-2 py-1 rounded hover:bg-[#28282e]">Close</button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
              {/* AI Security Analysis Section */}
              {fuzzAnalysis && (
                <div className="bg-violet-900/20 border border-violet-500/30 rounded-lg p-4 flex flex-col gap-2 flex-shrink-0">
                  <div className="flex items-center gap-2 text-violet-400 mb-1">
                    <span className="text-sm">🧠</span>
                    <span className="text-xs font-bold uppercase tracking-widest">AI Security Analysis</span>
                  </div>
                  <div className="text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap">
                    {fuzzAnalysis}
                  </div>
                </div>
              )}
              
              {fuzzReport.map((rep, idx) => (
                <div key={idx} className="border border-zinc-800 rounded-lg overflow-hidden flex-shrink-0">
                  <div className="px-3 py-2 bg-zinc-900 flex justify-between items-center border-b border-zinc-800">
                    <span className="text-xs font-bold text-zinc-300">{rep.label}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded flex-shrink-0 ${
                      (rep.statusCode === 0 || rep.statusCode >= 500) ? 'bg-red-500/20 text-red-400 border border-red-500/30' :
                      rep.statusCode >= 400 ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
                      'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                    }`}>
                      {rep.verdict} ({rep.statusCode})
                    </span>
                  </div>
                  <div className="p-3 bg-[#0a0a0c] flex flex-col gap-2">
                    <div>
                      <span className="text-[10px] text-zinc-500 uppercase">Payload:</span>
                      <pre className="mt-1 text-[11px] text-zinc-400 bg-black/40 p-2 rounded border border-zinc-800 overflow-x-auto max-h-40 overflow-y-auto">
                        {JSON.stringify(rep.payload, null, 2)}
                      </pre>
                    </div>
                    <div>
                      <span className="text-[10px] text-zinc-500 uppercase">Response:</span>
                      <pre className="mt-1 text-[11px] text-zinc-400 bg-black/40 p-2 rounded border border-zinc-800 overflow-x-auto max-h-40 overflow-y-auto">
                        {JSON.stringify(rep.response, null, 2)}
                      </pre>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
