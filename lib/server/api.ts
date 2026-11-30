import { queries } from "./queries";
import { processReplays } from "./replays";
import {
  CLOSES,
  DOMAINS,
  END,
  OPENS,
  ORGANIZER,
  ROUNDS,
  standings,
} from "../tournament";
import {
  account,
  mailReady,
  json,
  normalize,
  Problem,
  reject,
  requestCode,
  rows,
  signOut,
  sql,
  validEmail,
  verifyCode,
  type Account,
  type Runtime,
} from "./access";
import {
  allEntries,
  deliver,
  loadGame,
  maintain,
  matchConsolation,
  saveGame,
  summaries,
} from "./director";
import {
  action,
  adjudicate,
  decodeGame,
  tickGame,
  type Game,
  type StoredGame,
} from "./game";

type Input = Record<string, unknown>;
async function state(env: Runtime, user: Account | null, now: number) {
  const db = env.DB;
  await maintain(env, now);
  const published = (
    await rows<{ id: number }>(db.prepare(queries.rounds))
  ).map((r) => r.id);
  const publicState = {
    now,
    lastScheduledRun:
      (await db.prepare(queries.heartbeat).first<{ count: number }>())?.count ??
      null,
    lastProcessedAt:
      (await db.prepare(queries.lastRun).first<{ count: number }>())?.count ||
      null,
    pendingDelivery:
      (await db.prepare(queries.pendingNotices).first<{ n: number }>())?.n ?? 0,
    published,
    mailReady: mailReady(env),
  };
  if (!user)
    return {
      ...publicState,
      user: null,
      me: null,
      standings: [],
      bracket: [],
      mine: [],
    };
  const [entries, history, mine] = await Promise.all([
    allEntries(db),
    summaries(db),
    rows<StoredGame>(sql(db, queries.myGames, user.id, user.id)),
  ]);
  const names = new Map(entries.map((e) => [e.id, e.name]));
  function named(g: {
    white: string | null;
    black: string | null;
    winner: string | null;
  }) {
    return {
      whiteName: names.get(g.white ?? "") ?? null,
      blackName: names.get(g.black ?? "") ?? null,
      winnerName: names.get(g.winner ?? "") ?? null,
    };
  }
  return {
    ...publicState,
    user: { ...user, admin: user.email === ORGANIZER },
    me: entries.find((e) => e.id === user.id) ?? null,
    standings: standings(entries, history).map((p) => ({
      id: p.id,
      name: p.name,
      points: p.points,
      wins: p.wins,
      played: p.played,
      buchholz: p.buchholz,
    })),
    bracket: history
      .filter((g) => g.round >= 6)
      .map((g) => ({ ...g, ...named(g) })),
    mine: mine.map((row) => {
      const g = decodeGame(row);
      return {
        id: g.id,
        round: g.round,
        result: g.result,
        winner: g.winner,
        white: g.white,
        black: g.black,
        ...named(g),
        scheduled: g.data.scheduled,
        started: g.data.last !== null,
        reason: g.data.reason,
      };
    }),
  };
}
async function board(env: Runtime, g: Game, now: number, user: Account) {
  const names = await rows<{ id: string; name: string }>(
    sql(env.DB, queries.playerNames, g.white, g.black),
  );
  return {
    ...g,
    awaitingReceipt:
      !!g.result &&
      !g.data.replayPurgedAt &&
      !!(await sql(
        env.DB,
        queries.awaitingPlayer,
        [g.id, g.version, user.id].join("/"),
      ).first()),
    whiteName: names.find((p) => p.id === g.white)?.name ?? "Bye",
    blackName: names.find((p) => p.id === g.black)?.name ?? "Bye",
    now,
  };
}
async function currentGame(
  env: Runtime,
  id: string,
  user: Account,
  now: number,
) {
  let game = await loadGame(env.DB, id);
  if (!game) reject(404, "This match could not be found.");
  if (
    user.id !== game.white &&
    user.id !== game.black &&
    user.email !== ORGANIZER
  )
    reject(403, "Only the assigned players and organizer can open this board.");
  if (tickGame(game, now) && !(await saveGame(env, game, now))) {
    game = await loadGame(env.DB, id);
    if (!game) reject(404, "Match not found.");
  }
  return game;
}
async function organizer(
  env: Runtime,
  user: Account,
  method: string,
  path: string,
  input: Input,
  now: number,
) {
  if (user.email !== ORGANIZER) reject(403, "Organizer access is required.");
  const db = env.DB;
  if (method === "GET" && path === "admin") {
    const [guests, reports, backlog] = await Promise.all([
      rows<{ email: string }>(db.prepare(queries.guests)),
      rows(db.prepare(queries.reports)),
      db.prepare(queries.noticeCount).first<{ n: number }>(),
    ]);
    return json({
      guests: guests.map((g) => g.email),
      reports,
      queued: backlog?.n ?? 0,
      failedReplays:
        (await db.prepare(queries.failedReplays).first<{ n: number }>())?.n ??
        0,
      mailReady: mailReady(env),
    });
  }
  if (method !== "POST") reject(405, "Choose a supported action.");
  if (path === "admin/guest") {
    const email = normalize(input.email);
    if (
      !validEmail(email) ||
      email === ORGANIZER ||
      DOMAINS.includes(email.split("@")[1])
    )
      reject(
        400,
        "Enter an individual address outside the three automatically admitted domains.",
      );
    if (input.remove === true) await sql(db, queries.removeGuest, email).run();
    else await sql(db, queries.addGuest, email, now).run();
  } else if (path === "admin/resolve") {
    const note = String(input.note ?? "").trim();
    if (note.length < 4 || note.length > 300)
      reject(400, "Add a decision of 4–300 characters.");
    const saved = await sql(
      db,
      queries.resolveReport,
      note,
      String(input.id),
    ).first();
    if (!saved)
      reject(409, "This report has already been resolved or no longer exists.");
  } else if (path === "admin/ruling") {
    const game = await currentGame(env, String(input.id), user, now);
    if (game.version !== input.version)
      reject(409, "The board changed. Refresh it before recording a ruling.");
    const until =
      game.round > 0 && game.round < 8 ? ROUNDS[game.round].start : END;
    if (now >= until)
      reject(
        409,
        "The result is locked after the next draw or tournament close.",
      );
    adjudicate(game, input.result, input.note, now);
    if (!(await saveGame(env, game, now)))
      reject(409, "The board changed. Reload it and review the result.");
  } else if (path === "admin/retry-replays") {
    await db.prepare(queries.retryReplays).run();
    await processReplays(env, now);
  } else if (path === "admin/run") {
    await maintain(env, now);
    await deliver(env, now);
  } else reject(404, "Organizer action not found.");
  return json({ ok: true });
}
export async function handleApi(
  req: Request,
  env: Runtime | null,
  now = Date.now(),
): Promise<Response> {
  try {
    const url = new URL(req.url),
      path = url.pathname.replace(/^\/api\/chess\/?/, "").replace(/\/$/, ""),
      method = req.method;
    if (!env?.DB) reject(503, "Tournament storage is temporarily unavailable.");
    if (path === "jobs" && method === "POST") {
      if (
        !env.JOB_TOKEN ||
        req.headers.get("Authorization") !== "Bearer " + env.JOB_TOKEN
      )
        reject(403, "Scheduler credentials required.");
      return json(await maintain(env, now));
    }
    let input: Input = {};
    if (method === "POST") {
      const origin = req.headers.get("origin");
      if (origin && origin !== url.origin)
        reject(403, "Open the tournament site to make this change.");
      if (!req.headers.get("content-type")?.includes("application/json"))
        reject(415, "This action requires a JSON request.");
      if (Number(req.headers.get("content-length") ?? 0) > 8192)
        reject(413, "This form is too large.");
      let parsed: unknown;
      try {
        const body = await req.text();
        if (body.length > 8192) reject(413, "This form is too large.");
        parsed = JSON.parse(body);
      } catch (e) {
        if (e instanceof Problem) throw e;
        reject(400, "Check the form and submit it again.");
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        reject(400, "Invalid form.");
      input = parsed as Input;
      if (path === "auth/code") return await requestCode(req, env, input, now);
      if (path === "auth/verify") return await verifyCode(req, env, input, now);
      if (path === "auth/logout") return await signOut(req, env);
    }
    const user = await account(req, env, now);
    if (path === "state" && method === "GET")
      return json(await state(env, user, now));
    if (!user) reject(401, "Sign in with your verified email to continue.");
    if (path.startsWith("admin"))
      return await organizer(env, user, method, path, input, now);
    if (path === "join" && method === "POST") {
      if (now < OPENS || now >= CLOSES)
        reject(
          409,
          "Registration runs from 1 December at 9 am to 10 January at 8 pm IST.",
        );
      const name =
        typeof input.name === "string"
          ? input.name.trim().replace(/\s+/g, " ")
          : "";
      if (
        name.length < 2 ||
        name.length > 40 ||
        name.includes("@") ||
        /[\u0000-\u001F\u007F]/.test(name)
      )
        reject(
          400,
          "Choose a display name of 2–40 characters without an email address.",
        );
      await sql(
        env.DB,
        queries.addEntry,
        user.id,
        name,
        now,
        now < ROUNDS[4].start ? "championship" : "consolation",
      ).run();
      await matchConsolation(env, now);
      if (now >= ROUNDS[4].start) await deliver(env, now);
      return json(await state(env, user, now));
    }
    const match = /^games\/([a-zA-Z0-9-]+)(?:\/([a-z]+))?$/.exec(path);
    if (match) {
      const [, id, verb] = match,
        game = await currentGame(env, id, user, now);
      if (method === "GET" && !verb)
        return json(await board(env, game, now, user));
      if (method !== "POST" || !verb) reject(405, "Unsupported match action.");
      if (user.id !== game.white && user.id !== game.black)
        reject(403, "Only an assigned player can play this match.");
      if (verb === "receipt" || verb === "resend") {
        if (game.version !== input.version)
          reject(409, "Refresh the match before confirming.");
        const job = [id, game.version, user.id].join("/");
        const change =
          verb === "receipt"
            ? sql(env.DB, queries.confirmPlayer, job)
            : sql(env.DB, queries.resendPlayer, job, now);
        if (!(await change.run()).meta.changes)
          reject(
            409,
            "Refresh the board. A new replay can be requested after one minute.",
          );
        await processReplays(env, now);
        return json(
          await board(env, await currentGame(env, id, user, now), now, user),
        );
      }
      if (verb === "report") {
        const note = typeof input.note === "string" ? input.note.trim() : "";
        if (note.length < 8 || note.length > 600)
          reject(400, "Describe the issue in 8–600 characters.");
        if (await sql(env.DB, queries.openReport, id, user.id).first())
          reject(409, "Your existing report is awaiting review.");
        await sql(
          env.DB,
          queries.addReport,
          crypto.randomUUID(),
          id,
          user.id,
          note,
          now,
        ).run();
        return json({ ok: true });
      }
      if (game.result) reject(409, "This game is complete.");
      if (game.version !== input.version)
        reject(
          409,
          "The board has changed. Refresh and try your action again.",
        );
      action(game, user.id, { ...input, action: verb }, now);
      if (!(await saveGame(env, game, now, verb)))
        reject(409, "Another action reached the board first. Please retry.");
      if (verb === "confirm" || verb === "propose" || game.result)
        await deliver(env, now);
      if (game.result) await processReplays(env, now);
      return json(await board(env, game, now, user));
    }
    reject(404, "Tournament page not found.");
  } catch (e) {
    if (e instanceof Problem) return json({ error: e.message }, e.status);
    console.error(
      "Tournament request failed",
      e instanceof Error ? e.name + " " + e.message : "Unrecognized failure",
    );
    return json(
      {
        error:
          "Tournament service is temporarily unavailable. Please try again shortly.",
      },
      503,
    );
  }
}
