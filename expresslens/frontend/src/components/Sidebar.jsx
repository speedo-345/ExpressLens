/**
 * ExpressLens — Sidebar Component
 * Displays grouped route list, search filter, swagger download, cache indicators.
 */

import { useState } from "react";
import RouteSnapshot from "./RouteSnapshot.jsx";
import Diagnostics from "./Diagnostics.jsx";
import { DEFAULT_REQUEST_TIMEOUT_MS, fetchWithTimeout, formatFetchError } from "../request-utils.mjs";

// ── Method label colors (supplementary to visible text) ────────────────────
const METHOD_COLORS = {
  GET:    { bg: "bg-emerald-500/15", text: "text-emerald-200", border: "border-emerald-400/30" },
  POST:   { bg: "bg-blue-500/15",    text: "text-blue-200",    border: "border-blue-400/30"    },
  PUT:    { bg: "bg-amber-500/15",   text: "text-amber-200",   border: "border-amber-400/30"   },
  PATCH:  { bg: "bg-violet-500/15",  text: "text-violet-200",  border: "border-violet-400/30"  },
  DELETE: { bg: "bg-red-500/15",     text: "text-red-200",     border: "border-red-400/30"     },
};

export const getMethodColor = (method) =>
  METHOD_COLORS[method] || { bg: "bg-slate-500/15", text: "text-slate-200", border: "border-slate-400/30" };

function SearchIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}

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

