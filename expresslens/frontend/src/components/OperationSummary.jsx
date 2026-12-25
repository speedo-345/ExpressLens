function describeEnteredValue(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

export function HttpOperationSummary({ summary }) {
  if (!summary) return null;

  return (
    <section
      id="http-operation-summary"
      aria-label="Operation summary"
      className="rounded-lg border border-[#2d3544] bg-[#161920] overflow-hidden text-[13px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#1b2029] border-b border-[#252b36]">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#98a3b3]">
            Registered route
          </span>
          <code className="font-mono text-[12.5px] font-medium text-[#f3f4f6] bg-[#0c0e12] border border-[#2d3544] rounded-md px-2.5 py-0.5 break-all">
            {summary.method} {summary.template}
          </code>
          {summary.isEdited && (
            <span className="text-[11px] font-medium text-blue-200 bg-blue-500/15 border border-blue-400/30 rounded px-2 py-0.5">
              URL edited
            </span>
          )}
        </div>
        {summary.unresolvedParams.length > 0 && (
          <span className="text-xs font-medium text-amber-200 bg-amber-500/15 border border-amber-400/30 rounded px-2 py-0.5">
            Unresolved:{" "}
            <code className="font-mono text-amber-100">
              {summary.unresolvedParams.map((p) => `:${p}`).join(", ")}
            </code>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 text-xs text-[#c9d1dc]">
        {summary.params.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-[#98a3b3]">Path params</span>
            {summary.params.map((p) => (
              <code key={p} className="font-mono text-xs text-[#f3f4f6] bg-[#0c0e12] border border-[#2d3544] rounded px-1.5 py-0.5">
                :{p}
              </code>
            ))}
          </div>
        )}

        {summary.queryHints.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-[#98a3b3]">Query hints</span>
            {summary.queryHints.map((q) => (
              <code key={q} className="font-mono text-xs text-[#f3f4f6] bg-[#0c0e12] border border-[#2d3544] rounded px-1.5 py-0.5">
                {q}
              </code>
            ))}
          </div>
        )}

        {summary.bodySummaryKind === "inferred" ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-[#98a3b3]">Body hints</span>
            {summary.bodyFieldHints.map((f) => (
              <code key={f} className="font-mono text-xs text-[#f3f4f6] bg-[#0c0e12] border border-[#2d3544] rounded px-1.5 py-0.5">
                {f}
              </code>
            ))}
            <span className="text-[#98a3b3]">· {summary.bodySummaryText}</span>
          </div>
        ) : (
          <span className="text-[#c9d1dc]">{summary.bodySummaryText}</span>
        )}
      </div>
    </section>
  );
}

export function GraphQLOperationSummary({ summary, variablesText }) {
  if (!summary) return null;

  let parsedVars = null;
  if (summary.variablesState === "valid") {
    try {
      parsedVars = JSON.parse(variablesText ?? "{}");
    } catch {
      parsedVars = null;
    }
  }

  return (
    <section
      id="graphql-operation-summary"
      aria-label="GraphQL operation summary"
      className="rounded-lg border border-[#2d3544] bg-[#161920] overflow-hidden text-[13px]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#1b2029] border-b border-[#252b36]">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#98a3b3]">
            Operation
          </span>
          <code className="font-mono text-[12.5px] font-medium text-[#f3f4f6] bg-[#0c0e12] border border-[#2d3544] rounded-md px-2.5 py-0.5 break-all">
            {summary.method} {summary.endpoint}
          </code>
          {summary.operationName ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#e5e7eb] bg-[#232a36] border border-[#364050] rounded-md px-2.5 py-0.5">
              <span className="text-[#98a3b3]">Name:</span>
              <code className="font-mono text-white">{summary.operationName}</code>
            </span>
          ) : (
            <span className="text-xs text-[#b0bac9]">Operation name not supplied</span>
          )}
        </div>
        <span className="text-xs text-[#b0bac9]">{summary.schemaNote}</span>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-xs">
        <span className="font-medium text-[#98a3b3]">Entered variables</span>
        {summary.variablesState === "valid" ? (
          summary.variableNames.length > 0 ? (
            summary.variableNames.map((name) => (
              <span
                key={name}
                className="inline-flex items-center gap-1.5 bg-[#0c0e12] border border-[#2d3544] rounded-md px-2 py-0.5"
              >
                <code className="font-mono text-xs font-medium text-[#f3f4f6]">{name}</code>
                {parsedVars && Object.hasOwn(parsedVars, name) && (
                  <span className="text-[11px] text-[#98a3b3]">{describeEnteredValue(parsedVars[name])}</span>
                )}
              </span>
            ))
          ) : (
            <span className="text-[#c9d1dc]">None (empty JSON object <code className="font-mono text-[#e5e7eb]">{"{}"}</code>)</span>
          )
        ) : (
          <span className="font-medium text-amber-200 bg-amber-500/15 border border-amber-400/30 rounded px-2 py-0.5">
            Variables {summary.variablesState === "not_object" ? "must be a JSON object" : "contain invalid JSON"}
          </span>
        )}
      </div>
    </section>
  );
}
