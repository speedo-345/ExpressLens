import { useState } from "react";
import { createRegressionTest } from "../regression-test.mjs";

export default function RegressionTestExport({ snapshot, checks = [] }) {
  const [status, setStatus] = useState(snapshot.status);
  const [fields, setFields] = useState("");

  function download(event) {
    event.preventDefault();
    const expectedFields = fields.split(",").map((field) => field.trim()).filter(Boolean);
    const source = createRegressionTest(snapshot.request, Number(status), expectedFields, undefined, checks);
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript;charset=utf-8" }));
    const path = snapshot.request.pathname.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const link = document.createElement("a");
    link.href = url;
    link.download = `${snapshot.request.method.toLowerCase()}-${path || "root"}.test.mjs`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <details className="rounded-lg border border-[#2a2a2f] bg-[#1a1a1d] p-3 text-xs">
      <summary className="cursor-pointer font-medium text-zinc-200 select-none">Save as regression test</summary>
      <form onSubmit={download} className="mt-3 flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-zinc-300">
          Expected HTTP status
          <input type="number" min="100" max="599" required value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="w-24 rounded border border-zinc-700 bg-zinc-950 px-2 py-1" />
        </label>
        {snapshot.hasJson && (
          <label className="flex flex-col gap-1 text-zinc-300">
            JSON fields that must exist (optional)
            <input type="text" value={fields} onChange={(event) => setFields(event.target.value)}
              placeholder="product.id, product.name"
              className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1" />
            <span className="text-zinc-400">Separate paths with commas. Use dots for nested fields.</span>
          </label>
        )}
        <p className="text-zinc-400">The file includes the request body and query. Review them before sharing.</p>
        <button type="submit" className="self-start rounded border border-zinc-700 px-3 py-1.5 text-zinc-100 hover:bg-zinc-800">
          Download .test.mjs
        </button>
      </form>
    </details>
  );
}