export default function Sidebar({
  routes,
  selected,
  onSelect,
  routeCount,
  routesLoading = false,
  routesLoaded = false,
  fetchError = null,
  onRetryRoutes,
  onOpenChangeReport,
  onOpenSavedRequests,
  savedCount = 0,
  diagnostics,
  onOpenGuide,
}) {
  const [search, setSearch] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(null);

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
    setDownloadError(null);
    try {
      const res = await fetchWithTimeout("/__expresslens_export_yaml", {}, DEFAULT_REQUEST_TIMEOUT_MS);
      if (!res.ok) {
        throw new Error(`Export failed (HTTP ${res.status}).`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "expresslens-openapi.yaml";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(formatFetchError(err, DEFAULT_REQUEST_TIMEOUT_MS, "Export failed."));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <aside className="w-64 lg:w-72 flex-shrink-0 border-r border-[#252b36] flex flex-col bg-[#161920]">

      {/* ── Logo ─────────────────────────────────────────────────────────── */}
      <div className="px-4 py-3 border-b border-[#252b36] flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-[#1e232d] border border-[#364050] flex items-center justify-center flex-shrink-0">
          <span className="text-[#60a5fa] text-xs font-mono font-bold">EL</span>
        </div>
        <div className="min-w-0">
          <div className="text-[14px] font-semibold text-[#f3f4f6] tracking-tight truncate">ExpressLens</div>
          <div className="text-xs text-[#98a3b3]">{routeCount} route{routeCount === 1 ? "" : "s"} discovered</div>
        </div>
        <button type="button" className="guide-help" onClick={onOpenGuide} aria-haspopup="dialog">
          Help
        </button>
      </div>

      {/* ── Search ───────────────────────────────────────────────────────── */}
      <div className="px-3 py-2.5 border-b border-[#252b36]">
        <div className="relative">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#98a3b3] pointer-events-none">
            <SearchIcon />
          </span>
          <input
            id="sidebar-search"
            aria-label="Search routes"
            className="w-full bg-[#0c0e12] border border-[#2d3544] rounded-md pl-8 pr-3 py-1.5 text-[13px] text-[#f3f4f6] placeholder-[#7d889a] focus:outline-none focus:border-[#3b82f6] transition-colors"
            placeholder="Filter routes…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* ── Route List ───────────────────────────────────────────────────── */}
      <nav className="flex-1 overflow-y-auto py-2 scrollbar-thin">
        {fetchError && (
          <div
            role="alert"
            className="mx-3 mb-2 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300 space-y-2"
          >
            <div>{fetchError}</div>
            {onRetryRoutes && (
              <button
                type="button"
                onClick={onRetryRoutes}
                disabled={routesLoading}
                className="rounded border border-red-400/40 px-2.5 py-1 text-[11px] text-red-200 hover:bg-red-500/20 disabled:opacity-50"
              >
                {routesLoading ? "Retrying…" : "Retry"}
              </button>
            )}
          </div>
        )}

        {routesLoading && !routesLoaded && !fetchError && (
          <div role="status" className="px-4 py-6 text-xs text-zinc-500 text-center">
            Loading routes…
          </div>
        )}

        {!fetchError && routesLoaded && routes.length === 0 && (
          <div className="px-4 py-6 text-xs text-zinc-500 text-center space-y-2">
            <div>No routes registered.</div>
            <div className="text-[11px] text-zinc-600">
              The server returned an empty route list.
            </div>
            {onRetryRoutes && (
              <button
                type="button"
                onClick={onRetryRoutes}
                disabled={routesLoading}
                className="rounded border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
              >
                Refresh
              </button>
            )}
          </div>
        )}

        {routes.length > 0 && Object.keys(grouped).length === 0 && search && (
          <div className="px-4 py-6 text-xs text-zinc-600 text-center">
            No routes match your search.
          </div>
        )}

        {Object.entries(grouped).map(([group, groupRoutes]) => (
          <div key={group} className="mb-3">
            <div className="px-3.5 py-1 flex items-center gap-2">
              <span className="text-[11px] text-[#98a3b3] uppercase tracking-wider font-semibold">
                {group}
              </span>
              <span className="text-[11px] text-[#c9d1dc] bg-[#232a36] px-1.5 py-px rounded-full font-medium">
                {groupRoutes.length}
              </span>
            </div>

            {groupRoutes.map((route) => {
              const mc = getMethodColor(route.method);
              const isSelected = selected?.id === route.id;
              return (
                <button
                  key={route.id}
                  type="button"
                  id={`route-${route.id}`}
                  onClick={() => onSelect(route)}
                  className={`w-full text-left px-3 py-2 flex items-center gap-2.5 transition-colors border-l-2 ${
                    isSelected
                      ? "bg-[#3b82f6]/15 border-[#3b82f6]"
                      : "hover:bg-[#1e232d] border-transparent"
                  }`}
                >
                  <span
                    className={`font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded border ${mc.bg} ${mc.text} ${mc.border} min-w-[50px] text-center flex-shrink-0`}
                  >
                    {route.method}
                  </span>
                  <span
                    className={`font-mono text-[12.5px] truncate flex-1 ${
                      isSelected ? "text-white font-medium" : "text-[#d5dce6]"
                    }`}
                  >
                    {route.path}
                  </span>
                  {/* Cache indicator dot */}
                  {route.isCached && (
                    <span title="AI payload cached" className="w-2 h-2 rounded-full bg-[#60a5fa] flex-shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* ── Footer / Tools & Exports ──────────────────────────────────────── */}
      <div className="px-3 py-3 border-t border-[#252b36] space-y-2">
        <Diagnostics entries={diagnostics.entries} clear={diagnostics.clear} />
        {onOpenSavedRequests && (
          <button
            type="button"
            id="open-saved-requests-btn"
            onClick={onOpenSavedRequests}
            className="w-full rounded-md border border-[#364050] bg-[#1e232d] py-1.5 text-[12.5px] font-medium text-[#e5e7eb] hover:bg-[#272e3b] transition-colors"
          >
            Saved requests ({savedCount})
          </button>
        )}
        <RouteSnapshot />
        <button type="button" onClick={onOpenChangeReport}
          className="w-full rounded-md border border-[#364050] bg-[#1e232d] px-3 py-1.5 text-[12.5px] font-medium text-[#e5e7eb] hover:bg-[#272e3b] transition-colors">
          API Change Report
        </button>
        <button
          id="download-swagger-btn"
          type="button"
          onClick={handleDownloadSwagger}
          disabled={downloading}
          className="w-full flex items-center justify-center gap-2 text-[12.5px] font-medium text-[#e5e7eb] border border-[#364050] bg-[#1e232d] hover:bg-[#272e3b] rounded-md py-1.5 transition-colors disabled:opacity-50"
        >
          <DownloadIcon />
          {downloading ? "Generating…" : "Download OpenAPI YAML"}
        </button>
        {downloadError && (
          <div role="alert" className="text-xs text-red-200">
            {downloadError}
          </div>
        )}
      </div>
    </aside>
  );
}
