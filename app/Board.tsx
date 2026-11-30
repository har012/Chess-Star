"use client";
import Replay from "./Replay";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Chess, type Square } from "chess.js";
import {
  Flag,
  Handshake,
  RotateCcw,
  ShieldCheck,
  Timer,
  CalendarDays,
} from "lucide-react";
import { formatIST, MINUTE, ROUND_LABEL } from "../lib/tournament";
import { api, ApiError, message, type BoardData, type User } from "./client";

const files = "abcdefgh";
const clockText = (ms: number) =>
  Math.floor(Math.max(0, ms) / 60000) +
  ":" +
  String(Math.floor(Math.max(0, ms) / 1000) % 60).padStart(2, "0");
export default function MatchBoard({
  id,
  user,
  onBack,
}: {
  id: string;
  user: User;
  onBack: () => void;
}) {
  const [game, setGame] = useState<BoardData | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [selected, select] = useState<Square | null>(null),
    [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(
      null,
    ),
    [flipped, flip] = useState(false);
  const [stamp, setStamp] = useState(Date.now()),
    offset = useRef(0),
    [tool, setTool] = useState(""),
    [note, setNote] = useState(""),
    [time, setTime] = useState(""),
    [info, setInfo] = useState(""),
    [ruling, setRuling] = useState("white");
  const accept = useCallback((value: BoardData) => {
    setGame((prior) =>
      !prior ||
      value.version > prior.version ||
      (value.version === prior.version && value.now >= prior.now)
        ? value
        : prior,
    );
    offset.current = value.now - Date.now();
  }, []);
  useEffect(() => {
    let live = true,
      running = false;
    async function poll() {
      if (running) return;
      running = true;
      try {
        const value = await api<BoardData>("games/" + id);
        if (live) {
          accept(value);
          setError((previous) =>
            previous === "Connection interrupted. Reconnecting…"
              ? ""
              : previous,
          );
        }
      } catch (e) {
        if (live)
          setError(
            e instanceof ApiError
              ? e.message
              : "Connection interrupted. Reconnecting…",
          );
      } finally {
        running = false;
      }
    }
    void poll();
    const timer = setInterval(poll, 1800),
      clock = setInterval(() => setStamp(Date.now()), 250);
    return () => {
      live = false;
      clearInterval(timer);
      clearInterval(clock);
    };
  }, [id, accept]);
  const chess = useMemo(() => {
    const b = new Chess();
    for (const m of game?.data.moves ?? []) b.move(m);
    return b;
  }, [game?.data.moves.join(" ")]);
  const last = useMemo(() => chess.history({ verbose: true }).at(-1), [chess]);
  const legal = useMemo(
    () => (selected ? chess.moves({ square: selected, verbose: true }) : []),
    [chess, selected],
  );
  const play = async (verb: string, values: Record<string, unknown> = {}) => {
    if (!game || busy) return;
    setBusy(true);
    setError("");
    setInfo("");
    try {
      if (verb === "report" || verb === "ruling") {
        await api(
          verb === "ruling" ? "admin/ruling" : "games/" + id + "/report",
          { ...values, id, version: game.version },
        );
        setInfo(
          verb === "report"
            ? "Your report is with the sports secretary."
            : "The ruling was saved.",
        );
        setNote("");
        accept(await api<BoardData>("games/" + id));
      } else
        accept(
          await api<BoardData>("games/" + id + "/" + verb, {
            ...values,
            version: game.version,
          }),
        );
      select(null);
      setPromotion(null);
      setTool("");
    } catch (e) {
      setError(message(e));
      try {
        accept(await api<BoardData>("games/" + id));
      } catch {}
    } finally {
      setBusy(false);
    }
  };
  if (!game)
    return (
      <section className="panel spacer">
        <button className="textbtn" onClick={onBack}>
          Back to my matches
        </button>
        <h1>Match board</h1>
        <p role="status">{error || "Connecting to your match…"}</p>
      </section>
    );
  const d = game.data,
    mine = user.id === game.white ? "w" : user.id === game.black ? "b" : null,
    reverse = (mine === "b") !== flipped,
    now = stamp + offset.current;
  const running = d.last !== null && !game.result && now >= d.last,
    canMove = running && chess.turn() === mine && !busy;
  const elapsed = running ? Math.max(0, now - d.last!) : 0,
    whiteClock = d.whiteMs - (chess.turn() === "w" ? elapsed : 0),
    blackClock = d.blackMs - (chess.turn() === "b" ? elapsed : 0);
  const result = game.result
    ? game.winner
      ? (game.winner === game.white ? game.whiteName : game.blackName) + " wins"
      : game.result === "draw"
        ? "Game drawn"
        : d.reason
    : running
      ? chess.turn() === mine
        ? "Your move"
        : mine
          ? "Opponent’s move"
          : chess.turn() === "w"
            ? "White to move"
            : "Black to move"
      : d.last !== null
        ? "Starting at the agreed time"
        : "Awaiting check-in";
  const who = (colour: "w" | "b") => (
    <div className="seat">
      <span className={"seatpiece " + colour}>
        {colour === "w" ? "♙" : "♟"}
      </span>
      <strong>{colour === "w" ? game.whiteName : game.blackName}</strong>
      <small>
        {mine === colour ? "You" : colour === "w" ? "White" : "Black"}
      </small>
      <span
        className={
          "clock " + (running && chess.turn() === colour ? "active" : "")
        }
      >
        {clockText(colour === "w" ? whiteClock : blackClock)}
      </span>
    </div>
  );
  function squareClick(square: Square) {
    if (!canMove || promotion) return;
    const move = legal.find((m) => m.to === square);
    if (selected && move) {
      if (move.promotion) setPromotion({ from: selected, to: square });
      else void play("move", { from: selected, to: square });
      return;
    }
    select(
      chess.get(square)?.color === mine && square !== selected ? square : null,
    );
  }
  const grid = Array.from({ length: 64 }, (_, i) => {
    const x = i % 8,
      y = Math.floor(i / 8),
      file = reverse ? 7 - x : x,
      rank = reverse ? y + 1 : 8 - y,
      sq = (files[file] + rank) as Square;
    const piece = chess.get(sq),
      isLegal = legal.some((m) => m.to === sq);
    return (
      <button
        type="button"
        className={
          "sq " +
          ((file + rank) % 2 === 0 ? "light" : "dark") +
          (selected === sq ? " selected" : "") +
          (last && (last.from === sq || last.to === sq) ? " last" : "")
        }
        key={sq}
        aria-label={
          sq +
          (piece
            ? " " +
              (piece.color === "w" ? "white " : "black ") +
              {
                p: "pawn",
                n: "knight",
                b: "bishop",
                r: "rook",
                q: "queen",
                k: "king",
              }[piece.type]
            : " empty")
        }
        onClick={() => squareClick(sq)}
      >
        {x === 0 && <span className="rank">{rank}</span>}
        {y === 7 && <span className="file">{files[file]}</span>}
        {piece && (
          <img
            draggable={false}
            alt=""
            src={"/pieces/" + piece.color + piece.type.toUpperCase() + ".svg"}
          />
        )}
        {isLegal && canMove && (
          <span className={piece ? "capture" : "dotmove"} />
        )}
      </button>
    );
  });
  function form(e: FormEvent) {
    e.preventDefault();
    if (tool === "time")
      void play("propose", { time: Date.parse(time + ":00+05:30") });
    else if (tool === "ruling") void play("ruling", { result: ruling, note });
    else void play("report", { note });
  }
  return (
    <div className="boardpage">
      <button className="textbtn" onClick={onBack}>
        Back to my matches
      </button>
      <div className="pagehead">
        <div>
          <p className="eyebrow">MATCH ROOM</p>
          <h1>{ROUND_LABEL(game.round)}</h1>
        </div>
        <span className="pill">
          <Timer size={15} />
          {d.replay ? "5 + 3 tiebreak" : "10 + 5 rapid"}
        </span>
      </div>
      <div className="boardlayout">
        <section className="boardpanel">
          {d.replayPurgedAt ? (
            <Replay />
          ) : (
            <>
              {who(reverse ? "w" : "b")}
              <div className="boardgrid" aria-label="Chessboard">
                {grid}
              </div>
              {who(reverse ? "b" : "w")}
            </>
          )}
        </section>
        <aside className="panel gameinfo">
          <p className="eyebrow">BOARD STATUS</p>
          <h2 aria-live="polite">{result}</h2>
          {d.reason && <p>{d.reason}</p>}
          {chess.isCheck() && !game.result && (
            <p className="accent">King in check</p>
          )}
          <p className="iconline">
            <CalendarDays size={17} />
            {formatIST(d.scheduled)} IST
          </p>
          {!game.result && d.last === null && mine && (
            <>
              <button
                className="primary"
                disabled={
                  busy ||
                  d.ready.includes(user.id) ||
                  now < d.scheduled - 10 * MINUTE
                }
                onClick={() => play("ready")}
              >
                {d.ready.includes(user.id) ? "Checked in" : "Check in to play"}
              </button>
              <button
                className="secondary"
                onClick={() => setTool(tool === "time" ? "" : "time")}
              >
                Propose a different time
              </button>
              {d.proposal && (
                <p>
                  Proposed for {formatIST(d.proposal.time)} IST.{" "}
                  {d.proposal.by === user.id ? (
                    "Awaiting your opponent."
                  ) : (
                    <button className="textbtn" onClick={() => play("confirm")}>
                      Confirm time
                    </button>
                  )}
                </p>
              )}
            </>
          )}
          {promotion && (
            <div className="inlinebox">
              <strong>Promote pawn to</strong>
              <div className="chips">
                {["q", "r", "b", "n"].map((p, i) => (
                  <button
                    className="secondary"
                    key={p}
                    onClick={() => play("move", { ...promotion, promotion: p })}
                  >
                    {["Queen", "Rook", "Bishop", "Knight"][i]}
                  </button>
                ))}
              </div>
            </div>
          )}
          {running && mine && (
            <div className="chips">
              <button
                className="secondary"
                disabled={busy || d.offer === user.id}
                onClick={() => play("draw")}
              >
                <Handshake size={16} />
                {d.offer === user.id
                  ? "Draw offered"
                  : d.offer
                    ? "Accept draw"
                    : "Offer draw"}
              </button>
              <button className="secondary" onClick={() => setTool("resign")}>
                <Flag size={15} />
                Resign
              </button>
            </div>
          )}
          {tool === "resign" && (
            <div className="inlinebox">
              <strong>Resign this game?</strong>
              <button className="secondary" onClick={() => play("resign")}>
                Confirm resignation
              </button>
              <button className="textbtn" onClick={() => setTool("")}>
                Keep playing
              </button>
            </div>
          )}
          <hr />
          <h3>Move history</h3>
          {d.moves.length ? (
            <ol className="movelist">
              {d.moves
                .filter((_, i) => i % 2 === 0)
                .map((m, i) => (
                  <li key={i}>
                    <span>{i + 1}.</span>
                    <b>{m}</b>
                    <b>{d.moves[2 * i + 1] ?? ""}</b>
                  </li>
                ))}
            </ol>
          ) : (
            <p>
              {d.replayPurgedAt
                ? "The move history was removed after delivery to both players."
                : "Moves appear here as the game is played."}
            </p>
          )}
          {d.rapidMoves && (
            <details>
              <summary>First game moves</summary>
              <p>{d.rapidMoves.join(" ") || "Draw by agreement"}</p>
            </details>
          )}
          {game.awaitingReceipt && (
            <div className="chips">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => play("receipt")}
              >
                I received my replay
              </button>
              <button
                className="textbtn"
                disabled={busy}
                onClick={() => play("resend")}
              >
                Resend my replay
              </button>
            </div>
          )}
          <div className="chips">
            <button className="textbtn" onClick={() => flip(!flipped)}>
              <RotateCcw size={15} />
              Flip board
            </button>
            {mine && (
              <button
                className="textbtn"
                onClick={() => {
                  setNote("");
                  setTool("report");
                }}
              >
                <Flag size={15} />
                Report issue
              </button>
            )}
            {user.admin && (
              <button className="textbtn" onClick={() => setTool("ruling")}>
                <ShieldCheck size={15} />
                Record ruling
              </button>
            )}
          </div>
          {["time", "report", "ruling"].includes(tool) && (
            <form className="inlinebox" onSubmit={form}>
              {tool === "time" ? (
                <label>
                  Proposed start time (IST)
                  <input
                    required
                    type="datetime-local"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                  />
                </label>
              ) : (
                <>
                  {tool === "ruling" && (
                    <label>
                      Match result
                      <select
                        value={ruling}
                        onChange={(e) => setRuling(e.target.value)}
                      >
                        <option value="white">White wins</option>
                        <option value="black">Black wins</option>
                        <option value="draw">Draw</option>
                        <option value="double-forfeit">Double forfeit</option>
                      </select>
                    </label>
                  )}
                  <label>
                    {tool === "ruling"
                      ? "Ruling details"
                      : "Describe the issue"}
                    <textarea
                      required
                      minLength={tool === "ruling" ? 4 : 8}
                      maxLength={tool === "ruling" ? 300 : 600}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </label>
                </>
              )}
              <div className="chips">
                <button className="primary" disabled={busy}>
                  Submit
                </button>
                <button
                  className="textbtn"
                  type="button"
                  onClick={() => setTool("")}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {info && (
            <p className="success" role="status">
              {info}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
