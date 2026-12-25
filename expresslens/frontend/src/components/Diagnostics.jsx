import { useCallback, useRef, useState } from 'react';
import { createCIReport, diagnosticEntry, filterDiagnostics, maxRequests, withEvidence } from '../diagnostics.mjs';
import { fetchWithTimeout } from '../request-utils.mjs';
import { diagnosticHints } from '../diagnostic-hints.mjs';
import { ResponseChecksResults } from './ResponseChecks.jsx';
import TracePanel from './TracePanel.jsx';

async function readEvidence(resource, id) {
  if (!id) return null;
  try {
    const response = await fetchWithTimeout(`/__expresslens_${resource}/${id}`);
    if (!response.ok) return null;
    const data = await response.json();
    if (resource === 'logs') return Array.isArray(data.events) ? data.events : null;
    return data.trace?.traceId === id && Array.isArray(data.trace.spans) ? data.trace : null;
  } catch {
    return null;
  }
}

export function useDiagnostics() {
  const [entries, setEntries] = useState([]);
  const nextId = useRef(0);
  const record = useCallback(async (result) => {
    const entry = diagnosticEntry(result);
    entry.id = ++nextId.current;
    entry.pending = Boolean(entry.traceId || entry.requestId);
    setEntries(previous => [entry, ...previous].slice(0, maxRequests));
    if (!entry.pending) return;
    const [trace, logs] = await Promise.all([
      readEvidence('traces', entry.traceId),
      readEvidence('logs', entry.requestId),
    ]);
    const complete = withEvidence(entry, trace, logs);
    setEntries(previous => previous.map(item => item.id === entry.id ? complete : item));
  }, []);
  return { entries, record, clear: () => setEntries([]) };
}

const control = 'rounded-md border border-[#364050] bg-[#1e232d] px-3 py-1.5 text-[12.5px] font-medium text-[#e5e7eb] hover:bg-[#272e3b] disabled:opacity-50 transition-colors';

