/**
 * ExpressLens — LatencyBadge Component
 *
 * A small, glanceable badge showing the last measured latency for a route.
 * Color-coded: 🟢 fast / 🟡 moderate / 🔴 slow
 * Includes a mini sparkline of the last 5 readings.
 */

const THRESHOLDS = { fast: 35, moderate: 150 };

function getLatencyColor(ms) {
  if (ms === null || ms === undefined) return { dot: "bg-zinc-600", text: "text-zinc-500", label: "—" };
  if (ms < THRESHOLDS.fast)      return { dot: "bg-emerald-400", text: "text-emerald-400", label: "Fast"     };
  if (ms < THRESHOLDS.moderate)  return { dot: "bg-amber-400",   text: "text-amber-400",   label: "Moderate" };
  return                                { dot: "bg-red-400",     text: "text-red-400",     label: "Slow"     };
}

/**
 * Sparkline — renders last N latency values as tiny bars.
 */
function Sparkline({ values, maxVal }) {
  if (!values || values.length === 0) return null;
  const max = maxVal || Math.max(...values, 1);

  return (
    <div className="flex items-end gap-px h-3" aria-hidden="true">
      {values.map((v, i) => {
        const height = Math.max(2, Math.round((v / max) * 12));
        const { dot } = getLatencyColor(v);
        return (
          <div
            key={i}
            className={`w-1 rounded-sm opacity-80 ${dot}`}
            style={{ height: `${height}px` }}
          />
        );
      })}
    </div>
  );
}

/**
 * LatencyBadge
 *
 * @param {{ stats: { avg, min, max, last, count, spark } }} props
 */
export default function LatencyBadge({ stats }) {
  if (!stats || stats.count === 0) {
    return (
      <span className="text-[10px] text-zinc-600 flex items-center gap-1">
        <span className="w-1.5 h-1.5 rounded-full bg-zinc-700 inline-block" />
        No data
      </span>
    );
  }

  const { last, avg, count, spark } = stats;
  const { dot, text } = getLatencyColor(last);

  return (
    <div className="flex items-center gap-2" title={`avg: ${avg}ms | samples: ${count}`}>
      {/* Dot + last ms reading */}
      <span className={`flex items-center gap-1 text-[11px] font-mono font-semibold ${text}`}>
        <span className={`w-1.5 h-1.5 rounded-full inline-block ${dot}`} />
        {last}ms
      </span>

      {/* Micro sparkline */}
      <Sparkline values={spark} maxVal={Math.max(...spark, 1)} />

      {/* Avg label */}
      <span className="text-[10px] text-zinc-600">avg {avg}ms</span>
    </div>
  );
}
