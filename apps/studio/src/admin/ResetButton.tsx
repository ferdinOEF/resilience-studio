/** "Reset to baseline": puts the shared workspace back to what ships with the studio, after a plain warning. */
import { useState } from "react";
import { api, errorMessage } from "../api";

export function ResetButton() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reset = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/workspace/reset", { method: "POST", json: { confirm: "reset" } });
      window.location.assign("/admin/registry");
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn btn-sm" onClick={() => setOpen(true)}>Reset to baseline</button>
      {open ? (
        <div className="dialog-back" onClick={() => !busy && setOpen(false)} onKeyDown={(e) => e.key === "Escape" && !busy && setOpen(false)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="reset-title" onClick={(e) => e.stopPropagation()}>
            <h2 id="reset-title" className="adm-title">Reset everything to the baseline?</h2>
            <p>This removes every change made in this workspace, by anyone: registry values, reviews, saved comparisons and extra runs. It cannot be undone.</p>
            {error ? <div className="notice notice-error">{error}</div> : null}
            <div className="form-actions">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void reset()}>{busy ? "Resetting" : "Reset to baseline"}</button>
              <button type="button" className="btn" disabled={busy} onClick={() => setOpen(false)} autoFocus>Keep the changes</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
