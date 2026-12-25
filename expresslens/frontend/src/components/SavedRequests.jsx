import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  deleteRequestEntry,
  loadSavedRequests,
  saveRequestEntry,
} from "../saved-requests.mjs";

const SavedRequestsContext = createContext(null);

export function useSavedRequests() {
  return useContext(SavedRequestsContext);
}

export function SaveRequestControl({ buildDraft, editingEntry, onSaved, onClearEditing }) {
  const ctx = useSavedRequests();
  const [name, setName] = useState(editingEntry?.name || "");
  const [statusMsg, setStatusMsg] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const lastSavedIdRef = useRef(null);

  useEffect(() => {
    if (editingEntry?.id && editingEntry.id === lastSavedIdRef.current) {
      lastSavedIdRef.current = null;
      return;
    }
    setName(editingEntry?.name || "");
    setStatusMsg(null);
    setErrorMsg(null);
  }, [editingEntry?.id, editingEntry?.name]);

  if (!ctx) return null;

  function doSave(updateExisting) {
    setErrorMsg(null);
    setStatusMsg(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setErrorMsg("Enter a name for this saved request.");
      return;
    }
    const built = buildDraft();
    if (!built.ok) {
      setErrorMsg(built.error);
      return;
    }
    const draft = {
      ...built.draft,
      id: updateExisting && editingEntry?.id ? editingEntry.id : undefined,
      name: trimmedName,
    };
    const res = ctx.save(draft);
    if (!res.ok) {
      setErrorMsg(res.error);
      return;
    }
    lastSavedIdRef.current = res.entry.id;
    setStatusMsg(updateExisting && editingEntry?.id ? `Updated "${res.entry.name}".` : `Saved "${res.entry.name}".`);
    if (onSaved) onSaved(res.entry);
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-[#2d3544] bg-[#161920] px-3.5 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          id="save-request-name-input"
          aria-label="Saved request name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (errorMsg) setErrorMsg(null);
          }}
          placeholder="Name this request…"
          className="flex-1 min-w-[10rem] rounded-md border border-[#2d3544] bg-[#0c0e12] px-3 py-1.5 text-[13px] text-[#f3f4f6] placeholder-[#7d889a] focus:outline-none focus:border-[#3b82f6]"
        />
        <button
          type="button"
          id="save-request-btn"
          onClick={() => doSave(Boolean(editingEntry?.id))}
          className="rounded-md border border-[#364050] bg-[#1e232d] px-3 py-1.5 text-[12.5px] font-medium text-[#f3f4f6] hover:bg-[#272e3b]"
        >
          {editingEntry?.id ? "Update saved" : "Save request"}
        </button>
        {editingEntry?.id && (
          <>
            <button
              type="button"
              onClick={() => doSave(false)}
              className="rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              Save copy
            </button>
            <button
              type="button"
              onClick={() => {
                setName("");
                if (onClearEditing) onClearEditing();
              }}
              className="text-zinc-500 hover:text-zinc-300"
            >
              Cancel edit
            </button>
          </>
        )}
      </div>
      {errorMsg && (
        <div role="alert" id="save-request-error" className="text-red-300">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="text-emerald-300">
          {statusMsg}
        </div>
      )}
    </div>
  );
}

export function SavedRequestsProvider({ onOpenRequest, children }) {
  const [{ items, warning }, setState] = useState(() => loadSavedRequests());
  const [dialogError, setDialogError] = useState(null);
  const dialog = useRef(null);

  function save(draft) {
    try {
      const result = saveRequestEntry(items, draft);
      if (result.ok) {
        setState({ items: result.items, warning: null });
      }
      return result;
    } catch (err) {
      return { ok: false, error: err?.message || "Could not save request." };
    }
  }

  function remove(id) {
    setDialogError(null);
    try {
      const next = deleteRequestEntry(items, id);
      setState((prev) => ({ ...prev, items: next }));
    } catch (err) {
      setDialogError(err?.message || "Could not delete saved request.");
    }
  }

  function openDialog() {
    setState(loadSavedRequests());
    setDialogError(null);
    dialog.current?.showModal();
  }

  const value = { items, warning, save, remove, openDialog };

  return (
    <SavedRequestsContext.Provider value={value}>
      {children(openDialog, items.length)}
      <dialog
        ref={dialog}
        aria-labelledby="saved-requests-title"
        className="m-auto w-[min(42rem,95vw)] max-h-[85vh] overflow-auto rounded-xl border border-[#364050] bg-[#161920] p-5 text-[#f3f4f6]"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 id="saved-requests-title" className="font-semibold text-sm">
            Saved Requests ({items.length})
          </h2>
          <form method="dialog">
            <button className="rounded border border-zinc-700 px-3 py-1 text-xs hover:bg-zinc-800">
              Close
            </button>
          </form>
        </div>
        <p className="mt-2 text-xs text-zinc-400">
          Stored locally for this browser origin. Opening a saved request restores the editor and never sends automatically.
        </p>

        {warning && (
          <div
            role="alert"
            id="saved-requests-warning"
            className="mt-3 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200"
          >
            {warning}
          </div>
        )}
        {dialogError && (
          <div role="alert" className="mt-3 rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
            {dialogError}
          </div>
        )}

        {items.length === 0 ? (
          <div className="mt-4 rounded border border-zinc-800 bg-zinc-900/30 p-4 text-xs text-zinc-500 text-center">
            No saved requests yet.
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {items.map((entry) => (
              <li
                key={entry.id}
                data-saved-id={entry.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-1.5 py-0.5 rounded border font-mono text-[10px] font-semibold ${
                        entry.kind === "graphql"
                          ? "bg-blue-500/10 text-blue-300 border-blue-500/25"
                          : "bg-[#232328] text-zinc-200 border-[#35353c]"
                      }`}
                    >
                      {entry.kind === "graphql" ? "GQL" : entry.method}
                    </span>
                    <span className="font-semibold text-zinc-100 truncate">{entry.name}</span>
                  </div>
                  <div className="font-mono text-[11px] text-zinc-400 truncate">
                    {entry.kind === "graphql" ? entry.endpoint : `${entry.path}${entry.query || ""}`}
                  </div>
                  {entry.checks?.length > 0 && (
                    <div className="text-[10px] text-zinc-500">
                      {entry.checks.length} response check{entry.checks.length === 1 ? "" : "s"}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      dialog.current?.close();
                      onOpenRequest(entry);
                    }}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-100 hover:bg-zinc-800"
                  >
                    Open
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(entry.id)}
                    className="rounded border border-red-500/30 px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/10"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </SavedRequestsContext.Provider>
  );
}
