import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { evaluateChecks } from "../response-checks.mjs";

const steps = [
  {
    title: "Find an endpoint",
    targets: ["#sidebar-search"],
    text: "Search by method or path. For your first request, choose a GET route you know is safe to call. Select it in the sidebar to open its editor.",
    unavailable: () => "The route search field is not visible right now. Resize the window or scroll the sidebar to bring it into view.",
  },
  {
    title: "Choose HTTP or GraphQL",
    targets: ['[aria-label="Request mode"]'],
    text: "Use HTTP for REST and other endpoints. For GraphQL, choose a POST endpoint, enter a query and provide its variables as a JSON object.",
    unavailable: () => "The mode toggle is not visible in the active panel right now.",
  },
  {
    title: "Prepare and send",
    targets: ['[data-guide="request"]'],
    text: "Replace placeholders such as :id in the URL. Use the operation summary for field hints. Review the body or query, then click Send or Send query when you’re ready.",
    unavailable: () => "Select a route in the sidebar (or switch to GraphQL mode) before the request editor can be highlighted.",
  },
  {
    title: "Try a response check",
    targets: ['[data-guide="checks"]'],
    text: "Open Response checks in the editor to define what should pass. Try a status check here using a sample response. This exercise sends no requests.",
    practice: true,
    unavailable: (workspace) =>
      workspace?.querySelector('[data-guide="request"]')
        ? "Switch back to the Body tab (HTTP) or Request tab (GraphQL) to highlight Response checks. You can still run the practice check below."
        : "Select a route in the sidebar (or switch to GraphQL mode) to highlight Response checks. You can still run the practice check below.",
  },
  {
    title: "Inspect the result",
    targets: ["#open-trace-btn", "#tab-response", "#gql-tab-response"],
    text: "Response shows the status, duration, body and check results. For an instrumented request, open the trace to see which services ran and where a failure appeared.",
    unavailable: () => "Select a route in the sidebar (or switch to GraphQL mode) to highlight the Response tab and Trace button.",
  },
  {
    title: "Investigate failures",
    targets: ["#open-diagnostics"],
    text: "Open Diagnostics and filter by Failed. Expand a request to see the evidence and What to check next. Export a sanitized CI report to share the failure.",
    unavailable: () => "The Diagnostics button is not visible right now. Resize the window or check the bottom of the sidebar.",
  },
  {
    title: "Reuse your work",
    targets: ["#open-saved-requests-btn"],
    text: "Save a request to reopen it later. For HTTP requests, you can also export a regression test from Response. Use Compare routes or API Change Report to check what changed.",
    unavailable: () => "The Saved requests button is not visible right now. Resize the window or check the bottom of the sidebar.",
  },
];

const VIEWPORT_PAD = 16;
const SPOT_PAD = 4;
const CARD_GAP = 14;

function findTarget(scope, selectors) {
  if (!scope) return null;
  for (const selector of selectors) {
    const matches = scope.querySelectorAll(selector);
    for (const el of matches) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) return el;
    }
  }
  return null;
}

function getVisibleRect(el) {
  if (!el) return null;
  const raw = el.getBoundingClientRect();
  if (!raw.width || !raw.height) return null;
  let left = raw.left;
  let top = raw.top;
  let right = raw.right;
  let bottom = raw.bottom;

  // Clip against scrolling ancestors so scrolled-out targets do not leave a stray spotlight.
  let parent = el.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    const style = getComputedStyle(parent);
    if (/(auto|scroll|hidden|clip)/.test(style.overflowY + style.overflowX)) {
      const pRect = parent.getBoundingClientRect();
      left = Math.max(left, pRect.left);
      top = Math.max(top, pRect.top);
      right = Math.min(right, pRect.right);
      bottom = Math.min(bottom, pRect.bottom);
    }
    parent = parent.parentElement;
  }

  left = Math.max(left, 0);
  top = Math.max(top, 0);
  right = Math.min(right, window.innerWidth);
  bottom = Math.min(bottom, window.innerHeight);

  if (right - left < 8 || bottom - top < 8) return null;
  return {
    top: Math.max(SPOT_PAD / 2, top - SPOT_PAD),
    left: Math.max(SPOT_PAD / 2, left - SPOT_PAD),
    width: Math.min(window.innerWidth - SPOT_PAD, right - left + SPOT_PAD * 2),
    height: Math.min(window.innerHeight - SPOT_PAD, bottom - top + SPOT_PAD * 2),
  };
}

