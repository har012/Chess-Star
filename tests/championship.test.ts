import { MongoStorage } from "../lib/server/storage";
import test from "node:test";
import { Chess } from "chess.js";
import { processReplays, replayFile } from "../lib/server/replays";
import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { handleApi } from "../lib/server/api";
import { advance, deliver } from "../lib/server/director";
import { initial, action, tickGame, type Game } from "../lib/server/game";
import {
  ist,
  MINUTE,
  ORGANIZER,
  ROUNDS,
  standings,
  swissPairings,
  type Entry,
  type Summary,
} from "../lib/tournament";
import type { Runtime } from "../lib/server/access";
import { queries } from "../lib/server/queries";

test("Gmail sends due reminders and retains the PGN until both players acknowledge", async (t) => {
  const { db, sqlite } = database();
  t.after(() => sqlite.close());
  const env: Runtime = {
    DB: db,
    GMAIL_CLIENT_ID: "test",
    GMAIL_CLIENT_SECRET: "test",
    GMAIL_REFRESH_TOKEN: "test",
  };
  const mail: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, req: RequestInit) => {
    if (url === "https://oauth2.googleapis.com/token")
      return Response.json({ access_token: "test" });
    assert.equal(
      url,
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    );
    mail.push(
      Buffer.from(JSON.parse(String(req.body)).raw, "base64url").toString(),
    );
    return Response.json({ id: String(mail.length) });
  });
  const now = ROUNDS[0].slot;
  for (const id of ["w", "b"]) {
    sqlite
      .prepare("INSERT INTO accounts(id,email) VALUES (?,?)")
      .run(id, id + "@pe.iitr.ac.in");
    sqlite
      .prepare("INSERT INTO entries(id,name,joined,pool) VALUES (?,?,?,?)")
      .run(id, id, now, "championship");
  }
  sqlite
    .prepare(
      "INSERT INTO notices(id,recipient,subject,body,due) VALUES ('n','w','Reminder','Hello',?)",
    )
    .run(now + MINUTE);
  assert.equal((await deliver(env, now)).sent, 0);
  assert.equal((await deliver(env, now + MINUTE)).sent, 1);
  const data = initial(now - 1000, now + 1000, now);
  data.moves = ["e4"];
  sqlite
    .prepare(
      "INSERT INTO games(id,round,slot,white,black,result,winner,data,version) VALUES ('match',1,0,'w','b','white','w',?,0)",
    )
    .run(JSON.stringify(data));
  await processReplays(env, now);
  assert.equal(mail.length, 3);
  assert.match(mail[1], /Content-Disposition: attachment/);
  assert.match(mail[1], /gensec\.sports\.sre@iitr\.ac\.in/);
  const moves = () =>
    JSON.parse(
      String(
        sqlite.prepare("SELECT data FROM games WHERE id='match'").get()?.data,
      ),
    ).moves;
  await db.prepare(queries.confirmPlayer).bind("match/0/w").run();
  await processReplays(env, now + MINUTE);
  assert.deepEqual(moves(), ["e4"]);
  await db.prepare(queries.confirmPlayer).bind("match/0/b").run();
  await processReplays(env, now + 2 * MINUTE);
  assert.deepEqual(moves(), []);
});

