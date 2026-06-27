import { useState, useEffect, useCallback } from "react";
import Sidebar from "./components/Sidebar.jsx";
import PanelContainer from "./components/PanelContainer.jsx";

export default function App() {
  const [routes, setRoutes] = useState([]);
  const [fetchError, setFetchError] = useState(null);
  const [analyticsMap, setAnalyticsMap] = useState({});

  // Split-screen state
  const [isSplitScreen, setIsSplitScreen] = useState(false);
  const [leftRoute, setLeftRoute] = useState(null);
  const [rightRoute, setRightRoute] = useState(null);
  const [focusedPanel, setFocusedPanel] = useState('left'); // 'left' or 'right'

  // Auth state
  const [jwtToken, setJwtToken] = useState(null);
  const [authPayloadStr, setAuthPayloadStr] = useState('{"id":"usr_001","role":"admin"}');
  const [authLoading, setAuthLoading] = useState(false);

  // Global Context state (for AI contextual payload generation)
  const [globalContext, setGlobalContext] = useState({});

  const fetchRoutes = useCallback(() => {
    fetch("/__expresslens_routes")
      .then((r) => r.json())
      .then((data) => {
        if (data.success) setRoutes(data.routes);
      })
      .catch(() => setFetchError("Could not connect to the server."));
  }, []);

  const fetchAnalytics = useCallback(() => {
    fetch("/__expresslens_analytics")
      .then((r) => r.json())
      .then((data) => {
        if (data.success) setAnalyticsMap(data.stats);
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
    } else {
      setRightRoute(route);
    }
  }, [focusedPanel]);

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
      const res = await fetch("/__expresslens_auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload }),
      });
      const data = await res.json();
      if (data.success) {
        setJwtToken(data.token);
      } else {
        alert("Failed to generate token: " + data.error);
      }
    } catch (err) {
      alert("Error: " + err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  return (
    <div className="flex h-screen bg-[#0d0d0f] text-zinc-100 font-mono overflow-hidden">
      <Sidebar
        routes={routes}
        selected={focusedPanel === 'left' ? leftRoute : rightRoute}
        onSelect={handleSelectRoute}
        routeCount={routes.length}
        fetchError={fetchError}
      />

      <div className="flex flex-col flex-1 min-w-0">
        {/* Top Header for Auth & Split Screen Toggle */}
        <div className="h-14 border-b border-zinc-800 bg-zinc-900/50 flex items-center justify-between px-4">
          {/* Left Side: Auth Widget */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 bg-zinc-800/50 px-3 py-1.5 rounded-lg border border-zinc-800 group relative">
              <span className="text-[10px] text-zinc-400 font-bold uppercase mr-1">JWT Payload:</span>
              <input 
                type="text" 
                value={authPayloadStr}
                onChange={(e) => setAuthPayloadStr(e.target.value)}
                placeholder='{"id":"123"}'
                className="w-56 bg-[#0a0a0c] text-[10px] text-emerald-300 font-mono px-2 py-0.5 rounded outline-none border border-zinc-700 focus:border-emerald-500 placeholder-zinc-600"
              />
              <button
                onClick={handleGenerateAuth}
                disabled={authLoading}
                className="bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 px-2 py-1 rounded text-xs font-bold transition-colors ml-1 disabled:opacity-50"
                title="Generates a valid JWT with this payload using your backend's jwtSecret and automatically injects it into all future requests."
              >
                {authLoading ? "..." : "🔑 Generate Token"}
              </button>
            </div>
            {jwtToken && (
              <div className="text-[10px] font-bold text-emerald-400 bg-emerald-400/10 px-2 py-1 rounded border border-emerald-400/20">
                ✓ Token Active
              </div>
            )}
          </div>

          {/* Right Side: Split Toggle */}
          <button 
            onClick={toggleSplitScreen}
            className={`px-3 py-1.5 rounded text-xs font-bold transition-colors ${
              isSplitScreen 
                ? 'bg-violet-600/20 text-violet-400 border border-violet-500/30' 
                : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'
            }`}
          >
            {isSplitScreen ? '⏹ Single View' : '⏸ Split View'}
          </button>
        </div>

        <div className="flex flex-1 overflow-hidden">
          <PanelContainer
            route={leftRoute}
            onUpdateRoutes={fetchRoutes}
            analyticsMap={analyticsMap}
            onUpdateAnalytics={fetchAnalytics}
            isFocused={focusedPanel === 'left'}
            onClickFocus={() => setFocusedPanel('left')}
            jwtToken={jwtToken}
            globalContext={globalContext}
            setGlobalContext={setGlobalContext}
          />
          
          {isSplitScreen && (
            <>
              <div className="w-px bg-zinc-800 shrink-0" />
              <PanelContainer
                route={rightRoute}
                onUpdateRoutes={fetchRoutes}
                analyticsMap={analyticsMap}
                onUpdateAnalytics={fetchAnalytics}
                isFocused={focusedPanel === 'right'}
                onClickFocus={() => setFocusedPanel('right')}
                jwtToken={jwtToken}
                globalContext={globalContext}
                setGlobalContext={setGlobalContext}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
