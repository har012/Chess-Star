import { queries } from "./queries";
import { Chess } from "chess.js";
import { MINUTE, ROUND_LABEL } from "../tournament";
import { mailReady, rows, sendMail, sql, type Runtime } from "./access";
import { gmailReady } from "./gmail";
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
  if (!mailReady(env)) return;
  const db = env.DB;
  await db.batch([
    db.prepare(queries.enqueueWhiteReplay),
    db.prepare(queries.enqueueBlackReplay),
  ]);
  const jobs = await rows<Job>(sql(db, queries.dueReplays, now));
  for (const job of jobs) {
    const lease = now + 2 * MINUTE;
    const claimed = await sql(
      db,
      queries.claimReplay,
      lease,
      job.id,
      now,
    ).first();
    if (!claimed) continue;
    try {
      if (!job.provider) {
        const row = await sql(
          db,
          queries.gameRevision,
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
            "\n\nOpen the attached PGN in a chess viewer to replay the moves. Keep this copy for your records." +
            (gmailReady(env)
              ? "\n\nAfter saving it, open My matches, select this game and confirm receipt."
              : ""),
          "replay/" + job.id + "/" + job.attempt,
          undefined,
          { filename: "chess-star-" + game.id + ".pgn", content },
        );
        await sql(
          db,
          provider.startsWith("gmail/")
            ? queries.awaitPlayer
            : queries.scheduleReplay,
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
          queries.updateReplay,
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
    sql(db, queries.purgeReplays, now),
    db.prepare(queries.removeOldReceipts),
  ]);
}
