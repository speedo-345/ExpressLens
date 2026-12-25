import { useState } from "react";
import { describeCheck } from "../response-checks.mjs";

export function ResponseChecksEditor({ checks, onChange, includeGraphQL = false }) {
  const [type, setType] = useState(includeGraphQL ? "graphql_no_errors" : "status");
  const [path, setPath] = useState("");
  const [expected, setExpected] = useState("200");
  const [formError, setFormError] = useState(null);

  function addCheck() {
    setFormError(null);
    let next;
    if (type === "status") {
      const code = Number(expected);
      if (!Number.isInteger(code) || code < 100 || code > 599) {
        setFormError("Enter an HTTP status code between 100 and 599.");
        return;
      }
      next = { type: "status", expected: code };
    } else if (type === "field_exists") {
      if (!path.trim()) {
        setFormError("Enter a JSON field path (e.g. preview.canOrder).");
        return;
      }
      next = { type: "field_exists", path: path.trim() };
    } else if (type === "field_equals") {
      if (!path.trim()) {
        setFormError("Enter a JSON field path (e.g. preview.canOrder).");
        return;
      }
      let parsedExpected;
      try {
        parsedExpected = JSON.parse(expected);
      } catch {
        parsedExpected = expected;
      }
      next = { type: "field_equals", path: path.trim(), expected: parsedExpected };
    } else if (type === "graphql_no_errors") {
      next = { type: "graphql_no_errors" };
    }
    onChange([...(checks || []), next]);
    setPath("");
    if (type === "field_equals") setExpected("");
  }

  return (
    <details data-guide="checks" className="rounded-lg border border-[#2d3544] bg-[#161920] p-3.5 text-[13px]">
      <summary className="cursor-pointer font-medium text-[#e5e7eb] select-none">
        Response checks ({(checks || []).length})
      </summary>
      <div className="mt-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Check type"
            value={type}
            onChange={(e) => {
              const nextType = e.target.value;
              setType(nextType);
              setFormError(null);
              if (nextType === "status") setExpected("200");
              if (nextType === "field_equals") setExpected("");
            }}
            className="rounded border border-zinc-700 bg-[#0a0a0c] px-2 py-1 text-xs text-zinc-200"
          >
            <option value="status">HTTP status</option>
            <option value="field_exists">JSON field exists</option>
            <option value="field_equals">JSON field equals</option>
            <option value="graphql_no_errors">No GraphQL errors</option>
          </select>

          {(type === "field_exists" || type === "field_equals") && (
            <input
              type="text"
              aria-label="Check field path"
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder="preview.canOrder"
              className="rounded border border-zinc-700 bg-[#0a0a0c] px-2 py-1 text-xs text-zinc-200 font-mono"
            />
          )}

          {(type === "status" || type === "field_equals") && (
            <input
              type="text"
              aria-label="Check expected value"
              value={expected}
              onChange={(e) => setExpected(e.target.value)}
              placeholder={type === "status" ? "200" : 'true or "demo-1"'}
              className="w-32 rounded border border-zinc-700 bg-[#0a0a0c] px-2 py-1 text-xs text-zinc-200 font-mono"
            />
          )}

          <button
            type="button"
            id="add-check-btn"
            onClick={addCheck}
            className="rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            Add check
          </button>
        </div>

        {formError && (
          <div role="alert" className="text-red-300">
            {formError}
          </div>
        )}

        {(checks || []).length > 0 && (
          <ul className="space-y-1.5">
            {checks.map((check, idx) => (
              <li
                key={`${check.type}-${idx}`}
                className="flex items-center justify-between gap-2 rounded border border-zinc-800 bg-[#0a0a0c] px-2.5 py-1.5"
              >
                <span className="font-mono text-zinc-300">{describeCheck(check)}</span>
                <button
                  type="button"
                  onClick={() => onChange(checks.filter((_, i) => i !== idx))}
                  className="text-zinc-500 hover:text-red-300"
                  aria-label="Remove check"
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}

export function ResponseChecksResults({ results }) {
  if (!Array.isArray(results) || results.length === 0) return null;
  const passedCount = results.filter((r) => r.passed).length;

  return (
    <section
      id="response-checks-results"
      className="rounded-lg border border-[#2d3544] bg-[#0c0e12] overflow-hidden"
    >
      <div className="px-4 py-2 bg-[#161920] border-b border-[#252b36] flex items-center justify-between text-xs font-semibold">
        <span className="text-[#e5e7eb]">Response checks</span>
        <span className={passedCount === results.length ? "text-emerald-200" : "text-red-200"}>
          {passedCount}/{results.length} passed
        </span>
      </div>
      <ul className="divide-y divide-zinc-800/70 text-xs">
        {results.map((item, idx) => (
          <li
            key={idx}
            data-check-passed={String(item.passed)}
            className="flex items-start gap-2.5 px-4 py-2.5"
          >
            <span
              className={`px-1.5 py-0.5 rounded border text-[10px] font-bold flex-shrink-0 ${
                item.passed
                  ? "text-emerald-300 bg-emerald-500/10 border-emerald-500/30"
                  : "text-red-300 bg-red-500/10 border-red-500/30"
              }`}
            >
              {item.passed ? "PASS" : "FAIL"}
            </span>
            <div className="min-w-0">
              <div className="font-mono text-zinc-200">{describeCheck(item.check)}</div>
              <div className="text-zinc-400 mt-0.5">{item.reason}</div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
