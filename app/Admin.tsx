"use client";
import { useCallback, useEffect, useState } from "react";
import { api, message, type AdminData } from "./client";
export default function Admin({
  openBoard,
}: {
  openBoard: (id: string) => void;
}) {
  const [state, setState] = useState<AdminData | null>(null),
    [email, setEmail] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notes, setNotes] = useState<Record<string, string>>({});
  const load = useCallback(
    async () => setState(await api<AdminData>("admin")),
    [],
  );
  useEffect(() => {
    load().catch((e) => setError(message(e)));
  }, [load]);
  async function change(path: string, body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    try {
      await api("admin/" + path, body);
      await load();
      setEmail("");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="pagehead">
        <div>
          <p className="eyebrow">SPORTS SECRETARY</p>
          <h1>Organizer desk</h1>
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="twocol">
        <section className="panel spacer">
          <h2>Approved email addresses</h2>
          <p>Admit individual guests outside the three college domains.</p>
          <form
            className="formstack"
            onSubmit={(e) => {
              e.preventDefault();
              void change("guest", { email });
            }}
          >
            <label>
              Guest email
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <button className="primary" disabled={busy}>
              Approve address
            </button>
          </form>
          {state?.guests.map((e) => (
            <div className="adminrow" key={e}>
              <span>{e}</span>
              <button
                className="textbtn"
                disabled={busy}
                onClick={() => change("guest", { email: e, remove: true })}
              >
                Remove
              </button>
            </div>
          ))}
        </section>
        <section className="panel spacer">
          <h2>Tournament operations</h2>
          <p>
            Email sender ·{" "}
            {state
              ? state.mailReady
                ? "Connected"
                : "Awaiting configuration"
              : "Loading"}
          </p>
          <p>Queued emails · {state?.queued ?? "…"}</p>
          {!!state?.failedReplays && (
            <div className="inlinebox">
              <p>
                {state.failedReplays} replay deliveries failed. The moves are
                being retained.
              </p>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => change("retry-replays", {})}
              >
                Retry failed replay deliveries
              </button>
            </div>
          )}
          <button
            className="secondary"
            disabled={busy}
            onClick={() => change("run", {})}
          >
            Process due pairings and emails
          </button>
        </section>
      </div>
      <section className="panel spacer sectiongap">
        <h2>Match reports</h2>
        {state && !state.reports.length && (
          <p>Player reports will appear here.</p>
        )}
        {state?.reports.map((r) => (
          <div className="report" key={r.id}>
            <strong>{r.name}</strong>
            <p>{r.note}</p>
            <button className="textbtn" onClick={() => openBoard(r.game)}>
              Review match
            </button>
            {r.resolution ? (
              <p>Decision · {r.resolution}</p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void change("resolve", { id: r.id, note: notes[r.id] });
                }}
              >
                <label>
                  Decision
                  <input
                    required
                    minLength={4}
                    maxLength={300}
                    value={notes[r.id] ?? ""}
                    onChange={(e) =>
                      setNotes({ ...notes, [r.id]: e.target.value })
                    }
                  />
                </label>
                <button className="secondary" disabled={busy}>
                  Resolve report
                </button>
              </form>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
