/**
 * ExpressLens — Request Panel Component
 * Body editor, AI generation, code preview, history tab.
 */

import { useRef } from "react";
import { getMethodColor } from "./Sidebar.jsx";
import { StatusBadge } from "./ResponseWindow.jsx";
import LatencyBadge from "./LatencyBadge.jsx";

function SparkleIcon({ spinning }) {
  return spinning ? (
    <span className="inline-block animate-spin">⟳</span>
  ) : (
    <span>✦</span>
  );
}

import { useState } from "react";

export default function RequestPanel({
  selected,
  activePath,
  onPathChange,
  bodyText,
  onBodyChange,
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
  status,
  latencyStats,
  history,
}) {
  const textareaRef = useRef(null);
  const [fuzzCount, setFuzzCount] = useState(3);
  const [seedCount, setSeedCount] = useState(5);

  const tabs = [
    { id: "body",     label: "Body" },
    { id: "response", label: "Response" },
    { id: "history",  label: "History", count: history.length },
  ];

  return (
    <main className="flex-1 flex flex-col overflow-hidden">

      {/* ── Top bar ────────────────────────────────────────────────────────── */}
      <div className="px-6 py-4 border-b border-zinc-800 flex items-center gap-4 bg-[#111114]">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          {(() => {
            const mc = getMethodColor(selected.method);
            return (
              <span className={`text-xs font-bold px-2.5 py-1 rounded border ${mc.bg} ${mc.text} ${mc.border} flex-shrink-0`}>
                {selected.method}
              </span>
            );
          })()}
          <input
            type="text"
            value={activePath || selected.path}
            onChange={(e) => onPathChange(e.target.value)}
            className="text-sm text-zinc-200 font-mono truncate bg-transparent outline-none border-b border-transparent focus:border-blue-500 flex-1 min-w-0"
          />
        </div>

        {/* Live latency badge in header */}
        <div className="hidden md:block flex-shrink-0">
          <LatencyBadge stats={latencyStats} />
        </div>

        {/* Send button */}
        <button
          id="send-request-btn"
          onClick={onSend}
          disabled={loading}
          className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-50 text-white text-xs font-bold px-4 py-2 rounded-md transition-all flex-shrink-0 shadow-lg shadow-blue-600/20"
        >
          {loading ? (
            <span className="animate-spin">⟳</span>
          ) : (
            <span>▶</span>
          )}
          {loading ? "Sending..." : "Send Request"}
        </button>
      </div>

      {/* ── Tabs ─────────────────────────────────────────────────────────── */}
      <div className="flex border-b border-zinc-800 px-6 bg-[#111114]">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            id={`tab-${tab.id}`}
            onClick={() => onTabChange(tab.id)}
            className={`py-2.5 px-4 text-xs font-medium capitalize transition-colors border-b-2 -mb-px flex items-center gap-1.5 ${
              activeTab === tab.id
                ? "border-blue-500 text-blue-400"
                : "border-transparent text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {tab.label}
            {tab.count > 0 && (
              <span className="bg-zinc-700 text-zinc-400 text-[9px] px-1.5 py-0.5 rounded-full">
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ── Tab content ──────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-hidden flex flex-col">

        {/* BODY TAB */}
        {activeTab === "body" && (
          <div className="flex-1 flex flex-col p-6 gap-4 overflow-y-auto">

            {/* Toolbar */}
            <div className="flex items-center justify-between">
              <div className="text-xs text-zinc-500">
                Request Body <span className="text-zinc-700">· JSON</span>
              </div>
              <div className="flex gap-2">
                <button
                  id="format-json-btn"
                  onClick={onFormatJSON}
                  className="text-xs text-zinc-500 hover:text-zinc-300 px-2.5 py-1 rounded border border-zinc-800 hover:border-zinc-600 transition-colors"
                >
                  Format
                </button>
                {selected.isFileRoute ? (
                  <div className="flex items-center px-2 py-1 bg-amber-500/10 border border-amber-500/20 rounded">
                    <span className="text-[10px] text-amber-500 font-bold uppercase tracking-wider">📁 File Route: AI Disabled</span>
                  </div>
                ) : (
                  <>
                    <button
                      id="generate-ai-btn"
                      onClick={onGenerateAI}
                      disabled={aiLoading || selected.method === "GET"}
                      className="flex items-center gap-1.5 text-xs bg-violet-600/20 hover:bg-violet-600/30 disabled:opacity-40 text-violet-400 border border-violet-500/30 px-3 py-1 rounded transition-colors font-medium ai-btn"
                    >
                      <SparkleIcon spinning={aiLoading} />
                      {aiLoading ? "Generating..." : "Generate with AI"}
                    </button>

                <div className="w-px h-4 bg-zinc-700 mx-1"></div>

                <div className="flex items-center gap-1.5 px-1">
                  <label className="text-[10px] text-zinc-400 font-bold uppercase">Payloads:</label>
                  <input 
                    type="number" 
                    min="1" 
                    max="10" 
                    value={fuzzCount} 
                    onChange={(e) => setFuzzCount(e.target.value)}
                    className="w-10 bg-[#0a0a0c] text-white text-[10px] px-1 py-0.5 rounded border border-zinc-700 outline-none focus:border-red-500 text-center"
                  />
                </div>

                <button
                  onClick={() => onFuzz(fuzzCount)}
                  disabled={fuzzLoading || selected.method === "GET" || seedLoading}
                  className="flex items-center gap-1.5 text-xs bg-red-600/20 hover:bg-red-600/30 disabled:opacity-40 text-red-400 border border-red-500/30 px-3 py-1 rounded transition-colors font-medium ai-btn"
                >
                  {fuzzLoading ? <span className="animate-spin">⟳</span> : "🔥"}
                  {fuzzLoading ? "Fuzzing..." : "Fuzz Test"}
                </button>

                <div className="w-px h-4 bg-zinc-700 mx-1"></div>

                <div className="flex items-center gap-1.5 px-1">
                  <label className="text-[10px] text-zinc-400 font-bold uppercase">Seed:</label>
                  <input 
                    type="number" 
                    min="1" 
                    max="10" 
                    value={seedCount} 
                    onChange={(e) => setSeedCount(Math.min(10, parseInt(e.target.value) || 1))}
                    className="w-10 bg-[#0a0a0c] text-white text-[10px] px-1 py-0.5 rounded border border-zinc-700 outline-none focus:border-emerald-500 text-center"
                  />
                </div>

                <button
                  onClick={() => onSeed(seedCount)}
                  disabled={seedLoading || selected.method === "GET" || fuzzLoading}
                  className="flex items-center gap-1.5 text-xs bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-40 text-emerald-400 border border-emerald-500/30 px-3 py-1 rounded transition-colors font-medium ai-btn"
                >
                  {seedLoading ? <span className="animate-spin">⟳</span> : "🌱"}
                    {seedLoading ? "Seeding..." : "Seed Data"}
                  </button>
                </>
                )}
              </div>
            </div>

            {selected.isFileRoute && (
              <div className="flex items-center gap-3 p-3 bg-zinc-900/50 border border-zinc-800 rounded-xl">
                <input
                  type="file"
                  className="text-xs text-zinc-400 file:mr-4 file:py-1.5 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-blue-600/20 file:text-blue-400 hover:file:bg-blue-600/30 transition-all cursor-pointer outline-none"
                  onChange={(e) => onFileChange(e.target.files[0] || null)}
                />
                <span className="text-[10px] text-zinc-500 flex-1">
                  {selectedFile ? "Selected: " + selectedFile.name : "Select a file to simulate a multipart/form-data upload."}
                </span>
              </div>
            )}

            {/* Textarea */}
            <textarea
              ref={textareaRef}
              id="request-body-editor"
              className="flex-1 min-h-[180px] w-full bg-[#0a0a0c] border border-zinc-800 rounded-xl px-4 py-3 text-sm text-zinc-300 font-mono focus:outline-none focus:border-zinc-600 resize-none transition-colors leading-relaxed"
              value={bodyText}
              onChange={(e) => onBodyChange(e.target.value)}
              spellCheck={false}
              placeholder='{ "key": "value" }'
            />

            {/* Route handler source code */}
            <div className="rounded-xl border border-zinc-800 overflow-hidden">
              <div className="px-4 py-2 bg-zinc-900/80 border-b border-zinc-800 flex items-center gap-2">
                <span className="text-[10px] text-zinc-500 uppercase tracking-widest">Route Handler Source</span>
                <span className="text-[10px] text-zinc-700">(JS Reflection)</span>
              </div>
              <pre className="px-4 py-3 text-[11px] text-zinc-500 overflow-x-auto max-h-40 leading-relaxed">
                {selected.rawCodeString || "// source not available"}
              </pre>
            </div>
          </div>
        )}

        {/* RESPONSE TAB */}
        {activeTab === "response" && (
          <div className="flex-1 overflow-y-auto p-6">
            {!response ? (
              <div className="flex flex-col items-center justify-center h-full text-center">
                <div className="text-5xl mb-4 opacity-20">📭</div>
                <p className="text-sm text-zinc-600">
                  Hit <span className="text-zinc-400 font-mono">Send</span> to see the response here.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-3 flex-wrap">
                  {status !== null && <StatusBadge code={status} />}
                  <span className="text-xs text-zinc-500 font-mono">
                    {selected.method} {selected.path}
                  </span>
                  <div className="ml-auto">
                    <LatencyBadge stats={latencyStats} />
                  </div>
                </div>
                <div className="rounded-xl border border-zinc-800 bg-[#0d0d0f] overflow-hidden">
                  <div className="px-4 py-2 bg-zinc-900/80 border-b border-zinc-800 flex items-center justify-between">
                    <span className="text-[10px] text-zinc-600 uppercase tracking-widest">Response Body</span>
                    <span className="text-[10px] text-zinc-700">application/json</span>
                  </div>
                  <pre className="p-4 text-sm text-zinc-300 leading-relaxed overflow-x-auto">
                    {JSON.stringify(response, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}

        {/* HISTORY TAB */}
        {activeTab === "history" && (
          <div className="flex-1 overflow-y-auto p-6">
            {history.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center">
                <div className="text-5xl mb-4 opacity-20">📋</div>
                <p className="text-sm text-zinc-600">No requests sent yet.</p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {history.map((h) => {
                  const mc = getMethodColor(h.method);
                  const latColor =
                    h.elapsed < 35   ? "text-emerald-400"
                    : h.elapsed < 150 ? "text-amber-400"
                    :                   "text-red-400";
                  return (
                    <div
                      key={h.id}
                      className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition-colors"
                    >
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${mc.bg} ${mc.text} ${mc.border} min-w-[38px] text-center`}>
                        {h.method}
                      </span>
                      <span className="text-xs text-zinc-400 flex-1 truncate font-mono">{h.path}</span>
                      <StatusBadge code={h.status} />
                      <span className={`text-[10px] font-mono font-semibold ${latColor}`}>
                        {h.elapsed}ms
                      </span>
                      <span className="text-[10px] text-zinc-700">{h.time}</span>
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
        <div className="absolute inset-0 z-50 bg-[#0d0d0f]/95 backdrop-blur-sm flex items-center justify-center p-8 animate-in fade-in zoom-in-95 duration-200">
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-2xl max-h-full flex flex-col shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-zinc-800/50 border-b border-zinc-800 flex justify-between items-center">
              <div className="flex items-center gap-3">
                <span className="text-xl">🌱</span>
                <h3 className="text-sm font-bold text-zinc-200">AI Data Seed Results</h3>
              </div>
              <button onClick={onCloseSeed} className="text-zinc-500 hover:text-zinc-300">✕</button>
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
        <div className="absolute inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="bg-[#111114] border border-zinc-800 rounded-xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl">
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between bg-zinc-900/50">
              <div className="flex items-center gap-2">
                <span className="text-xl">🔥</span>
                <h3 className="text-sm font-bold text-zinc-200">Chaos Fuzz Report</h3>
              </div>
              <button onClick={onCloseFuzz} className="text-zinc-500 hover:text-zinc-300">✕</button>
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
                      rep.verdict.includes('CRASH') ? 'bg-red-500/20 text-red-400 border border-red-500/30' :
                      rep.verdict.includes('Safely') ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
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
