import { useState, useEffect, useCallback, useRef } from "react";
import Sidebar from "./components/Sidebar.jsx";
import PanelContainer from "./components/PanelContainer.jsx";
import { ChangeReportProvider } from "./components/ChangeReport.jsx";
import { SavedRequestsProvider } from "./components/SavedRequests.jsx";
import { useDiagnostics } from "./components/Diagnostics.jsx";
import Guide from "./components/Guide.jsx";
import {
  DEFAULT_REQUEST_TIMEOUT_MS,
  classifyRoutesResponse,
  fetchWithTimeout,
  formatFetchError,
  isTimeoutError,
} from "./request-utils.mjs";

const guideKey = "expresslens.guide.v1";

export default function App() {
  const [showGuide, setShowGuide] = useState(false);
  const [welcome, setWelcome] = useState(() => {
    try {
      return localStorage.getItem(guideKey) !== "seen";
    } catch {
      return true;
    }
  });
  function dismissGuide() {
    setShowGuide(false);
    setWelcome(false);
    try {
      localStorage.setItem(guideKey, "seen");
    } catch {
      // The tour remains available when browser storage is disabled.
    }
  }
  const diagnostics = useDiagnostics();
  const [routes, setRoutes] = useState([]);
  const [routesLoading, setRoutesLoading] = useState(false);
  const [routesLoaded, setRoutesLoaded] = useState(false);
  const [fetchError, setFetchError] = useState(null);
  const [analyticsMap, setAnalyticsMap] = useState({});
  const routesRequestId = useRef(0);

  // Split-screen state
  const [isSplitScreen, setIsSplitScreen] = useState(false);
  const [leftRoute, setLeftRoute] = useState(null);
  const [rightRoute, setRightRoute] = useState(null);
  const [focusedPanel, setFocusedPanel] = useState('left'); // 'left' or 'right'
  const [leftSaved, setLeftSaved] = useState(null);
  const [rightSaved, setRightSaved] = useState(null);
  const reopenSeq = useRef(0);

  // Auth state
  const [jwtToken, setJwtToken] = useState(null);
  const [authPayloadStr, setAuthPayloadStr] = useState('{"id":"usr_001","role":"admin"}');
  const [authLoading, setAuthLoading] = useState(false);

  const fetchRoutes = useCallback(async () => {
    const requestId = ++routesRequestId.current;
    setRoutesLoading(true);
    try {
      const res = await fetchWithTimeout("/__expresslens_routes", {}, DEFAULT_REQUEST_TIMEOUT_MS);
      const data = await res.json().catch(() => null);
      if (requestId !== routesRequestId.current) return;
      const result = classifyRoutesResponse(res.status, data);
      if (result.ok) {
        setRoutes(result.routes);
        setRoutesLoaded(true);
        setFetchError(null);
      } else {
        if (result.clearRoutes) {
          setRoutes([]);
          setRoutesLoaded(false);
        }
        setFetchError(result.error);
      }
    } catch (err) {
      if (requestId !== routesRequestId.current) return;
      setFetchError(
        isTimeoutError(err)
          ? "Loading routes timed out. Check that the server is running and retry."
          : "Could not connect to the server."
      );
    } finally {
      if (requestId === routesRequestId.current) {
        setRoutesLoading(false);
      }
    }
  }, []);

  const fetchAnalytics = useCallback(() => {
    fetchWithTimeout("/__expresslens_analytics", {}, DEFAULT_REQUEST_TIMEOUT_MS)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.success && data.stats && typeof data.stats === "object") {
          setAnalyticsMap(data.stats);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchRoutes();
    fetchAnalytics();
  }, [fetchRoutes, fetchAnalytics]);

  const handleSelectRoute = useCallback((route) => {
    if (focusedPanel === 'left') {
      setLeftRoute(route);
      setLeftSaved(null);
    } else {
      setRightRoute(route);
      setRightSaved(null);
    }
  }, [focusedPanel]);

  const handleOpenSavedRequest = useCallback((entry) => {
    const ticket = { seq: ++reopenSeq.current, entry };
    if (entry.kind === "rest") {
      const matched = routes.find((r) => r.method === entry.method && r.path === entry.path);
      const targetRoute = matched || {
        id: `${entry.method}_${encodeURIComponent(entry.path)}`,
        method: entry.method,
        path: entry.path,
        rawCodeString: "",
        isFileRoute: false,
      };
      if (focusedPanel === 'left') {
        setLeftRoute(targetRoute);
        setLeftSaved(ticket);
      } else {
        setRightRoute(targetRoute);
        setRightSaved(ticket);
      }
      return;
    }
    if (focusedPanel === 'left') {
      setLeftSaved(ticket);
    } else {
      setRightSaved(ticket);
    }
  }, [focusedPanel, routes]);

  const toggleSplitScreen = () => {
    setIsSplitScreen(!isSplitScreen);
    if (isSplitScreen) {
      // If turning off split screen, default to left
      setFocusedPanel('left');
    }
  };

  const handleGenerateAuth = async () => {
    let payload;
    try {
      payload = JSON.parse(authPayloadStr);
    } catch (err) {
      alert("Invalid JSON in Auth Payload");
      return;
    }

    setAuthLoading(true);
    try {
      const res = await fetchWithTimeout("/__expresslens_auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload }),
      }, DEFAULT_REQUEST_TIMEOUT_MS);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setJwtToken(data.token);
      } else {
        alert("Failed to generate token: " + (data?.error || `HTTP ${res.status}`));
      }
    } catch (err) {
      alert("Error: " + formatFetchError(err, DEFAULT_REQUEST_TIMEOUT_MS));
    } finally {
      setAuthLoading(false);
    }
  };

  return (
    <SavedRequestsProvider onOpenRequest={handleOpenSavedRequest}>{(openSavedRequests, savedCount) => (
    <ChangeReportProvider jwtToken={jwtToken}>{(openChangeReport) => (
    <div className="flex h-screen bg-[#0f1115] text-[#f3f4f6] overflow-hidden">
      <Sidebar
        routes={routes}
        selected={focusedPanel === 'left' ? leftRoute : rightRoute}
        onSelect={handleSelectRoute}
        routeCount={routes.length}
        routesLoading={routesLoading}
        routesLoaded={routesLoaded}
        fetchError={fetchError}
        onRetryRoutes={fetchRoutes}
        onOpenChangeReport={openChangeReport}
        onOpenSavedRequests={openSavedRequests}
        savedCount={savedCount}
        diagnostics={diagnostics}
        onOpenGuide={() => setShowGuide(true)}
      />
      {showGuide && (
        <Guide
          panel={focusedPanel === "left" ? "Left" : "Right"}
          exampleRoute={!isSplitScreen && !leftRoute && !leftSaved && routes.find(route =>
            route.method === "GET" && /^\/[\w/-]+$/.test(route.path)
          )}
          onSelect={handleSelectRoute}
          onClose={dismissGuide}
        />
      )}

      <div className="flex flex-col flex-1 min-w-0">
        {/* Top Header for Auth & Split Screen Toggle */}
        <header className="min-h-[3.25rem] border-b border-[#252b36] bg-[#161920] flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2">
          {/* Left Side: Auth Widget */}
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <label htmlFor="jwt-payload-input" className="text-xs font-semibold text-[#c9d1dc]">
                JWT payload
              </label>
              <input
                id="jwt-payload-input"
                type="text"
                value={authPayloadStr}
                onChange={(e) => setAuthPayloadStr(e.target.value)}
                placeholder='{"id":"123"}'
                className="w-52 sm:w-60 bg-[#0c0e12] text-xs text-[#f3f4f6] font-mono px-2.5 py-1.5 rounded-md outline-none border border-[#2d3544] focus:border-[#3b82f6] placeholder-[#6b7688]"
              />
              <button
                type="button"
                onClick={handleGenerateAuth}
                disabled={authLoading}
                className="bg-[#1e232d] hover:bg-[#272e3b] text-[#f3f4f6] border border-[#364050] px-3 py-1.5 rounded-md text-xs font-medium transition-colors disabled:opacity-50"
                title="Sign a synthetic JWT using your backend's jwtSecret and attach it to subsequent requests."
              >
                {authLoading ? "Signing…" : "Generate token"}
              </button>
            </div>
            {jwtToken && (
              <span className="text-xs font-medium text-emerald-200 bg-emerald-500/15 px-2.5 py-1 rounded-md border border-emerald-400/30">
                Token active
              </span>
            )}
          </div>

          {/* Right Side: Split Toggle */}
          <button
            type="button"
            onClick={toggleSplitScreen}
            aria-pressed={isSplitScreen}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
              isSplitScreen
                ? "bg-[#3b82f6] text-white border-[#3b82f6]"
                : "bg-[#1e232d] text-[#e5e7eb] border-[#364050] hover:bg-[#272e3b]"
            }`}
          >
            {isSplitScreen ? "Single view" : "Split view"}
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {["left", "right"].map((side) => {
            const focused = focusedPanel === side;
            const panelName = side === "left" ? "Left panel" : "Right panel";
            const focus = () => setFocusedPanel(side);
            return (
              <section key={side} aria-label={panelName}
                onFocusCapture={focus}
                className={`relative isolate min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${
                  side === "right" && !isSplitScreen ? "hidden" : "flex"
                } ${side === "right" ? "border-t border-[#252b36] lg:border-l lg:border-t-0" : ""}`}>
                {isSplitScreen && (
                  <button type="button" aria-pressed={focused} onClick={focus}
                    className={`border-b border-[#252b36] px-4 py-1.5 text-left text-xs font-semibold transition-colors ${
                      focused ? "bg-blue-500/15 text-blue-200 border-l-2 border-l-[#3b82f6]" : "bg-[#161920] text-[#b0bac9] hover:text-white"
                    }`}>
                    {panelName}{focused ? " · Active" : ""}
                  </button>
                )}
                <PanelContainer
                  welcome={welcome && !isSplitScreen && side === "left"}
                  onOpenGuide={() => setShowGuide(true)}
                  onDismissGuide={dismissGuide}
                  recordDiagnostic={diagnostics.record}
                  routes={routes}
                  route={side === "left" ? leftRoute : rightRoute}
                  savedTicket={side === "left" ? leftSaved : rightSaved}
                  onUpdateRoutes={fetchRoutes}
                  analyticsMap={analyticsMap}
                  onUpdateAnalytics={fetchAnalytics}
                  isFocused={focused}
                  onClickFocus={focus}
                  jwtToken={jwtToken}
                />
              </section>
            );
          })}
        </div>
      </div>
    </div>
    )}</ChangeReportProvider>
    )}</SavedRequestsProvider>
  );
}
