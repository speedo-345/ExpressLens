/**
 * ExpressLens — Response Window Component
 * Shows the HTTP response with status badge, latency badge, and pretty-printed JSON.
 */

import LatencyBadge from "./LatencyBadge.jsx";

// ── Status badge ───────────────────────────────────────────────────────────────
export function StatusBadge({ code }) {
  const color =
    code >= 200 && code < 300 ? "text-emerald-400 bg-emerald-400/10 border-emerald-400/20"
    : code >= 400              ? "text-red-400 bg-red-400/10 border-red-400/20"
    :                            "text-amber-400 bg-amber-400/10 border-amber-400/20";
  return (
    <span className={`px-2 py-0.5 rounded border text-xs font-mono font-bold ${color}`}>
      {code === 0 ? "ERR" : code}
    </span>
  );
}

/**
 * Syntax-highlights a JSON string with span color classes.
 */
function ColorizJSON({ json }) {
  const str = typeof json === "string" ? json : JSON.stringify(json, null, 2);

  // Simple token-based colorizer
  const highlighted = str
    .replace(/("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?)/g,
      (match) => {
        let cls = "text-amber-300"; // number
        if (/^"/.test(match)) {
          if (/:$/.test(match)) {
            cls = "text-blue-300";   // key
          } else {
            cls = "text-emerald-300"; // string value
          }
        } else if (/true|false/.test(match)) {
          cls = "text-violet-400";
        } else if (/null/.test(match)) {
          cls = "text-zinc-500";
        }
        return `<span class="${cls}">${match}</span>`;
      });

  return (
    <pre
      className="text-sm text-zinc-300 leading-relaxed overflow-x-auto p-0"
      dangerouslySetInnerHTML={{ __html: highlighted }}
    />
  );
}

export default function ResponseWindow({ response, status, selected, latencyStats }) {
  if (!response) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center text-center px-8">
        <div className="text-5xl mb-4 opacity-20">📭</div>
        <p className="text-sm text-zinc-600">
          Hit <span className="text-zinc-400 font-mono">Send</span> to see the response here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-4">
      {/* ── Meta bar ─────────────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 flex-wrap">
        {status !== null && <StatusBadge code={status} />}
        <span className="text-xs text-zinc-500 font-mono">
          {selected?.method} {selected?.path}
        </span>
        <div className="ml-auto">
          <LatencyBadge stats={latencyStats} />
        </div>
      </div>

      {/* ── JSON body ────────────────────────────────────────────────────── */}
      <div className="rounded-xl border border-zinc-800 bg-[#0d0d0f] overflow-hidden">
        <div className="px-4 py-2 bg-zinc-900/80 border-b border-zinc-800 flex items-center justify-between">
          <span className="text-[10px] text-zinc-600 uppercase tracking-widest">Response Body</span>
          <span className="text-[10px] text-zinc-700">application/json</span>
        </div>
        <div className="p-4">
          <ColorizJSON json={response} />
        </div>
      </div>
    </div>
  );
}