function downloadReport(entries) {
  const blob = new Blob([JSON.stringify(createCIReport(entries), null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'expresslens-ci-report.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Evidence({ entry }) {
  const hints = diagnosticHints(entry);
  return (
    <div className="space-y-4 px-4 py-3 text-xs">
      {entry.failures.length > 0 && <p className="text-red-300">{entry.failures.join(' · ')}</p>}
      {hints.length > 0 && (
        <section aria-label="What to check next" className="rounded-md border border-[#35353c] bg-[#111113] p-3">
          <h3 className="mb-2 font-semibold text-zinc-100">What to check next</h3>
          <ul className="space-y-3">
            {hints.map(({ evidence, action }, index) => (
              <li key={index} className="break-words leading-relaxed">
                <p className="font-medium text-zinc-200">{evidence}</p>
                <p className="text-zinc-400">{action}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ResponseChecksResults results={entry.checks} />
      <details>
        <summary className="cursor-pointer font-medium">Response preview{entry.truncated && ' (truncated)'}</summary>
        <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-zinc-300">{entry.preview || 'No response body'}</pre>
      </details>
      <section>
        <h3 className="font-medium mb-1">Host logs</h3>
        {entry.pending ? <p>Loading evidence…</p> : entry.logs?.length ? (
          <ul className="space-y-1">
            {entry.logs.map((event, i) => (
              <li key={i} className="font-mono break-words">
                {new Date(event.timestamp).toLocaleTimeString()} · {event.level} · {event.code}
              </li>
            ))}
          </ul>
        ) : <p className="text-zinc-400">{entry.logs ? 'No matching events' : 'Host logs unavailable'}</p>}
      </section>
      {entry.trace && (
        <details open={entry.trace.outcome === 'error'}>
          <summary className="cursor-pointer font-medium mb-3">Trace waterfall</summary>
          <TracePanel traceId={entry.traceId} traceState={{ trace: entry.trace }} />
        </details>
      )}
      {entry.traceId && !entry.trace && !entry.pending && <p className="text-zinc-400">Trace unavailable</p>}
    </div>
  );
}

export default function Diagnostics({ entries, clear }) {
  const dialog = useRef(null);
  const [filters, setFilters] = useState({});
  const [selected, setSelected] = useState(null);
  const shown = filterDiagnostics(entries, filters);
  const failures = shown.filter(entry => entry.failures.length).length;
  const change = key => event => setFilters({ ...filters, [key]: event.target.value });
  const options = {
    method: [...new Set(entries.map(entry => entry.method))].sort(),
    protocol: ['HTTP', 'GraphQL'],
    outcome: ['Failed', 'Passed'],
  };
  return (
    <>
      <button type="button" id="open-diagnostics" className={control + ' w-full'} onClick={() => dialog.current.showModal()}>
        Diagnostics ({entries.length})
      </button>
      <dialog ref={dialog} aria-labelledby="diagnostics-title" className="w-[94vw] max-w-4xl max-h-[88vh] rounded-lg border border-[#35353c] bg-[#1a1a1d] text-zinc-200">
        <div className="flex flex-col max-h-[87vh]">
          <header className="p-4 flex flex-wrap items-center gap-2 border-b border-[#35353c]">
            <h2 id="diagnostics-title" className="font-semibold mr-auto">Diagnostics</h2>
            <button className={control} disabled={!entries.length} onClick={clear}>Clear history</button>
            <button className={control} onClick={() => dialog.current.close()}>Close</button>
          </header>
          <div className="p-4 space-y-3 border-b border-[#35353c]">
            <div className="flex flex-wrap gap-2">
              <input className={control + ' flex-1 min-w-36'} type="search" aria-label="Filter route" placeholder="Filter route" value={filters.route || ''} onChange={change('route')} />
              {Object.entries(options).map(([key, values]) => (
                <select key={key} className={control} aria-label={key} value={filters[key] || ''} onChange={change(key)}>
                  <option value="">All {key}s</option>
                  {values.map(value => <option key={value}>{value}</option>)}
                </select>
              ))}
              <select className={control} aria-label="Time range" value={filters.minutes || ''} onChange={change('minutes')}>
                <option value="">All times</option>
                <option value="5">Last 5 minutes</option>
                <option value="30">Last 30 minutes</option>
              </select>
            </div>
            <div className="flex flex-wrap gap-2 items-center text-xs text-zinc-400">
              <span className="mr-auto">{shown.length} requests · {failures} failed · Last {maxRequests} in this tab</span>
              <button className={control} disabled={!failures || shown.some(entry => entry.pending)} onClick={() => downloadReport(shown)}>
                Export CI report
              </button>
            </div>
          </div>
          <div className="overflow-auto min-h-0">
            {!shown.length && <p className="p-6 text-sm text-zinc-400">{entries.length ? 'No matching requests.' : 'Send a request to see its diagnostics.'}</p>}
            {shown.map(entry => (
              <article key={entry.id} className="border-b border-[#35353c]">
                <button className="w-full flex flex-wrap items-center gap-3 px-4 py-3 text-left text-xs hover:bg-[#232328]" aria-expanded={selected === entry.id} onClick={() => setSelected(selected === entry.id ? null : entry.id)}>
                  <span className="text-zinc-400">{new Date(entry.timestamp).toLocaleTimeString()}</span>
                  <span>{entry.protocol}</span>
                  <span className="font-mono flex-1 break-all">{entry.method} {entry.path}</span>
                  <span>{entry.status || 'No status'}</span>
                  <span className="text-zinc-400">{entry.elapsed} ms</span>
                  <span className={entry.failures.length ? 'text-red-300' : 'text-zinc-300'}>{entry.pending ? 'Loading…' : entry.failures.length ? 'Failed' : 'Passed'}</span>
                </button>
                {selected === entry.id && <Evidence entry={entry} />}
              </article>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
