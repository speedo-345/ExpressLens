import { useState, useCallback, useMemo, useEffect } from "react";
import RequestPanel from "./RequestPanel.jsx";

/**
 * Substitutes Express-style URL params (e.g. :id, :userId) with values
 * from the globalContext object.
 */
function substituteParams(routePath, context) {
  if (!routePath || !context || Object.keys(context).length === 0) return routePath;
  return routePath.replace(/:([a-zA-Z_]+)/g, (match, paramName) => {
    // Try exact match first, then common aliases
    if (context[paramName]) return context[paramName];
    // If param is "id" and context has "_id", use that
    if (paramName === 'id' && context['_id']) return context['_id'];
    if (paramName === 'id' && context['id']) return context['id'];
    if (paramName === 'userId' && context['id']) return context['id'];
    if (paramName === 'productId' && context['productId']) return context['productId'];
    return match; // Leave unchanged if no match
  });
}

export default function PanelContainer({ route, onUpdateRoutes, analyticsMap, onUpdateAnalytics, isFocused, onClickFocus, jwtToken, globalContext, setGlobalContext }) {
  const [bodyText, setBodyText] = useState(route?.method === "GET" ? "// GET — no body needed" : "{}");
  const [response, setResponse] = useState(null);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [fuzzLoading, setFuzzLoading] = useState(false);
  const [fuzzReport, setFuzzReport] = useState(null);
  const [fuzzAnalysis, setFuzzAnalysis] = useState(null);
  const [seedLoading, setSeedLoading] = useState(false);
  const [seedReport, setSeedReport] = useState(null);

  // File Upload State
  const [selectedFile, setSelectedFile] = useState(null);

  const [history, setHistory] = useState([]);
  const [activeTab, setActiveTab] = useState("body");
  const [pathOverride, setPathOverride] = useState(null); // null means use auto-resolved

  // Auto-resolve the active path by substituting params from globalContext
  const activePath = useMemo(() => {
    if (pathOverride !== null) return pathOverride;
    return substituteParams(route?.path, globalContext);
  }, [route?.path, globalContext, pathOverride]);

  /**
   * Parse the route handler code to extract what the route expects:
   * - req.body fields (destructured or dot-access)
   * - req.params fields
   * - req.query fields
   */
  function generateSkeleton(r) {
    if (!r || !r.rawCodeString) return '{}';
    const code = r.rawCodeString;

    // Extract req.body fields
    const bodyFields = new Set();
    // Pattern 1: const { field1, field2 } = req.body
    const destructureMatch = code.match(/(?:const|let|var)\s*\{([^}]+)\}\s*=\s*req\.body/);
    if (destructureMatch) {
      destructureMatch[1].split(',').forEach(f => {
        const name = f.trim().split(/\s|:/)[0].trim();
        if (name) bodyFields.add(name);
      });
    }
    // Pattern 2: req.body.fieldName
    const dotMatches = code.matchAll(/req\.body\.([a-zA-Z_]\w*)/g);
    for (const m of dotMatches) bodyFields.add(m[1]);
    // Pattern 3: req.body["fieldName"]
    const bracketMatches = code.matchAll(/req\.body\["([^"]+)"\]/g);
    for (const m of bracketMatches) bodyFields.add(m[1]);

    // Extract req.params fields
    const paramFields = new Set();
    const paramDestructure = code.match(/(?:const|let|var)\s*\{([^}]+)\}\s*=\s*req\.params/);
    if (paramDestructure) {
      paramDestructure[1].split(',').forEach(f => {
        const name = f.trim().split(/\s|:/)[0].trim();
        if (name) paramFields.add(name);
      });
    }
    const paramDot = code.matchAll(/req\.params\.([a-zA-Z_]\w*)/g);
    for (const m of paramDot) paramFields.add(m[1]);

    // Extract req.query fields
    const queryFields = new Set();
    const queryDestructure = code.match(/(?:const|let|var)\s*\{([^}]+)\}\s*=\s*req\.query/);
    if (queryDestructure) {
      queryDestructure[1].split(',').forEach(f => {
        const name = f.trim().split(/\s|:/)[0].trim();
        if (name) queryFields.add(name);
      });
    }
    const queryDot = code.matchAll(/req\.query\.([a-zA-Z_]\w*)/g);
    for (const m of queryDot) queryFields.add(m[1]);

    // Build skeleton
    const lines = [`// ${r.method} ${r.path}`];
    
    if (paramFields.size > 0) {
      lines.push('// ');
      lines.push('// \u26a0\ufe0f URL Params (edit in the URL bar above):');
      for (const p of paramFields) lines.push(`//   :${p} \u2192 provide the ${p} value`);
    }

    if (queryFields.size > 0) {
      lines.push('// ');
      lines.push('// \ud83d\udd0d Query Params (append to URL as ?key=value):');
      for (const q of queryFields) lines.push(`//   ${q}=<value>`);
    }

    if (bodyFields.size > 0) {
      lines.push('// ');
      lines.push('// \ud83d\udce6 Request Body Fields:');
      for (const f of bodyFields) lines.push(`//   ${f}: <value>`);
      lines.push('');
      // Generate a fillable JSON template
      const template = {};
      for (const f of bodyFields) template[f] = '';
      return lines.join('\n') + '\n' + JSON.stringify(template, null, 2);
    }

    if (r.method === 'GET') {
      lines.push('// ');
      lines.push('// No request body needed for GET.');
    } else if (bodyFields.size === 0 && paramFields.size > 0) {
      lines.push('// ');
      lines.push(`// No request body needed \u2014 this route reads from URL params only.`);
    }

    return lines.join('\n');
  }

  // Reset state when route changes
  useEffect(() => {
    if (!route) return;
    setBodyText(generateSkeleton(route));
    setResponse(null);
    setStatus(null);
    setFuzzReport(null);
    setFuzzAnalysis(null);
    setSeedReport(null);
    setActiveTab('body');
    setPathOverride(null);
  }, [route?.id]);

  const handleGenerateAI = useCallback(async () => {
    if (!route) return;
    setAiLoading(true);
    try {
      const res = await fetch("/__expresslens_analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawCodeString: route.rawCodeString,
          routeId: route.id,
          globalContext
        }),
      });
      const data = await res.json();
      if (data.success) {
        setBodyText(JSON.stringify(data.payload, null, 2));
        onUpdateRoutes();
      } else {
        setBodyText(`// AI Error: ${data.error}`);
      }
    } catch {
      setBodyText("// Could not reach AI endpoint.");
    } finally {
      setAiLoading(false);
    }
  }, [route, onUpdateRoutes, globalContext]);

  const handleFuzz = useCallback(async (numPayloads) => {
    if (!route) return;
    setFuzzLoading(true);
    setFuzzReport(null);
    setFuzzAnalysis(null);
    try {
      const res = await fetch("/__expresslens_fuzz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawCodeString: route.rawCodeString,
          routeId: route.id,
          targetPath: route.path,
          method: route.method,
          numPayloads: numPayloads || 3,
          jwtToken
        }),
      });
      const data = await res.json();
      if (data.success) {
        setFuzzReport(data.report);
        setFuzzAnalysis(data.analysis);
      } else {
        alert("Fuzz Error: " + data.error);
      }
    } catch (err) {
      alert("Could not reach Fuzz endpoint: " + err.message);
    } finally {
      setFuzzLoading(false);
    }
  }, [route, jwtToken]);

  const handleSeed = useCallback(async (count) => {
    if (!route) return;
    setSeedLoading(true);
    setSeedReport(null);
    try {
      const res = await fetch("/__expresslens_seed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawCodeString: route.rawCodeString,
          targetPath: route.path,
          method: route.method,
          count,
          jwtToken
        }),
      });
      const data = await res.json();
      if (data.success) {
        setSeedReport(data.report);
        onUpdateRoutes(); // Refresh to see new data in lists
        
        // Context Sniffing from Seed Results
        if (data.report && data.report.length > 0 && setGlobalContext) {
          const newContext = { ...globalContext };
          let updated = false;
          
          const sniff = (obj) => {
            if (!obj || typeof obj !== 'object') return;
            for (const key of Object.keys(obj)) {
              if (['id', '_id', 'userId', 'productId', 'email'].includes(key) && typeof obj[key] === 'string') {
                newContext[key] = obj[key];
                updated = true;
              } else if (typeof obj[key] === 'object') {
                sniff(obj[key]);
              }
            }
          };
          
          // Sniff all successful responses (the last one will overwrite the others, which is fine)
          for (const rep of data.report) {
            if (rep.success && rep.response) {
              sniff(rep.response);
            }
          }
          
          if (updated) {
            setGlobalContext(newContext);
          }
        }
      } else {
        alert("Seed Error: " + data.error);
      }
    } catch (err) {
      alert("Could not reach Seed endpoint: " + err.message);
    } finally {
      setSeedLoading(false);
      setSelectedFile(null); // Reset file when route changes
    }
  }, [route, jwtToken, onUpdateRoutes, globalContext, setGlobalContext]);

  const handleSend = useCallback(async () => {
    if (!route) return;
    setLoading(true);
    setResponse(null);
    setStatus(null);
    const start = Date.now();

    try {
      let reqBody = undefined;
      const reqHeaders = {};
      
      if (jwtToken) {
        reqHeaders["Authorization"] = `Bearer ${jwtToken}`;
      }

      if (route.isFileRoute && selectedFile) {
        reqBody = new FormData();
        // Append the file (using a generic 'file' key, or we could add a UI for the key)
        reqBody.append('file', selectedFile);
        
        // Append other text fields if present
        if (route.method !== "GET" && bodyText) {
          try {
            const parsedBody = JSON.parse(bodyText);
            Object.keys(parsedBody).forEach(k => reqBody.append(k, typeof parsedBody[k] === 'object' ? JSON.stringify(parsedBody[k]) : parsedBody[k]));
          } catch {}
        }
        // NOTE: Do NOT set Content-Type here; fetch will automatically set it to multipart/form-data with the correct boundary.
      } else {
        reqHeaders["Content-Type"] = "application/json";
        if (route.method !== "GET") {
          try { reqBody = JSON.stringify(JSON.parse(bodyText)); } catch { reqBody = "{}"; }
        }
      }

      const res = await fetch(activePath, {
        method: route.method,
        headers: reqHeaders,
        ...(reqBody !== undefined ? { body: reqBody } : {}),
      });

      const elapsed = Date.now() - start;
      const json = await res.json().catch(() => null);
      setStatus(res.status);
      setResponse(json);
      setActiveTab("response");

      // Context Sniffing: If successful, harvest IDs for AI context
      if (res.ok && json && typeof json === 'object') {
        const newContext = { ...globalContext };
        let updated = false;
        
        // Deep sniff for common ID fields
        const sniff = (obj) => {
          if (!obj || typeof obj !== 'object') return;
          for (const key of Object.keys(obj)) {
            if (['id', '_id', 'userId', 'productId', 'email'].includes(key) && typeof obj[key] === 'string') {
              newContext[key] = obj[key];
              updated = true;
            } else if (typeof obj[key] === 'object') {
              sniff(obj[key]);
            }
          }
        };
        sniff(json);
        
        if (updated && setGlobalContext) {
          setGlobalContext(newContext);
        }
      }

      fetch("/__expresslens_ping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routeId: route.id, latencyMs: elapsed }),
      }).then(() => {
        onUpdateAnalytics();
      }).catch(() => {});

      setHistory((prev) => [
        {
          id: Date.now(),
          method: route.method,
          path: route.path,
          status: res.status,
          elapsed,
          time: new Date().toLocaleTimeString(),
        },
        ...prev.slice(0, 19),
      ]);
    } catch (err) {
      setResponse({ error: err.message });
      setStatus(0);
      setActiveTab("response");
    } finally {
      setLoading(false);
    }
  }, [route, bodyText, activePath, globalContext, setGlobalContext, jwtToken, onUpdateAnalytics]);

  const handleFormatJSON = useCallback(() => {
    try {
      setBodyText(JSON.stringify(JSON.parse(bodyText), null, 2));
    } catch {}
  }, [bodyText]);

  if (!route) {
    return (
      <div 
        className={`flex-1 flex flex-col items-center justify-center text-center p-8 transition-colors ${isFocused ? 'bg-zinc-800/20 shadow-[inset_0_0_0_1px_rgba(139,92,246,0.3)]' : ''}`}
        onClick={onClickFocus}
      >
        <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-blue-500/20 to-violet-600/20 border border-blue-500/20 flex items-center justify-center mb-6 shadow-2xl shadow-blue-500/10">
          <span className="text-4xl">🔍</span>
        </div>
        <h1 className="text-xl font-bold text-zinc-200 mb-2 tracking-tight">ExpressLens Panel</h1>
        <p className="text-sm text-zinc-600 max-w-xs leading-relaxed">
          {isFocused ? "Select an endpoint from the sidebar for this panel." : "Click to focus this panel."}
        </p>
      </div>
    );
  }

  const currentLatencyStats = analyticsMap[route.id] ?? null;

  return (
    <div 
      className={`flex-1 flex flex-col min-w-0 transition-colors ${isFocused ? 'shadow-[inset_0_0_0_1px_rgba(139,92,246,0.5)]' : ''}`}
      onClick={onClickFocus}
    >
      <RequestPanel
        selected={route}
        activePath={activePath}
        onPathChange={setPathOverride}
        bodyText={bodyText}
        onBodyChange={setBodyText}
        selectedFile={selectedFile}
        onFileChange={setSelectedFile}
        onSend={handleSend}
        onGenerateAI={handleGenerateAI}
        onFuzz={handleFuzz}
        onFormatJSON={handleFormatJSON}
        loading={loading}
        aiLoading={aiLoading}
        fuzzLoading={fuzzLoading}
        fuzzReport={fuzzReport}
        fuzzAnalysis={fuzzAnalysis}
        onCloseFuzz={() => {
          setFuzzReport(null);
          setFuzzAnalysis(null);
        }}
        onSeed={handleSeed}
        seedLoading={seedLoading}
        seedReport={seedReport}
        onCloseSeed={() => setSeedReport(null)}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        response={response}
        status={status}
        history={history}
        latencyStats={currentLatencyStats}
        isFocused={isFocused}
      />
    </div>
  );
}