function clamp(value, min, max) {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function overlapArea(a, b) {
  const x = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
  const y = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  return x * y;
}

function computeCardStyle(spot, cardSize) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!spot) {
    return { mode: "center", style: undefined };
  }
  const maxW = Math.min(420, vw - VIEWPORT_PAD * 2);
  const w = Math.min(cardSize.width || maxW, maxW);
  const naturalH = cardSize.height || 240;
  const maxH = vh - VIEWPORT_PAD * 2;
  const h = Math.min(naturalH, maxH);

  const spotRight = spot.left + spot.width;
  const spotBottom = spot.top + spot.height;
  const spotCenterX = spot.left + spot.width / 2;
  const spotCenterY = spot.top + spot.height / 2;

  const isSidebarTarget = spot.left < 340 && spotRight < vw * 0.45;
  const sideOrder = isSidebarTarget
    ? ["right", "below", "above", "left"]
    : ["below", "above", "right", "left"];

  const spaceBelow = vh - VIEWPORT_PAD - (spotBottom + CARD_GAP);
  const spaceAbove = spot.top - CARD_GAP - VIEWPORT_PAD;
  const spaceRight = vw - VIEWPORT_PAD - (spotRight + CARD_GAP);
  const spaceLeft = spot.left - CARD_GAP - VIEWPORT_PAD;

  const buildCandidate = (side) => {
    if (side === "below") {
      if (spaceBelow < 80) return null;
      const candH = Math.min(h, spaceBelow);
      return {
        top: spotBottom + CARD_GAP,
        left: clamp(spotCenterX - w / 2, VIEWPORT_PAD, vw - w - VIEWPORT_PAD),
        width: w,
        height: candH,
        maxHeight: spaceBelow,
        fitsFully: naturalH <= spaceBelow,
      };
    }
    if (side === "above") {
      if (spaceAbove < 80) return null;
      const candH = Math.min(h, spaceAbove);
      return {
        top: spot.top - CARD_GAP - candH,
        left: clamp(spotCenterX - w / 2, VIEWPORT_PAD, vw - w - VIEWPORT_PAD),
        width: w,
        height: candH,
        maxHeight: spaceAbove,
        fitsFully: naturalH <= spaceAbove,
      };
    }
    if (side === "right") {
      if (spaceRight < 240) return null;
      const candW = Math.min(w, spaceRight);
      return {
        top: clamp(spotCenterY - h / 2, VIEWPORT_PAD, vh - h - VIEWPORT_PAD),
        left: spotRight + CARD_GAP,
        width: candW,
        height: h,
        maxHeight: maxH,
        fitsFully: candW >= Math.min(maxW, 300) && naturalH <= maxH,
      };
    }
    if (side === "left") {
      if (spaceLeft < 240) return null;
      const candW = Math.min(w, spaceLeft);
      return {
        top: clamp(spotCenterY - h / 2, VIEWPORT_PAD, vh - h - VIEWPORT_PAD),
        left: spot.left - CARD_GAP - candW,
        width: candW,
        height: h,
        maxHeight: maxH,
        fitsFully: candW >= Math.min(maxW, 300) && naturalH <= maxH,
      };
    }
    return null;
  };

  let best = null;
  let bestScore = Infinity;

  for (const side of sideOrder) {
    const cand = buildCandidate(side);
    if (!cand) continue;
    const overlap = overlapArea(cand, spot);
    if (overlap === 0 && cand.fitsFully) {
      return {
        mode: side,
        style: {
          top: `${Math.round(cand.top)}px`,
          left: `${Math.round(cand.left)}px`,
          width: `${Math.round(cand.width)}px`,
          maxHeight: `${Math.round(cand.maxHeight)}px`,
        },
      };
    }
    const score = overlap * 1000 + (cand.fitsFully ? 0 : 10000);
    if (score < bestScore) {
      bestScore = score;
      best = { side, cand };
    }
  }

  if (best && overlapArea(best.cand, spot) === 0) {
    return {
      mode: best.side,
      style: {
        top: `${Math.round(best.cand.top)}px`,
        left: `${Math.round(best.cand.left)}px`,
        width: `${Math.round(best.cand.width)}px`,
        maxHeight: `${Math.round(best.cand.maxHeight)}px`,
      },
    };
  }

  return { mode: "center", style: undefined };
}

function PracticeCheck() {
  const [expected, setExpected] = useState("200");
  const [result, setResult] = useState(null);
  const run = () => {
    const [check] = evaluateChecks([{ type: "status", expected: Number(expected) }], { httpStatus: 404 });
    setResult(check);
  };
  return (
    <div className="guide-practice">
      <code>GET /products/42 → 404</code>
      <div>
        <label htmlFor="guide-status">Expected status</label>
        <select id="guide-status" value={expected} onChange={(event) => {
          setExpected(event.target.value);
          setResult(null);
        }}>
          <option>200</option>
          <option>404</option>
        </select>
        <button type="button" onClick={run}>Run check</button>
      </div>
      <p role="status" data-passed={result ? String(result.passed) : undefined}>
        {result && (result.passed ? "Passed. The response matches the expected status." : "Failed. The sample returned 404. Try expecting 404 for a missing product.")}
      </p>
    </div>
  );
}

