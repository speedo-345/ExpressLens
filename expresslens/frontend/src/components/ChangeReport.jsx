import { createContext, useContext, useEffect, useRef, useState } from "react";
import { replayBaseline, reportTarget, responseShape, safeMethods } from "../change-report.mjs";
import { createRegressionTest } from "../regression-test.mjs";

const storageKey = "expresslens.change-report.v1";
const button = "rounded border border-zinc-700 px-3 py-1.5 text-xs hover:bg-zinc-800 disabled:opacity-50";
const ReportContext = createContext(null);

export function SaveBaseline({ snapshot, response, elapsed }) {
  const save = useContext(ReportContext);
  const [message, setMessage] = useState("");
  useEffect(() => setMessage(""), [snapshot]);
  if (!save || !safeMethods.includes(snapshot.request.method)) return null;
  return (
    <div>
      <button className={button} onClick={() => {
        try {
          save(snapshot, response, elapsed);
          setMessage("Baseline saved. Open API Change Report in the sidebar.");
        } catch (error) {
          setMessage(error.message);
        }
      }}>Save change baseline</button>
      <p role="status" className="mt-1 text-xs text-zinc-400">{message}</p>
    </div>
  );
}

export function ChangeReportProvider({ children, jwtToken }) {
  const [baselines, setBaselines] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });
  const [results, setResults] = useState(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef(null);

  function persist(next) {
    localStorage.setItem(storageKey, JSON.stringify(next));
    setBaselines(next);
    setResults(null);
  }

  function save(snapshot, response, elapsed) {
    if (running) throw new Error("Wait for the current report to finish.");
    if (snapshot.status < 200 || snapshot.status >= 300) {
      throw new Error("Save a successful response as your baseline.");
    }
    const { method, pathname, search, bearer } = snapshot.request;
    const request = { method, pathname, search, bearer };
    reportTarget(request, window.location.origin);
    const id = JSON.stringify(request);
    const remaining = baselines.filter((item) => item.id !== id);
    if (remaining.length >= 20) throw new Error("Remove a saved request before adding another (limit: 20).");
    persist([...remaining, {
      id, request, status: snapshot.status, elapsed,
      capturedAt: new Date().toISOString(),
      shape: snapshot.hasJson ? responseShape(response) : null,
    }]);
  }

  async function run() {
    setRunning(true);
    setError("");
    try {
      const next = [];
      for (const baseline of baselines) {
        try {
          next.push(await replayBaseline(baseline, window.location.origin, jwtToken));
        } catch (failure) {
          next.push({ issues: [failure.message], elapsed: null });
        }
      }
      setResults(next);
    } finally {
      setRunning(false);
    }
  }

  function download(baseline) {
    const source = createRegressionTest(baseline.request, baseline.status, [], baseline.shape);
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "expresslens-regression.test.mjs";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <ReportContext.Provider value={save}>
      {children(() => dialog.current.showModal())}
      <dialog ref={dialog} aria-labelledby="change-report-title"
        className="m-auto w-[min(48rem,95vw)] max-h-[85vh] overflow-auto rounded-xl border border-[#364050] bg-[#161920] p-5 text-[#f3f4f6]">
        <div className="flex items-center justify-between gap-3">
          <h2 id="change-report-title" className="font-semibold">API Change Report</h2>
          <form method="dialog"><button className={button}>Close</button></form>
        </div>
        <p className="my-3 text-xs text-zinc-400">
          Save a successful GET or HEAD response to compare it after a code change. Timing is a single local sample.
        </p>
        <button className={button} disabled={running || !baselines.length} onClick={run}>
          {running ? "Running comparison…" : "Run comparison"}
        </button>
        {results && <p role="status" className="mt-3 text-sm">
          {results.filter((result) => !result.issues.length).length} of {results.length} passed
        </p>}
        {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
        <ul className="mt-3 space-y-2">
          {baselines.map((baseline, index) => {
            const result = results?.[index];
            return (
              <li key={baseline.id} className="space-y-2 rounded border border-zinc-800 p-3 text-xs">
                <div className="break-all font-mono">{baseline.request.method} {baseline.request.pathname}{baseline.request.search}</div>
                <div className="text-zinc-400">
                  Saved {new Date(baseline.capturedAt).toLocaleString()} · HTTP {baseline.status} · {baseline.elapsed} ms
                </div>
                {result && <div className={result.issues.length ? "text-red-300" : "text-emerald-300"}>
                  {result.issues.length ? result.issues.map((issue) => <div key={issue}>{issue}</div>) : "Passed"}
                  {result.elapsed !== null && <div>Current: {result.elapsed} ms ({result.elapsed - baseline.elapsed} ms change)</div>}
                </div>}
                <div className="flex gap-2">
                  {result?.issues.length > 0 && <button className={button} onClick={() => download(baseline)}>Download regression test</button>}
                  <button className={button} disabled={running} onClick={() => {
                    try {
                      persist(baselines.filter((item) => item.id !== baseline.id));
                      setError("");
                    } catch (failure) {
                      setError(failure.message);
                    }
                  }}>Remove</button>
                </div>
              </li>
            );
          })}
        </ul>
      </dialog>
    </ReportContext.Provider>
  );
}
