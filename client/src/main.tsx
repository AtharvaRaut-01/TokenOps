import { useState, useEffect, useCallback, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { api, ApiError, errorMessage, type Session, type Project } from "./api";
import "./style.css";

function SignIn({
  onSession,
  message,
}: {
  onSession: (session: Session) => void;
  message: string;
}) {
  const [isRegister, setRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const session = await api<Session>(
        isRegister ? "/auth/register" : "/auth/login",
        { method: "POST", body: { email, password } },
      );
      onSession(session);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-layout">
      <section className="auth-intro">
        <h1>Understand your AI spend.</h1>
        <p>
          Organize your applications into projects and track the cost of model
          usage.
        </p>
      </section>
      <section className="panel auth-panel">
        <h2>{isRegister ? "Create an account" : "Sign in"}</h2>
        <p aria-live="polite" className="subtle">
          {message ||
            (isRegister
              ? "Create a private workspace for your projects."
              : "Access your TokenOps workspace.")}
        </p>
        <form onSubmit={submit}>
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            maxLength={254}
            placeholder="you@example.com"
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={isRegister ? "new-password" : "current-password"}
            required
          />
          {isRegister && <small>10–72 UTF-8 bytes</small>}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary wide" disabled={busy}>
            {busy ? "Please wait…" : isRegister ? "Create account" : "Sign in"}
          </button>
        </form>
        <button
          className="link"
          type="button"
          disabled={busy}
          onClick={() => {
            setRegister((v) => !v);
            setPassword("");
            setError("");
          }}
        >
          {isRegister
            ? "Already registered? Sign in"
            : "New to TokenOps? Create an account"}
        </button>
      </section>
    </div>
  );
}

function Projects({
  session,
  onExpired,
}: {
  session: Session;
  onExpired: () => void;
}) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [selected, setSelected] = useState("");
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renamedName, setRenamedName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const handleError = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError && err.status === 401) onExpired();
      else setError(errorMessage(err));
    },
    [onExpired],
  );
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    api<Project[]>("/projects", {
      token: session.accessToken,
      signal: controller.signal,
    })
      .then((rows) => {
        if (controller.signal.aborted) return;
        setProjects(rows);
        setSelected((current) =>
          rows.some((row) => row.id === current)
            ? current
            : (rows[0]?.id ?? ""),
        );
      })
      .catch((err) => {
        if (!controller.signal.aborted) handleError(err);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [session.accessToken, reload, handleError]);
  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const project = await api<Project>("/projects", {
        method: "POST",
        token: session.accessToken,
        body: { name },
      });
      setProjects((rows) => [project, ...rows]);
      setSelected(project.id);
      setName("");
      setRenaming(false);
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }
  async function rename(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const project = await api<Project>("/projects/" + selected, {
        method: "PATCH",
        token: session.accessToken,
        body: { name: renamedName },
      });
      setProjects((rows) =>
        rows.map((row) => (row.id === project.id ? project : row)),
      );
      setRenaming(false);
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }
  const current = projects.find((row) => row.id === selected);
  return (
    <div className="workspace">
      <aside className="panel projects-nav">
        <h2>Projects</h2>
        {loading ? (
          <p className="subtle">Loading projects…</p>
        ) : projects.length === 0 ? (
          <p className="subtle">No projects yet</p>
        ) : (
          <ul>
            {projects.map((row) => (
              <li key={row.id}>
                <button
                  aria-current={selected === row.id ? "true" : undefined}
                  disabled={busy}
                  className="project-button"
                  onClick={() => {
                    setSelected(row.id);
                    setRenaming(false);
                    setError("");
                  }}
                >
                  <span className="project-icon">
                    {row.name.slice(0, 1).toUpperCase()}
                  </span>
                  {row.name}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={create} className="create-form">
          <label htmlFor="new-project">New project</label>
          <input
            id="new-project"
            placeholder="e.g. CompanyOS AI"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={60}
          />
          <button className="primary wide" disabled={busy || loading}>
            Create project
          </button>
        </form>
      </aside>
      <section className="panel project-detail">
        {error && (
          <div className="error" role="alert">
            {error}{" "}
            <button
              className="link"
              onClick={() => setReload((n) => n + 1)}
              disabled={busy || loading}
            >
              Refresh projects
            </button>
          </div>
        )}
        {current ? (
          <>
            <div className="title-row">
              <div>
                <p className="subtle">Selected project</p>
                <h1>{current.name}</h1>
              </div>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setRenamedName(current.name);
                  setRenaming(true);
                }}
              >
                Rename
              </button>
            </div>
            {renaming && (
              <form className="rename-form" onSubmit={rename}>
                <label htmlFor="rename-project">Project name</label>
                <input
                  id="rename-project"
                  value={renamedName}
                  onChange={(e) => setRenamedName(e.target.value)}
                  required
                  maxLength={60}
                />
                <div className="button-row">
                  <button className="primary" disabled={busy}>
                    Save name
                  </button>
                  <button
                    className="secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => setRenaming(false)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
            <dl>
              <dt>Project ID</dt>
              <dd>
                <code>{current.id}</code>
              </dd>
              <dt>Created</dt>
              <dd>{new Date(current.createdAt).toLocaleString()}</dd>
            </dl>
            <p className="subtle">
              Usage logging and analytics will be added in the next development
              phases.
            </p>
          </>
        ) : (
          <>
            <h1>
              {loading ? "Loading workspace…" : "Create your first project"}
            </h1>
            <p className="subtle">
              Each project represents an AI application. Your projects are
              visible only to your account.
            </p>
          </>
        )}
      </section>
    </div>
  );
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState("Checking");
  const [message, setMessage] = useState("");
  const onExpired = useCallback(() => {
    setSession(null);
    setMessage("Your session expired. Sign in again.");
  }, []);
  useEffect(() => {
    if (!session) return;
    const timeout = setTimeout(
      onExpired,
      Math.max(0, Date.parse(session.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [session, onExpired]);
  async function check() {
    setStatus("Checking");
    try {
      const data = await api<{ api: string; database: string }>("/health");
      setStatus(data.database === "connected" ? "Ready" : "Unavailable");
    } catch {
      setStatus("Unavailable");
    }
  }
  useEffect(() => {
    void check();
  }, []);
  return (
    <>
      <header>
        <a className="brand" href={window.location.pathname}>
          Token<span>Ops</span>
        </a>
        <div className="session-actions">
          <button
            className="health"
            data-state={status}
            disabled={status === "Checking"}
            onClick={check}
          >
            <span className="status-dot" />
            {status === "Ready"
              ? "Database ready"
              : status === "Checking"
                ? "Checking database"
                : "Database unavailable"}
          </button>
          {session && (
            <>
              <span className="email">{session.user.email}</span>
              <button
                className="secondary"
                onClick={() => {
                  setSession(null);
                  setMessage("Signed out.");
                }}
              >
                Sign out
              </button>
            </>
          )}
        </div>
      </header>
      <main>
        {session ? (
          <Projects
            key={session.user.id}
            session={session}
            onExpired={onExpired}
          />
        ) : (
          <SignIn
            onSession={(s) => {
              setSession(s);
              setMessage("");
            }}
            message={message}
          />
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
