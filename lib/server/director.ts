import type { Storage } from "./storage";
import { queries } from "./queries";
import { processReplays } from "./replays";
import {
  CLOSES,
  END,
  formatIST,
  HOUR,
  ist,
  MINUTE,
  ROUNDS,
  standings,
  swissPairings,
  type Entry,
  type Pairing,
  type Round,
  type Standing,
  type Summary,
} from "../tournament";
import {
  cancelMail,
  mailReady,
  rows,
  sendMail,
  sql,
  type Runtime,
} from "./access";
import { gmailReady } from "./gmail";
import {
  decodeGame,
  initial,
  tickGame,
  type Game,
  type StoredGame,
} from "./game";

export const allEntries = (db: Storage) =>
  rows<Entry>(db.prepare(queries.entries));
export const summaries = (db: Storage) =>
  rows<Summary>(db.prepare(queries.summaries));
export async function loadGame(db: Storage, id: string) {
  const row = await sql(db, queries.game, id).first<StoredGame>();
  return row ? decodeGame(row) : null;
}
type Notice = {
  id: string;
  recipient: string;
  subject: string;
  body: string;
  game: string;
  appointment: number | null;
  due: number;
};
const link = (env: Runtime, g: Game) =>
  (env.SITE_ORIGIN ||
    "https://chess-star-iitr-winter-2026.loyaloasis128.chatgpt.site") +
  "/?match=" +
  g.id;
const title = (g: Game) =>
  ROUNDS.find((r) => r.id === g.round)?.title ?? "Consolation match";
