import { Chess, type Color, type Square } from "chess.js";
import { MINUTE, type Result, type Summary } from "../tournament";
import { reject } from "./access";

export type GameState = {
  replayPurgedAt?: number;
  start: number;
  end: number;
  scheduled: number;
  proposal: { by: string; time: number } | null;
  ready: string[];
  moves: string[];
  rapidMoves: string[] | null;
  replay: boolean;
  seed: string | null;
  whiteMs: number;
  blackMs: number;
  last: number | null;
  offer: string | null;
  reason: string;
  stamp: string;
};
export type Game = Summary & { data: GameState; version: number };
export type StoredGame = Omit<Game, "data"> & { data: string };
export const decodeGame = (g: StoredGame): Game => ({
  ...g,
  data: JSON.parse(g.data) as GameState,
});
export function initial(
  start: number,
  end: number,
  scheduled: number,
  seed: string | null = null,
): GameState {
  return {
    start,
    end,
    scheduled,
    proposal: null,
    ready: [],
    moves: [],
    rapidMoves: null,
    replay: false,
    seed,
    whiteMs: 10 * MINUTE,
    blackMs: 10 * MINUTE,
    last: null,
    offer: null,
    reason: "",
    stamp: crypto.randomUUID(),
  };
}
export function position(g: Game) {
  const board = new Chess();
  for (const move of g.data.moves) board.move(move);
  return board;
}
export function clocks(g: Game, now: number) {
  const d = g.data,
    delta = !g.result && d.last !== null ? Math.max(0, now - d.last) : 0,
    whiteTurn = d.moves.length % 2 === 0;
  return {
    white: Math.max(0, d.whiteMs - (whiteTurn ? delta : 0)),
    black: Math.max(0, d.blackMs - (whiteTurn ? 0 : delta)),
  };
}
function finish(
  g: Game,
  result: Result,
  reason: string,
  now: number,
  allowReplay = true,
) {
  const d = g.data,
    remaining = clocks(g, now);
  if (result === "draw" && g.round >= 6) {
    if (!d.replay && allowReplay && now < d.end) {
      [g.white, g.black] = [g.black, g.white];
      d.replay = true;
      d.rapidMoves = [...d.moves];
      d.moves = [];
      d.whiteMs = d.blackMs = 5 * MINUTE;
      d.last = now;
      d.offer = null;
      d.reason = reason + " · 5+3 replay, colours reversed";
      return;
    }
    g.winner = d.seed;
    d.reason = reason + " · higher Swiss seed advances";
  } else {
    g.winner =
      result === "white" || result === "bye"
        ? g.white
        : result === "black"
          ? g.black
          : null;
    d.reason = reason;
  }
  g.result = result;
  d.last = null;
  d.whiteMs = remaining.white;
  d.blackMs = remaining.black;
  d.offer = null;
  d.proposal = null;
}
function canMateOnTime(board: Chess, colour: Color) {
  return (
    !board.isInsufficientMaterial() &&
    board
      .board()
      .flat()
      .some((p) => p && p.color === colour && p.type !== "k")
  );
}
export function tickGame(g: Game, now: number) {
  if (g.result) return false;
  const d = g.data;
  if (d.last !== null) {
    const clock = clocks(g, now);
    if (clock.white === 0 || clock.black === 0) {
      const side = clock.white === 0 ? "black" : "white";
      finish(
        g,
        canMateOnTime(position(g), side === "white" ? "w" : "b")
          ? side
          : "draw",
        "Time expired",
        now,
      );
      return true;
    }
    if (now >= d.end) {
      finish(g, "draw", "Round deadline reached", now, false);
      return true;
    }
  } else if (now >= Math.min(d.end, d.scheduled + 10 * MINUTE)) {
    const present = d.ready[0];
    finish(
      g,
      present ? (present === g.white ? "white" : "black") : "double-forfeit",
      present ? "Opponent did not check in" : "Neither player checked in",
      now,
    );
    return true;
  }
  return false;
}
export function action(
  g: Game,
  user: string,
  body: Record<string, unknown>,
  now: number,
) {
  const d = g.data;
  if (user !== g.white && user !== g.black)
    reject(403, "Only the paired players can act on this board.");
  if (g.result) reject(409, "This match has finished.");
  const mine = user === g.white ? "white" : "black",
    other = mine === "white" ? "black" : "white";
  switch (body.action) {
    case "propose": {
      if (d.last !== null) reject(409, "This game has started.");
      const time = Number(body.time);
      if (
        !Number.isSafeInteger(time) ||
        time < Math.max(now, d.start) ||
        time > d.end - 45 * MINUTE
      )
        reject(
          400,
          "Choose a future time inside the round, at least 45 minutes before it closes.",
        );
      d.proposal = { by: user, time };
      return;
    }
    case "confirm": {
      if (
        d.last !== null ||
        !d.proposal ||
        d.proposal.by === user ||
        d.proposal.time < now
      )
        reject(
          409,
          "There is no current proposal from your opponent to confirm.",
        );
      d.scheduled = d.proposal.time;
      d.proposal = null;
      d.ready = [];
      return;
    }
    case "ready": {
      if (d.last !== null) return;
      if (now < Math.max(d.start, d.scheduled - 10 * MINUTE))
        reject(409, "Check-in opens ten minutes before the scheduled time.");
      if (!d.ready.includes(user)) d.ready.push(user);
      if (d.ready.length === 2) {
        d.last = Math.max(now, d.scheduled);
        d.proposal = null;
      }
      return;
    }
    case "move": {
      if (d.last === null || now < d.last)
        reject(
          409,
          "Both players must check in and reach the agreed start time.",
        );
      const board = position(g);
      if (board.turn() !== (mine === "white" ? "w" : "b"))
        reject(409, "It is your opponent’s turn.");
      const from = body.from,
        to = body.to,
        promotion = body.promotion ?? "q";
      if (
        typeof from !== "string" ||
        typeof to !== "string" ||
        !/^[a-h][1-8]$/.test(from) ||
        !/^[a-h][1-8]$/.test(to) ||
        !["q", "r", "b", "n"].includes(String(promotion))
      )
        reject(400, "Choose a legal move on the board.");
      let move;
      try {
        move = board.move({
          from: from as Square,
          to: to as Square,
          promotion: String(promotion),
        });
      } catch {
        reject(400, "That move is not legal in this position.");
      }
      const clock = clocks(g, now),
        increment = d.replay ? 3000 : 5000;
      d.whiteMs = clock.white + (mine === "white" ? increment : 0);
      d.blackMs = clock.black + (mine === "black" ? increment : 0);
      d.moves.push(move.san);
      d.last = now;
      if (d.offer !== user) d.offer = null;
      if (board.isCheckmate()) finish(g, mine, "Checkmate", now);
      else if (board.isDraw())
        finish(
          g,
          "draw",
          board.isStalemate()
            ? "Stalemate"
            : board.isThreefoldRepetition()
              ? "Threefold repetition"
              : board.isInsufficientMaterial()
                ? "Insufficient material"
                : "Fifty-move draw",
          now,
        );
      return;
    }
    case "resign":
      finish(g, other, "Resignation", now);
      return;
    case "draw": {
      if (d.last === null || now < d.last)
        reject(409, "Draw offers open when the game starts.");
      if (d.offer && d.offer !== user)
        finish(g, "draw", "Draw by agreement", now);
      else d.offer = user;
      return;
    }
    default:
      reject(400, "Unknown game action.");
  }
}
export function adjudicate(
  g: Game,
  result: unknown,
  reason: unknown,
  now: number,
) {
  if (!g.white || !g.black)
    reject(400, "An automatic bye cannot be adjudicated.");
  if (
    !["white", "black", "draw", "double-forfeit"].includes(String(result)) ||
    typeof reason !== "string" ||
    reason.trim().length < 4 ||
    reason.length > 300
  )
    reject(400, "Select a result and describe the organizer’s decision.");
  finish(
    g,
    result as Result,
    "Organizer ruling · " + reason.trim(),
    now,
    false,
  );
}