export default function Guide({ panel, exampleRoute, onSelect, onClose }) {
  const dialog = useRef(null);
  const cardRef = useRef(null);
  const [index, setIndex] = useState(0);
  const [spot, setSpot] = useState(null);
  const [unavailableReason, setUnavailableReason] = useState(null);
  const [cardLayout, setCardLayout] = useState({ mode: "center", style: undefined });
  const [openedRoute, setOpenedRoute] = useState(null);
  const [canOpenRoute, setCanOpenRoute] = useState(false);
  const step = steps[index];

  const measure = useCallback(() => {
    const workspace = document.querySelector(`[aria-label="${panel} panel"]`);
    setCanOpenRoute(Boolean(workspace?.querySelector('#mode-http-btn[aria-pressed="true"]')));
    const scope = index > 0 && index < 5 ? workspace : document;
    const target = findTarget(scope, step.targets);
    const nextSpot = getVisibleRect(target);
    setSpot(nextSpot);
    setUnavailableReason(nextSpot ? null : step.unavailable(workspace));
    const cardEl = cardRef.current;
    const cardRect = cardEl?.getBoundingClientRect();
    const cardSize = cardRect
      ? { width: Math.min(420, window.innerWidth - VIEWPORT_PAD * 2), height: cardEl.scrollHeight || cardRect.height }
      : { width: Math.min(420, window.innerWidth - VIEWPORT_PAD * 2), height: 240 };
    const nextLayout = computeCardStyle(nextSpot, cardSize);
    setCardLayout(nextLayout);
  }, [index, panel, step]);

  useLayoutEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const element = dialog.current;
    element.showModal();
    return () => {
      element.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  useLayoutEffect(() => {
    const workspace = document.querySelector(`[aria-label="${panel} panel"]`);
    const scope = index > 0 && index < 5 ? workspace : document;
    const target = findTarget(scope, step.targets);
    if (target) {
      target.scrollIntoView({ behavior: "instant", block: "nearest", inline: "nearest" });
    }
    measure();

    let raf = 0;
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        measure();
      });
    };

    window.addEventListener("resize", schedule);
    document.addEventListener("scroll", schedule, true);

    let observer;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(schedule);
      if (workspace) observer.observe(workspace);
      if (target) observer.observe(target);
      if (cardRef.current) observer.observe(cardRef.current);
      observer.observe(document.body);
    }

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("scroll", schedule, true);
      observer?.disconnect();
    };
  }, [index, panel, step, measure]);

  const activeSpot = cardLayout.mode === "center" ? null : spot;
  const last = index === steps.length - 1;
  return (
    <dialog
      ref={dialog}
      className="guide"
      aria-labelledby="guide-title"
      data-has-spot={activeSpot ? "true" : "false"}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {activeSpot && <div className="guide-spot" style={activeSpot} aria-hidden="true" />}
      <div
        ref={cardRef}
        className="guide-card"
        data-position={cardLayout.mode}
        style={cardLayout.style}
      >
        <header>
          <select aria-label="Tour topic" value={index} onChange={(event) => setIndex(Number(event.target.value))}>
            {steps.map(({ title }, i) => <option key={title} value={i}>{i + 1} of {steps.length} · {title}</option>)}
          </select>
          <button type="button" onClick={onClose}>Close tour</button>
        </header>
        <div key={index} className="guide-step-content" aria-live="polite">
          <h2 id="guide-title">{step.title}</h2>
          <p>{step.text}</p>
          {unavailableReason && (
            <p className="guide-unavailable" role="note">{unavailableReason}</p>
          )}
          {(index === 0 || (index === 2 && !activeSpot)) && exampleRoute && canOpenRoute && (
            <button type="button" className="mt-3 max-w-full break-all text-left" onClick={() => {
              onSelect(exampleRoute);
              setOpenedRoute(exampleRoute.path);
              setIndex(index === 0 ? 1 : 2);
            }}>
              Open GET {exampleRoute.path} in the editor
            </button>
          )}
          {index === 1 && openedRoute && <p className="mt-2">Opened <code>{openedRoute}</code>. You can review it after the tour.</p>}
          {step.practice && <PracticeCheck />}
        </div>
        <footer>
          <button type="button" disabled={!index} onClick={() => setIndex(index - 1)}>Back</button>
          <button type="button" className="guide-next" onClick={last ? onClose : () => setIndex(index + 1)}>
            {last ? "Finish tour" : "Next"}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
