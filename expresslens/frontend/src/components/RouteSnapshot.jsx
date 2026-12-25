import { useRef, useState } from "react";
import { compareRouteSnapshots } from "../route-snapshot.mjs";
import { DEFAULT_REQUEST_TIMEOUT_MS, fetchWithTimeout, formatFetchError } from "../request-utils.mjs";

const gapLabels = {
  "unsupported-router-mount": "Router mount path could not be read",
  "unsupported-route-path": "Route uses an unsupported path",
  "mounted-sub-app": "Mounted Express sub-app",
  "cyclic-router": "Router mount cycle",
};

async function fetchSnapshot() {
  try {
    const response = await fetchWithTimeout("/__expresslens_route_snapshot", {}, DEFAULT_REQUEST_TIMEOUT_MS);
    if (!response.ok) throw new Error(`Could not read current routes (HTTP ${response.status}).`);
    return await response.json();
  } catch (error) {
    throw new Error(formatFetchError(error, DEFAULT_REQUEST_TIMEOUT_MS, "Could not read current routes."));
  }
}

function RouteList({ title, routes }) {
  return (
    <section>
      <h3 className="font-semibold">{title} ({routes.length})</h3>
      {routes.length ? (
        <ul className="mt-2 max-h-52 space-y-1 overflow-auto text-xs">
          {routes.map(({ method, path }) => (
            <li key={`${method} ${path}`} className="break-all">
              <strong>{method}</strong> {path}
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-xs text-zinc-400">None</p>}
    </section>
  );
}

function GapList({ title, gaps }) {
  return gaps.length > 0 && (
    <section>
      <h3 className="font-semibold">{title}</h3>
      <ul className="mt-1 max-h-32 overflow-auto text-xs">
        {gaps.map(({ reason, prefix, count }, index) => (
          <li key={index}>{gapLabels[reason] ?? reason} under {prefix} ({count})</li>
        ))}
      </ul>
    </section>
  );
}

export default function RouteSnapshot() {
  const dialog = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState(null);

  async function download() {
    setBusy(true);
    setError("");
    try {
      const snapshot = await fetchSnapshot();
      const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot, null, 2) + "\n"], {
        type: "application/json",
      }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "expresslens-routes.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function compare(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError("");
    setReport(null);
    try {
      let baseline;
      try {
        baseline = JSON.parse(await file.text());
      } catch {
        throw new Error("The baseline file is not valid JSON.");
      }
      const result = compareRouteSnapshots(baseline, await fetchSnapshot());
      setReport({ ...result, filename: file.name });
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={() => dialog.current.showModal()}
        className="w-full rounded-md border border-[#364050] bg-[#1e232d] py-1.5 text-[12.5px] font-medium text-[#e5e7eb] hover:bg-[#272e3b] transition-colors">
        Compare routes
      </button>
      <dialog ref={dialog} aria-label="Compare route snapshots"
        className="m-auto max-h-[85vh] w-11/12 max-w-2xl overflow-auto rounded-xl border border-[#364050] bg-[#161920] p-5 text-sm text-[#f3f4f6]">
        <header className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-semibold">Compare routes</h2>
          <form method="dialog">
            <button className="rounded px-2 py-1 text-xs text-zinc-300 hover:bg-zinc-800">Close</button>
          </form>
        </header>
        <p className="mt-2 text-zinc-400">Save a baseline before a change, then compare it with the routes registered by the running app.</p>
        <div className="mt-4 space-y-3">
          <button type="button" disabled={busy} onClick={download}
            className="rounded border border-zinc-700 px-3 py-2 text-xs hover:bg-zinc-800 disabled:opacity-50">
            Download current snapshot
          </button>
          <label className="block text-xs text-zinc-300">
            Compare a baseline file
            <input type="file" accept=".json,application/json" disabled={busy} onChange={compare}
              className="mt-1 block max-w-full text-xs text-zinc-400" />
          </label>
        </div>
        {busy && <p role="status" className="mt-3 text-zinc-400">Reading routes…</p>}
        {error && <p role="alert" className="mt-3 text-red-400">{error}</p>}
        {report && (
          <div className="mt-4 space-y-4 border-t border-zinc-800 pt-4">
            <p className="break-all text-zinc-400">Baseline {report.filename}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <RouteList title="Added" routes={report.added} />
              <RouteList title="Removed" routes={report.removed} />
            </div>
            <GapList title="Baseline discovery gaps" gaps={report.baselineGaps} />
            <GapList title="Current discovery gaps" gaps={report.currentGaps} />
            {(report.baselineGaps.length > 0 || report.currentGaps.length > 0) &&
              <p className="text-xs text-amber-300">Discovery is incomplete. Some differences may reflect what ExpressLens could inspect.</p>}
          </div>
        )}
      </dialog>
    </>
  );
}
