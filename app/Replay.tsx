"use client";
import { useMemo, useState } from "react";
import { Chess } from "chess.js";
export default function Replay() {
  const [games, setGames] = useState<string[][]>([]),
    [index, setIndex] = useState(0),
    [ply, setPly] = useState(0),
    [error, setError] = useState("");
  const moves = games[index];
  const squares = useMemo(() => {
    const b = new Chess();
    for (const m of (moves ?? []).slice(0, ply)) b.move(m);
    return b.board().flat();
  }, [moves, ply]);
  async function open(file?: File) {
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw new Error();
      const records = (await file.text())
        .trim()
        .split(/(?=^\[Event\s)/m)
        .filter((s) => s.trim());
      if (!records.length) throw new Error();
      const parsed = records.map((s) => {
        const b = new Chess();
        b.loadPgn(s);
        return b.history();
      });
      setGames(parsed);
      setIndex(0);
      setPly(0);
      setError("");
    } catch {
      setError("Choose a valid PGN file up to 1 MB.");
    }
  }
  return (
    <div className="spacer formstack">
      <h2>Match replay</h2>
      <p>
        Both players received a PGN copy. Open yours here to replay it on this
        device.
      </p>
      <label>
        Open emailed replay
        <input
          type="file"
          accept=".pgn,application/x-chess-pgn,text/plain"
          onChange={(e) => void open(e.target.files?.[0])}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {moves && (
        <>
          {games.length > 1 && (
            <label>
              Game
              <select
                value={index}
                onChange={(e) => {
                  setIndex(+e.target.value);
                  setPly(0);
                }}
              >
                {games.map((_, i) => (
                  <option key={i} value={i}>
                    {i === 0 ? "Rapid game" : "Tiebreak"}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="boardgrid" aria-label="Replay position">
            {squares.map((p, i) => (
              <div
                key={i}
                className={
                  "sq " + ((i + Math.floor(i / 8)) % 2 ? "dark" : "light")
                }
              >
                {p && (
                  <img
                    alt={
                      (p.color === "w" ? "White " : "Black ") +
                      {
                        k: "king",
                        q: "queen",
                        p: "pawn",
                        r: "rook",
                        n: "knight",
                        b: "bishop",
                      }[p.type]
                    }
                    src={"/pieces/" + p.color + p.type.toUpperCase() + ".svg"}
                  />
                )}
              </div>
            ))}
          </div>
          <div className="chips">
            <button
              className="secondary"
              disabled={ply === 0}
              onClick={() => setPly(ply - 1)}
            >
              Previous
            </button>
            <span aria-live="polite">
              {ply ? moves[ply - 1] : "Starting position"} · {ply}/
              {moves.length}
            </span>
            <button
              className="secondary"
              disabled={ply === moves.length}
              onClick={() => setPly(ply + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </div>
  );
}
