/**
 * ExpressLens — Sidebar Component
 * Displays grouped route list, search filter, swagger download, cache indicators.
 */

import { useState } from "react";

// ── Method badge color map ─────────────────────────────────────────────────────
const METHOD_COLORS = {
  GET:    { bg: "bg-emerald-500/15", text: "text-emerald-400", border: "border-emerald-500/30" },
  POST:   { bg: "bg-blue-500/15",    text: "text-blue-400",    border: "border-blue-500/30"    },
  PUT:    { bg: "bg-amber-500/15",   text: "text-amber-400",   border: "border-amber-500/30"   },
  PATCH:  { bg: "bg-purple-500/15",  text: "text-purple-400",  border: "border-purple-500/30"  },
  DELETE: { bg: "bg-red-500/15",     text: "text-red-400",     border: "border-red-500/30"     },
};

export const getMethodColor = (method) =>
  METHOD_COLORS[method] || { bg: "bg-zinc-500/15", text: "text-zinc-400", border: "border-zinc-500/30" };

function DownloadIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

export default function Sidebar({ routes, selected, onSelect, routeCount }) {
  const [search, setSearch] = useState("");
  const [downloading, setDownloading] = useState(false);

  // ── Filter + group ──────────────────────────────────────────────────────────
  const filtered = routes.filter(
    (r) =>
      r.path.toLowerCase().includes(search.toLowerCase()) ||
      r.method.toLowerCase().includes(search.toLowerCase())
  );

  const grouped = filtered.reduce((acc, r) => {
    const parts = r.path.split("/").filter(Boolean);
    const base = parts[0] === "api" ? (parts[1] || "root") : (parts[0] || "root");
    if (!acc[base]) acc[base] = [];
    acc[base].push(r);
    return acc;
  }, {});

  // ── Swagger download ────────────────────────────────────────────────────────
  const handleDownloadSwagger = async () => {
    setDownloading(true);
    try {
      const res = await fetch("/__expresslens_export_yaml");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "expresslens-openapi.yaml";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Download failed:", err);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <aside className="w-72 flex-shrink-0 border-r border-zinc-800 flex flex-col bg-[#111114]">

      {/* ── Logo ─────────────────────────────────────────────────────────── */}
      <div className="px-4 py-4 border-b border-zinc-800 flex items-center gap-2.5">
        <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-violet-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
          <span className="text-white text-xs font-bold">EL</span>
        </div>
        <div>
          <div className="text-sm font-bold text-white tracking-tight">ExpressLens</div>
          <div className="text-[10px] text-zinc-500">v2.0 · {routeCount} routes detected</div>
        </div>
      </div>

      {/* ── Search ───────────────────────────────────────────────────────── */}
      <div className="px-3 py-3 border-b border-zinc-800">
        <div className="relative">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-600 text-xs">⌕</span>
          <input
            id="sidebar-search"
            className="w-full bg-zinc-900 border border-zinc-700 rounded-md pl-7 pr-3 py-1.5 text-xs text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-blue-500 transition-colors"
            placeholder="Search routes..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* ── Route List ───────────────────────────────────────────────────── */}
      <nav className="flex-1 overflow-y-auto py-2 scrollbar-thin">
        {Object.keys(grouped).length === 0 && (
          <div className="px-4 py-6 text-xs text-zinc-600 text-center">
            {search ? "No routes match your search." : "No routes found.\nCheck your server setup."}
          </div>
        )}

        {Object.entries(grouped).map(([group, groupRoutes]) => (
          <div key={group} className="mb-2">
            <div className="px-4 py-1.5 flex items-center gap-2">
              <span className="text-[9px] text-zinc-600 uppercase tracking-widest font-bold">
                {group}
              </span>
              <span className="text-[9px] text-zinc-700 bg-zinc-800 px-1.5 py-0.5 rounded-full">
                {groupRoutes.length}
              </span>
            </div>

            {groupRoutes.map((route) => {
              const mc = getMethodColor(route.method);
              const isSelected = selected?.id === route.id;
              return (
                <button
                  key={route.id}
                  id={`route-${route.id}`}
                  onClick={() => onSelect(route)}
                  className={`w-full text-left px-3 py-2 flex items-center gap-2.5 transition-all group border-l-2 ${
                    isSelected
                      ? "bg-blue-500/10 border-blue-500"
                      : "hover:bg-zinc-800/50 border-transparent"
                  }`}
                >
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${mc.bg} ${mc.text} ${mc.border} min-w-[38px] text-center flex-shrink-0`}
                  >
                    {route.method}
                  </span>
                  <span
                    className={`text-xs truncate flex-1 ${
                      isSelected ? "text-zinc-200" : "text-zinc-400 group-hover:text-zinc-300"
                    }`}
                  >
                    {route.path}
                  </span>
                  {/* Cache indicator dot */}
                  {route.isCached && (
                    <span title="AI payload cached" className="w-1.5 h-1.5 rounded-full bg-violet-500 flex-shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* ── Footer / Swagger Download ─────────────────────────────────────── */}
      <div className="px-3 py-3 border-t border-zinc-800 space-y-2">
        <button
          id="download-swagger-btn"
          onClick={handleDownloadSwagger}
          disabled={downloading}
          className="w-full flex items-center justify-center gap-2 text-xs text-emerald-400 border border-emerald-500/25 bg-emerald-500/5 hover:bg-emerald-500/10 rounded-md py-2 transition-colors disabled:opacity-50 font-medium"
        >
          <DownloadIcon />
          {downloading ? "Generating..." : "Download Swagger / OpenAPI"}
        </button>
        <div className="text-[10px] text-zinc-700 text-center">
          🔍 JS Reflection + Gemini AI
        </div>
      </div>
    </aside>
  );
}
