import { Chess } from "chess.js";
import { MINUTE, ROUND_LABEL } from "../tournament";
import { rows, sendMail, sql, type Runtime } from "./access";
import { decodeGame, type Game, type StoredGame } from "./game";

export function replayFile(game: Game, white: string, black: string) {
  const d = game.data;
  const score =
    game.result === "white"
      ? "1-0"
      : game.result === "black"
        ? "0-1"
        : game.result === "draw"
          ? "1/2-1/2"
          : "*";
  const date = new Date(d.scheduled + 330 * MINUTE)
    .toISOString()
    .slice(0, 10)
    .replaceAll("-", ".");
  function record(
    moves: string[],
    whiteName: string,
    blackName: string,
    result: string,
    control: string,
    round: string,
  ) {
    const chess = new Chess();
    const safe = (s: string) => s.replace(/[\\"\r\n]/g, " ").trim();
    for (const [key, value] of Object.entries({
      Event: "IIT Roorkee Winter Championship",
      Site: "Chess Star",
      Date: date,
      Round: round,
      White: safe(whiteName),
      Black: safe(blackName),
      Result: result,
      TimeControl: control,
    })) {
      chess.setHeader(key, value);
    }
    for (const move of moves) chess.move(move);
    return chess.pgn();
  }
  const number = String(game.round || "Consolation");
  const games = [];
  if (d.rapidMoves !== null)
    games.push(
      record(d.rapidMoves, black, white, "1/2-1/2", "600+5", number + ".1"),
    );
  games.push(
    record(
      d.moves,
      white,
      black,
      score,
      d.replay ? "300+3" : "600+5",
      d.replay ? number + ".2" : number,
    ),
  );
  return games.join("\n\n") + "\n";
}
type Job = {
  id: string;
  game: string;
  player: string;
  revision: number;
  provider: string | null;
  email: string;
  white_name: string;
  black_name: string;
  attempt: number;
};
export async function processReplays(env: Runtime, now: number) {
  if (!env.MAIL_FROM || !env.RESEND_API_KEY) return;
  const db = env.DB;
  const candidates =
    " FROM games WHERE result IS NOT NULL AND white IS NOT NULL AND black IS NOT NULL AND json_extract(data,'$.replayPurgedAt') IS NULL";
  await db.batch(
    ["white", "black"].map((side) =>
      db.prepare(
        "INSERT OR IGNORE INTO replay_delivery(id,game,player,revision,state,next) SELECT id||'/'||version||'/'||" +
          side +
          ",id," +
          side +
          ",version,'pending',0" +
          candidates,
      ),
    ),
  );
  const jobs = await rows<Job>(
    sql(
      db,
      "SELECT r.*,a.email,w.name AS white_name,b.name AS black_name FROM replay_delivery r JOIN games g ON g.id=r.game AND g.version=r.revision JOIN accounts a ON a.id=r.player JOIN entries w ON w.id=g.white JOIN entries b ON b.id=g.black WHERE r.state='pending' AND r.next<=? ORDER BY r.next LIMIT 12",
      now,
    ),
  );
  for (const job of jobs) {
    const lease = now + 2 * MINUTE;
    const claimed = await sql(
      db,
      "UPDATE replay_delivery SET next=? WHERE id=? AND state='pending' AND next<=? RETURNING id",
      lease,
      job.id,
      now,
    ).first();
    if (!claimed) continue;
    try {
      if (!job.provider) {
        const row = await sql(
          db,
          "SELECT * FROM games WHERE id=? AND version=?",
          job.game,
          job.revision,
        ).first<StoredGame>();
        if (!row) continue;
        const game = decodeGame(row),
          pgn = replayFile(game, job.white_name, job.black_name);
        const content = btoa(
          Array.from(new TextEncoder().encode(pgn), (c) =>
            String.fromCharCode(c),
          ).join(""),
        );
        const provider = await sendMail(
          env,
          job.email,
          "Chess Star · Your match replay",
          ROUND_LABEL(game.round) +
            " · " +
            job.white_name +
            " vs " +
            job.black_name +
            ".\n" +
            game.data.reason +
            "\n\nOpen the attached PGN in a chess viewer to replay the moves. Keep this copy for your records.",
          "replay/" + job.id + "/" + job.attempt,
          undefined,
          { filename: "chess-star-" + game.id + ".pgn", content },
        );
        await sql(
          db,
          "UPDATE replay_delivery SET provider=?,next=? WHERE id=? AND next=?",
          provider,
          now + MINUTE,
          job.id,
          lease,
        ).run();
      } else {
        const resp = await fetch(
          "https://api.resend.com/emails/" + encodeURIComponent(job.provider),
          { headers: { Authorization: "Bearer " + env.RESEND_API_KEY } },
        );
        if (!resp.ok) continue;
        const { last_event } = (await resp.json()) as { last_event?: string };
        const state = ["delivered", "opened", "clicked"].includes(
          last_event ?? "",
        )
          ? "delivered"
          : [
                "bounced",
                "failed",
                "suppressed",
                "canceled",
                "complained",
              ].includes(last_event ?? "")
            ? "failed"
            : "pending";
        await sql(
          db,
          "UPDATE replay_delivery SET state=?,next=? WHERE id=? AND next=?",
          state,
          now + 5 * MINUTE,
          job.id,
          lease,
        ).run();
      }
    } catch {
      /* The lease expires and the same provider idempotency key is retried. */
    }
  }
  // The receipt check and erasure take place in the same database statement.
  await db.batch([
    sql(
      db,
      "UPDATE games SET data=json_set(data,'$.moves',json('[]'),'$.rapidMoves',NULL,'$.ready',json('[]'),'$.proposal',NULL,'$.replayPurgedAt',?),version=version+1 WHERE result IS NOT NULL AND json_extract(data,'$.replayPurgedAt') IS NULL AND 2=(SELECT COUNT(DISTINCT r.player) FROM replay_delivery r WHERE r.game=games.id AND r.revision=games.version AND r.player IN(games.white,games.black) AND r.state='delivered')",
      now,
    ),
    db.prepare(
      "DELETE FROM replay_delivery WHERE NOT EXISTS (SELECT 1 FROM games g WHERE g.id=replay_delivery.game AND g.version=replay_delivery.revision)",
    ),
  ]);
}
