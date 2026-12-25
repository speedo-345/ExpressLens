import { randomUUID } from 'node:crypto';

const requestHeader = 'X-ExpressLens-Request-Id';
const traceHeader = 'X-ExpressLens-Trace-Id';
const levels = new Set(['debug', 'info', 'warn', 'error']);
const maxAgeMs = 5 * 60 * 1000;
const maxEvents = 500;

// The host declares public event names. Arbitrary messages and fields never enter the store.
export function createDiagnosticLogs({ codes = [] } = {}) {
  if (!Array.isArray(codes) || codes.some(code => typeof code !== 'string' || !/^[A-Z][A-Z0-9_]{0,63}$/.test(code))) {
    throw new TypeError('Diagnostic codes must be uppercase identifiers.');
  }
  const allowed = new Set(codes);
  const events = [];

  function prune() {
    const cutoff = Date.now() - maxAgeMs;
    while (events.length && events[0].timestamp < cutoff) events.shift();
  }

  return {
    middleware() {
      return (req, res, next) => {
        if (!/^\/(?:docs(?:\/|$)|__expresslens_)/i.test(req.path)) {
          res.setHeader(requestHeader, randomUUID());
        }
        next();
      };
    },
    record(res, { level, code } = {}) {
      const requestId = res.getHeader(requestHeader);
      const traceId = res.getHeader(traceHeader);
      if (!levels.has(level) || !allowed.has(code) || (!requestId && !traceId)) return false;
      prune();
      events.push({ timestamp: Date.now(), level, code, requestId, traceId });
      if (events.length > maxEvents) events.shift();
      return true;
    },
    read(id) {
      prune();
      return events.filter(event => event.requestId === id || event.traceId === id)
        .map(({ timestamp, level, code }) => ({ timestamp, level, code }));
    },
  };
}
