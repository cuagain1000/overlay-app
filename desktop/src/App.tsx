import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";

// Matches Status in src-tauri/src/session.rs.
type Status =
  | { state: "ready"; used: number; seats: number }
  | { state: "needsKey"; message: string | null }
  | { state: "problem"; message: string };

function App() {
  const [status, setStatus] = useState<Status | null>(null); // null while waiting
  const [key, setKey] = useState("");

  function ask(command: "status" | "activate" | "deactivate", args?: { key: string }) {
    setStatus(null);
    invoke<Status>(command, args).then(
      (next) => {
        if (next.state === "ready") setKey(""); // so removing the computer doesn't show it again
        setStatus(next);
      },
      (err) => setStatus({ state: "problem", message: String(err) })
    );
  }
  useEffect(() => ask("status"), []);

  if (!status) return <main>One moment…</main>;

  if (status.state === "ready") {
    return (
      <main>
        <h1>This computer is activated</h1>
        <p>
          {status.used} of {status.seats} computers used on this licence.
        </p>
        <p className="hint">You can close this window. The app stays in the {trayName}.</p>
        <button className="quiet" onClick={() => ask("deactivate")}>
          Remove this computer
        </button>
      </main>
    );
  }

  if (status.state === "problem") {
    return (
      <main>
        <h1>Something went wrong</h1>
        <p role="alert">{status.message}</p>
        <button onClick={() => ask("status")}>Try again</button>
        <button className="quiet" onClick={() => setStatus({ state: "needsKey", message: null })}>
          Enter a licence key
        </button>
      </main>
    );
  }

  return (
    <main>
      <h1>Activate this computer</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask("activate", { key });
        }}
      >
        <label htmlFor="key">Licence key</label>
        <input id="key" value={key} onChange={(e) => setKey(e.target.value)} autoFocus spellCheck={false} autoComplete="off" />
        {status.message && <p role="alert">{status.message}</p>}
        <button disabled={!key.trim()}>Activate</button>
      </form>
    </main>
  );
}

const trayName = navigator.userAgent.includes("Mac") ? "menu bar" : "system tray";

export default App;
