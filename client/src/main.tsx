import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
type Status = "Checking" | "Ready" | "Unavailable" | "Unknown";
function Setup() {
  const [api, setApi] = useState<Status>("Checking");
  const [db, setDb] = useState<Status>("Checking");
  async function check() {
    setApi("Checking");
    setDb("Checking");
    try {
      const response = await fetch("/api/v1/health", {
        signal: AbortSignal.timeout(5000),
      });
      const { data } = await response.json();
      if (data?.api !== "online") throw new Error();
      setApi("Ready");
      setDb(data.database === "connected" ? "Ready" : "Unavailable");
    } catch {
      setApi("Unavailable");
      setDb("Unknown");
    }
  }
  useEffect(() => {
    void check();
  }, []);
  return (
    <main>
      <strong>TokenOps</strong>
      <h1>Local setup</h1>
      <section aria-live="polite">
        {[
          ["React client", "Ready"],
          ["Express API", api],
          ["MongoDB", db],
        ].map(([name, state]) => (
          <div key={name}>
            {name}
            <b data-state={state}>{state}</b>
          </div>
        ))}
      </section>
      {db === "Unavailable" && (
        <p>
          Start MongoDB or check MONGODB_URI in server/.env. The API retries
          every five seconds.
        </p>
      )}
      {api === "Unavailable" && (
        <p>Check that the API is running on port 4000.</p>
      )}
      <button disabled={api === "Checking"} onClick={check}>
        Check again
      </button>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Setup />);