function database() {
  const sqlite = new DatabaseSync(":memory:");
  const migrations = new URL("../drizzle/", import.meta.url);
  for (const path of readdirSync(migrations)
    .filter((s) => s.endsWith(".sql"))
    .sort()) {
    sqlite.exec(readFileSync(new URL(path, migrations), "utf8"));
  }
  class Statement {
    constructor(
      public query: string,
      public args: SQLInputValue[] = [],
    ) {}
    bind(...args: SQLInputValue[]) {
      return new Statement(this.query, args);
    }
    async first() {
      return sqlite.prepare(this.query).get(...this.args) ?? null;
    }
    async all() {
      return { results: sqlite.prepare(this.query).all(...this.args) };
    }
    async run() {
      return { meta: sqlite.prepare(this.query).run(...this.args) };
    }
  }
  const db = {
    prepare: (query: string) => new Statement(query),
    async batch(commands: Statement[]) {
      sqlite.exec("BEGIN");
      try {
        const out = [];
        for (const s of commands) out.push(await s.run());
        sqlite.exec("COMMIT");
        return out;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { sqlite, db: db as unknown as D1Database };
}
test("verified entry, guests, round scheduling, a complete on-site game, and standings", async (t) => {
  const { db, sqlite } = database();
  t.after(() => sqlite.close());
  const mongo = process.env.CHESS_TEST_MONGODB_URI
    ? await (
        await import("../mongo-service/test-database.mjs")
      ).testDatabase(process.env.CHESS_TEST_MONGODB_URI)
    : null;
  if (mongo) t.after(() => mongo.close());
  const realFetch = globalThis.fetch;
  const env: Runtime = {
    DB: mongo ? new MongoStorage(mongo.endpoint, mongo.token) : db,
    MAIL_FROM: "tournament@example.test",
    RESEND_API_KEY: "test-only",
    SITE_ORIGIN: "https://tournament.test",
  };
  const outbox: {
    to: string[];
    subject: string;
    text: string;
    scheduled_at?: string;
    attachments?: { content: string; filename: string }[];
  }[] = [];
  const cancellations: string[] = [];
  const receipts = new Map<string, string>();
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, opts: RequestInit) => {
      if (mongo && String(_url).startsWith(mongo.endpoint + "/"))
        return realFetch(String(_url), opts);
      if (!opts.body && !String(_url).endsWith("/cancel"))
        return Response.json({
          last_event: receipts.get(String(_url).split("/").pop()!) ?? "sent",
        });
      if (String(_url).endsWith("/cancel")) {
        cancellations.push(String(_url));
        return new Response("{}");
      }
      outbox.push(JSON.parse(String(opts.body)));
      return Response.json({ id: "test-" + outbox.length });
    },
  );
  let now = ist("2026-12-01", "09:10");
  const request = async (
    path: string,
    cookie = "",
    body?: Record<string, unknown>,
  ) => {
    const headers: Record<string, string> = {
      Cookie: cookie,
      Origin: "https://tournament.test",
    };
    if (body) headers["Content-Type"] = "application/json";
    const res = await handleApi(
      new Request("https://tournament.test/api/chess/" + path, {
        headers,
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
      }),
      env,
      now,
    );
    return {
      code: res.status,
      data: JSON.parse(await res.text()),
      cookies: res.headers.getSetCookie().map((s) => s.split(";")[0]),
    };
  };
  async function login(email: string) {
    const issued = await request("auth/code", "", { email });
    assert.equal(issued.code, 200, issued.data.error);
    const sent = outbox.at(-1)!;
    assert.deepEqual(sent.to, [email.toLowerCase()]);
    const code = sent.text.match(/\b\d{6}\b/)![0];
    const ok = await request("auth/verify", issued.cookies[0], { code });
    assert.equal(ok.code, 200, ok.data.error);
    assert.equal(
      (await request("auth/verify", issued.cookies[0], { code })).code,
      400,
    );
    return ok.cookies.find((c) => c.startsWith("chess_session="))!;
  }
  assert.equal(
    (
      await request("auth/code", "", {
        email: "outsider@amsc.iitr.ac.in.example.test",
      })
    ).code,
    403,
  );
  const admin = await login(ORGANIZER);
  await request("admin/guest", admin, { email: "invited@example.test" });
  const guest = await login("invited@example.test");
  assert.equal((await request("admin", guest)).code, 403);
  await request("admin/guest", admin, {
    email: "invited@example.test",
    remove: true,
  });
  assert.equal((await request("state", guest)).data.user, null);
  const a = await login("a@amsc.iitr.ac.in"),
    b = await login("b@pe.iitr.ac.in"),
    c = await login("c@pt.iitr.ac.in");
  assert.equal((await request("state", a)).data.me, null);
  await request("join", a, { name: "Player A" });
  now += 1000;
  await request("join", b, { name: "Player B" });
  assert.equal(
    (await request("join", a, { name: "Duplicate" })).data.standings.length,
    2,
  );
  now = ROUNDS[0].start;
  await advance(env, now);
  const first = (await request("state", a)).data.mine[0];
  assert.ok(first.id);
  now += MINUTE;
  const late = await request("join", c, { name: "Player C" });
  assert.equal(late.data.mine.length, 0);
  assert.equal((await request("games/" + first.id, c)).code, 403);
  const get = async () => (await request("games/" + first.id, a)).data;
  const act = async (
    who: string,
    verb: string,
    extra: Record<string, unknown> = {},
  ) =>
    request("games/" + first.id + "/" + verb, who, {
      version: (await get()).version,
      ...extra,
    });
  const original = await get(),
    aid = (await request("state", a)).data.user.id;
  const white = original.white === aid ? a : b,
    black = white === a ? b : a;
  const newTime = now + 120 * MINUTE;
  assert.equal((await act(white, "propose", { time: newTime })).code, 200);
  assert.equal((await act(white, "confirm")).code, 409);
  assert.equal((await act(black, "confirm")).code, 200);
  assert.equal(cancellations.length, 2);
  const reminderTime = new Date(newTime - 60 * MINUTE).toISOString();
  assert.equal(outbox.filter((m) => m.scheduled_at === reminderTime).length, 2);
  now = newTime - 60 * MINUTE;
  await deliver(env, now);
  assert.equal(outbox.filter((m) => m.scheduled_at === reminderTime).length, 2);
  await deliver(env, now);
  assert.equal(outbox.filter((m) => m.scheduled_at === reminderTime).length, 2);
  now = newTime;
  await act(white, "ready");
  await act(black, "ready");
  const oldVersion = (await get()).version;
  assert.equal((await act(black, "move", { from: "e7", to: "e5" })).code, 409);
  assert.equal((await act(white, "move", { from: "a1", to: "a8" })).code, 400);
  now += 2000;
  assert.equal((await act(white, "move", { from: "f2", to: "f3" })).code, 200);
  const after = await get();
  assert.equal(after.data.whiteMs, 603000);
  assert.equal(
    (
      await request("games/" + first.id + "/move", white, {
        version: oldVersion,
        from: "f2",
        to: "f3",
      })
    ).code,
    409,
  );
  await act(black, "move", { from: "e7", to: "e5" });
  await act(white, "move", { from: "g2", to: "g4" });
  await act(black, "move", { from: "d8", to: "h4" });
  const final = await get();
  assert.equal(final.result, "black");
  assert.equal(final.data.reason, "Checkmate");
  assert.deepEqual(
    (await request("games/" + first.id, black)).data.data.moves,
    ["f3", "e5", "g4", "Qh4#"],
  );
  assert.equal((await request("state", white)).data.standings[0].points, 1);
  const messages = outbox.filter((m) => m.attachments?.length);
  assert.equal(messages.length, 2);
  assert.equal(new Set(messages.flatMap((m) => m.to)).size, 2);
  const parsed = new Chess();
  parsed.loadPgn(
    Buffer.from(messages[0].attachments![0].content, "base64").toString("utf8"),
  );
  assert.deepEqual(parsed.history(), ["f3", "e5", "g4", "Qh4#"]);
  const receiptId = (m: (typeof messages)[number]) =>
    "test-" + (outbox.indexOf(m) + 1);
  receipts.set(receiptId(messages[0]), "delivered");
  receipts.set(receiptId(messages[1]), "bounced");
  now += 3 * MINUTE;
  await processReplays(env, now);
  assert.equal((await get()).data.moves.length, 4);
  assert.equal((await request("admin", admin)).data.failedReplays, 1);
  await request("admin/retry-replays", admin, {});
  const retried = outbox.filter((m) => m.attachments?.length);
  assert.equal(retried.length, 3);
  receipts.set(receiptId(retried[2]), "delivered");
  now += 3 * MINUTE;
  await processReplays(env, now);
  assert.equal((await get()).data.moves.length, 0);
  assert.ok((await get()).data.replayPurgedAt);
  assert.equal(
    mongo
      ? await mongo.db.collection("replay_delivery").countDocuments()
      : sqlite.prepare("SELECT count(*) n FROM replay_delivery").get()?.n,
    0,
  );
  assert.equal((await request("state", white)).data.standings[0].points, 1);
  assert.equal((await request("state")).data.standings.length, 0);
  assert.equal(
    (await act(white, "report", { note: "Please review this game." })).code,
    200,
  );
  const reports = (await request("admin", admin)).data.reports;
  assert.equal(reports.length, 1);
  assert.equal(
    (
      await request("admin/resolve", admin, {
        id: reports[0].id,
        note: "Game reviewed.",
      })
    ).code,
    200,
  );
  now = ROUNDS[1].start;
  await advance(env, now);
  assert.equal((await request("state", c)).data.mine.length, 1);
  assert.equal((await request("games/" + first.id, a)).data.result, "black");
});

test("five Swiss draws never repeat a pair and include each entrant exactly once", () => {
  const entries: Entry[] = Array.from({ length: 33 }, (_, i) => ({
    id: String(i),
    name: "Player " + i,
    joined: i,
    pool: "championship",
  }));
  const history: Summary[] = [],
    past = new Set<string>(),
    byes = new Set<string>();
  for (let r = 1; r <= 5; r++) {
    const ranked = standings(entries, history),
      draw = swissPairings(ranked, r);
    assert.equal(
      new Set(draw.flatMap((p) => [p.white, p.black]).filter(Boolean)).size,
      33,
    );
    for (const [slot, p] of draw.entries()) {
      if (!p.black) {
        assert.ok(!byes.has(p.white!));
        byes.add(p.white!);
      } else {
        const key = [p.white, p.black].sort().join("-");
        assert.ok(!past.has(key));
        past.add(key);
      }
      history.push({
        ...p,
        id: r + "-" + slot,
        round: r,
        slot,
        winner: p.white,
        result: p.black ? "white" : "bye",
      });
    }
  }
});

test("knockout replay, clock expiry and no-show rulings work at their deadlines", () => {
  const r = ROUNDS[7],
    g: Game = {
      id: "final",
      round: 8,
      slot: 0,
      white: "a",
      black: "b",
      winner: null,
      result: null,
      version: 0,
      data: initial(r.start, r.end, r.slot, "a"),
    };
  g.data.last = r.slot;
  action(g, "a", { action: "draw" }, r.slot);
  action(g, "b", { action: "draw" }, r.slot);
  assert.equal(g.data.replay, true);
  assert.equal(g.white, "b");
  assert.equal(g.data.whiteMs, 5 * MINUTE);
  action(g, "a", { action: "draw" }, r.slot + 1000);
  action(g, "b", { action: "draw" }, r.slot + 1000);
  assert.equal(g.winner, "a");
  const other: Game = {
    ...g,
    round: 1,
    result: null,
    winner: null,
    data: initial(r.start, r.end, r.slot),
  };
  other.data.ready = [other.black!];
  assert.ok(tickGame(other, r.slot + 10 * MINUTE));
  assert.equal(other.winner, other.black);
  other.result = null;
  other.winner = null;
  other.data = initial(r.start, r.end, r.slot);
  other.data.last = r.slot;
  assert.ok(tickGame(other, r.slot + 10 * MINUTE));
  assert.equal(other.result, "black");
});
test("playoff seeding advances winners and late pairs receive consolation invitations", async (t) => {
  const { db, sqlite } = database();
  t.after(() => sqlite.close());
  const mongo = process.env.CHESS_TEST_MONGODB_URI
    ? await (
        await import("../mongo-service/test-database.mjs")
      ).testDatabase(process.env.CHESS_TEST_MONGODB_URI)
    : null;
  if (mongo) t.after(() => mongo.close());
  const env: Runtime = {
    DB: mongo ? new MongoStorage(mongo.endpoint, mongo.token) : db,
  };
  async function insertEntry(id: string, joined: number, pool: string) {
    if (mongo)
      await mongo.db
        .collection("entries")
        .insertOne({ id, name: id, joined, pool });
    else
      sqlite
        .prepare("INSERT INTO entries VALUES(?,?,?,?)")
        .run(id, id, joined, pool);
  }
  for (let i = 0; i < 10; i++)
    await insertEntry("p" + i, ROUNDS[0].start - 10000 + i, "championship");
  for (const r of ROUNDS) {
    await advance(env, r.start);
    const games = mongo
      ? await mongo.db
          .collection("games")
          .find({ round: r.id })
          .sort({ slot: 1 })
          .toArray()
      : sqlite
          .prepare("SELECT * FROM games WHERE round=? ORDER BY slot")
          .all(r.id);
    assert.equal(
      games.length,
      r.id <= 5 ? 5 : r.id === 6 ? 4 : r.id === 7 ? 2 : 1,
    );
    for (const g of games) {
      assert.ok(g.white && g.black);
      if (mongo)
        await mongo.db
          .collection("games")
          .updateOne(
            { id: g.id },
            { $set: { result: "white", winner: g.white } },
          );
      else
        sqlite
          .prepare("UPDATE games SET result='white',winner=white WHERE id=?")
          .run(g.id);
    }
    if (r.id === 5) {
      for (const id of ["late1", "late2"])
        await insertEntry(id, r.start + 1, "consolation");
      await advance(env, r.start + 2);
      await advance(env, r.start + 3);
      if (mongo) {
        const games = await mongo.db
          .collection("games")
          .find({ round: 0 })
          .toArray();
        assert.equal(games.length, 1);
        assert.equal(
          await mongo.db
            .collection("notices")
            .countDocuments({ game: games[0].id }),
          4,
        );
      } else {
        assert.equal(
          sqlite.prepare("SELECT COUNT(*) n FROM games WHERE round=0").get()?.n,
          1,
        );
        assert.equal(
          sqlite
            .prepare(
              "SELECT COUNT(*) n FROM notices WHERE game IN (SELECT id FROM games WHERE round=0)",
            )
            .get()?.n,
          4,
        );
      }
    }
  }
  const final = mongo
    ? await mongo.db.collection("games").findOne({ round: 8 })
    : sqlite.prepare("SELECT winner FROM games WHERE round=8").get();
  assert.ok(final?.winner);
});

test("emailed knockout PGN includes both games with the correct colours", () => {
  const r = ROUNDS[7],
    data = initial(r.start, r.end, r.slot);
  data.rapidMoves = ["e4", "e5"];
  data.moves = ["d4", "d5"];
  data.replay = true;
  const game: Game = {
    id: "final",
    round: 8,
    slot: 0,
    winner: "a",
    white: "b",
    black: "a",
    result: "black",
    data,
    version: 10,
  };
  const records = replayFile(game, "Bea", "Arun")
    .trim()
    .split(/(?=^\[Event\s)/m)
    .filter(Boolean);
  assert.equal(records.length, 2);
  const boards = records.map((file) => {
    const b = new Chess();
    b.loadPgn(file);
    return b;
  });
  assert.equal(boards[0].getHeaders().White, "Arun");
  assert.equal(boards[1].getHeaders().White, "Bea");
  assert.equal(boards[0].getHeaders().Result, "1/2-1/2");
  assert.equal(boards[1].getHeaders().Result, "0-1");
  assert.deepEqual(boards[0].history(), ["e4", "e5"]);
  assert.deepEqual(boards[1].history(), ["d4", "d5"]);
});