function invitations(
  env: Runtime,
  g: Game,
  now: number,
  kind = "Pairing published",
) {
  if (g.result || !g.white || !g.black) return [];
  const notices: Notice[] = [];
  const appointment = g.data.scheduled,
    when = formatIST(appointment) + " IST";
  for (const player of [g.white, g.black]) {
    for (const reminder of [false, true]) {
      if (reminder && appointment - HOUR <= now) continue;
      const tag = reminder ? "reminder" : kind;
      notices.push({
        id: [g.id, player, appointment, tag, g.data.stamp].join("/"),
        recipient: player,
        game: g.id,
        appointment,
        due: reminder ? appointment - HOUR : now,
        subject:
          "Chess Star · " + (reminder ? "Your game starts in one hour" : kind),
        body:
          title(g) +
          " is scheduled for " +
          when +
          ". You play " +
          (player === g.white ? "White" : "Black") +
          ". Sign in to see your opponent, agree on a different time, or open the board. Check-in opens ten minutes before play.\n\n" +
          link(env, g),
      });
    }
  }
  return notices;
}
function noticeInsert(
  db: Storage,
  notices: Notice[],
  guard?: { id: string; stamp: string },
) {
  const query = queries.addNotices;
  return guard
    ? sql(
        db,
        queries.addGuardedNotices,
        JSON.stringify(notices),
        guard.id,
        guard.stamp,
      )
    : sql(db, query, JSON.stringify(notices));
}
export async function saveGame(
  env: Runtime,
  g: Game,
  now: number,
  event?: string,
) {
  g.data.stamp = crypto.randomUUID();
  let mail: Notice[] = [];
  if (event === "confirm")
    mail = invitations(env, g, now, "New match time confirmed");
  if (event === "propose" && g.data.proposal) {
    const proposal = g.data.proposal,
      recipient = proposal.by === g.white ? g.black : g.white;
    if (recipient)
      mail.push({
        id: g.data.stamp,
        recipient,
        game: g.id,
        appointment: null,
        due: now,
        subject: "Chess Star · A new time was proposed",
        body:
          "Your opponent proposed " +
          formatIST(proposal.time) +
          " IST. Your original time still applies until you confirm.\n\n" +
          link(env, g),
      });
  }
  const commands = [
    sql(
      env.DB,
      queries.updateGame,
      g.white,
      g.black,
      g.result,
      g.winner,
      JSON.stringify(g.data),
      g.id,
      g.version,
    ),
  ];
  if (event === "confirm" || g.result) {
    commands.push(sql(env.DB, queries.cancelNotices, g.id, g.id, g.data.stamp));
  }
  if (mail.length)
    commands.push(
      noticeInsert(env.DB, mail, { id: g.id, stamp: g.data.stamp }),
    );
  const result = await env.DB.batch(commands);
  if (result[0].meta.changes === 1) {
    g.version++;
    return true;
  }
  return false;
}
function makeGame(
  pair: Pairing,
  round: Round,
  slot: number,
  ranked: Standing[],
) {
  const { white, black } = pair;
  const preferred =
    round.id >= 6
      ? (ranked.find((p) => p.id === white || p.id === black)?.id ?? null)
      : null;
  const g: Game = {
    ...pair,
    id: crypto.randomUUID(),
    round: round.id,
    slot,
    result: null,
    winner: null,
    version: 0,
    data: initial(round.start, round.end, round.slot, preferred),
  };
  if (!white && !black) {
    g.result = "empty";
    g.data.reason = "Empty bracket slot";
  } else if (!white || !black) {
    g.white = white ?? black;
    g.black = null;
    const prior = ranked.find((p) => p.id === g.white)?.bye;
    g.result = round.id <= 5 && prior ? "unpaired" : "bye";
    g.winner = g.result === "bye" ? g.white : null;
    g.data.reason =
      g.result === "bye" ? "Pairing bye" : "No new opponent available";
  }
  return g;
}
function insertGames(db: Storage, games: Game[]) {
  return sql(db, queries.addGames, JSON.stringify(games));
}
async function publishRound(env: Runtime, round: Round, now: number) {
  const [entries, history] = await Promise.all([
    allEntries(env.DB),
    summaries(env.DB),
  ]);
  if (
    history.some((g) => g.round > 0 && g.round < round.id && g.result === null)
  )
    return false;
  const ranked = standings(
    entries.filter((p) => p.joined < round.start),
    history,
  );
  let pairs: Pairing[];
  if (round.id <= 5) pairs = swissPairings(ranked, round.id);
  else if (round.id === 6) {
    const top = ranked.filter((p) => p.played > 0 || p.points > 0);
    pairs = [
      [0, 7],
      [3, 4],
      [1, 6],
      [2, 5],
    ].map(([a, b]) => ({
      white: top[a]?.id ?? null,
      black: top[b]?.id ?? null,
    }));
  } else {
    const previous = history
      .filter((g) => g.round === round.id - 1)
      .sort((a, b) => a.slot - b.slot);
    pairs = [];
    for (let n = 0; n < previous.length; n += 2)
      pairs.push({
        white: previous[n]?.winner ?? null,
        black: previous[n + 1]?.winner ?? null,
      });
  }
  const games = pairs.map((p, i) => makeGame(p, round, i, ranked));
  const mail =
    now < round.end ? games.flatMap((g) => invitations(env, g, now)) : [];
  const commands = [sql(env.DB, queries.createRound, round.id, now)];
  if (games.length) commands.push(insertGames(env.DB, games));
  if (mail.length) commands.push(noticeInsert(env.DB, mail));
  try {
    await env.DB.batch(commands);
  } catch (error) {
    if (!(await sql(env.DB, queries.publishedRound, round.id).first()))
      throw error;
  }
  return true;
}
export async function matchConsolation(env: Runtime, now: number) {
  if (now < ROUNDS[4].start || now >= CLOSES) return;
  const db = env.DB;
  // One atomic insert pairs the oldest two still waiting, even with simultaneous joins.
  const time = Math.min(
    Math.max(now + 24 * HOUR, ist("2027-01-02", "19:00")),
    END - 2 * HOUR,
  );
  const waiting = await rows<{ id: string }>(
    db.prepare(queries.waitingConsolation),
  );
  if (waiting.length < 2) return;
  const [white, black] = waiting.map((p) => p.id);
  const g: Game = {
    id: crypto.randomUUID(),
    round: 0,
    slot: 0,
    white,
    black,
    result: null,
    winner: null,
    version: 0,
    data: initial(now, END, time),
  };
  const query = queries.addConsolation;
  await db.batch([
    sql(
      db,
      query,
      g.id,
      white,
      black,
      JSON.stringify(g.data),
      white,
      black,
      white,
      black,
    ),
    noticeInsert(db, invitations(env, g, now), {
      id: g.id,
      stamp: g.data.stamp,
    }),
  ]);
}
export async function advance(env: Runtime, now: number) {
  const db = env.DB;
  const open = () => rows<StoredGame>(db.prepare(queries.openGames));
  async function settle() {
    for (const row of await open()) {
      const game = decodeGame(row);
      if (tickGame(game, now)) await saveGame(env, game, now);
    }
  }
  await settle();
  const published = new Set(
    (await rows<{ id: number }>(db.prepare(queries.roundIds))).map((r) => r.id),
  );
  for (const r of ROUNDS) {
    if (now < r.start) break;
    if (published.has(r.id)) continue;
    if (!(await publishRound(env, r, now))) break;
    if (r.end <= now) await settle();
  }
  await matchConsolation(env, now);
}
export async function deliver(env: Runtime, now: number) {
  if (!mailReady(env)) return { sent: 0, mailReady: false };
  const db = env.DB;
  const batch = await rows<
    Notice & { email: string; provider_id: string | null; obsolete: number }
  >(sql(db, queries.dueNotices, now, gmailReady(env) ? 0 : 1, now));
  let sent = 0;
  for (const n of batch) {
    const claim = await sql(
      db,
      queries.claimNotice,
      now + 2 * MINUTE,
      n.id,
      now,
    ).first<{ obsolete: number }>();
    if (!claim) continue;
    try {
      const expired =
        n.appointment !== null && n.appointment + 10 * MINUTE < now;
      if (claim.obsolete || expired) {
        if (n.provider_id && n.due > now) await cancelMail(env, n.provider_id);
      } else if (!n.provider_id) {
        const planned = n.due > now ? n.due : undefined;
        const receipt = await sendMail(
          env,
          n.email,
          n.subject,
          n.body,
          "tournament/" + n.id,
          planned,
        );
        sent++;
        if (planned) {
          await sql(db, queries.scheduleNotice, receipt, n.id).run();
          continue;
        }
      }
      await sql(db, queries.removeNotice, n.id).run();
    } catch {
      break;
    }
  }
  return { sent, mailReady: true };
}
export async function maintain(env: Runtime, now: number) {
  const lease = await sql(
    env.DB,
    queries.leaseDirector,
    now + MINUTE,
    now,
  ).first();
  if (!lease) return { busy: true };
  await advance(env, now);
  await env.DB.batch([
    sql(env.DB, queries.expireSessions, now),
    sql(env.DB, queries.expireChallenges, now),
    sql(env.DB, queries.expireLimits, now),
  ]);
  const delivery = await deliver(env, now);
  await processReplays(env, now);
  await sql(env.DB, queries.completeDirector, now, now + MINUTE).run();
  return delivery;
}
