// The service accepts only these named tournament operations from the site's server.
export const keys = {
  accounts: "id",
  challenges: "ticket",
  disputes: "id",
  entries: "id",
  games: "id",
  guests: "email",
  notices: "id",
  rate_limits: "key",
  replay_delivery: "id",
  rounds: "id",
  sessions: "token",
};

export async function initialize(db) {
  for (const [table, field] of Object.entries(keys))
    await db.collection(table).createIndex({ [field]: 1 }, { unique: true });
  for (const table of ["accounts", "challenges"])
    await db.collection(table).createIndex({ email: 1 }, { unique: true });
  const games = db.collection("games");
  await games.createIndex({ round: 1, slot: 1 }, { unique: true });
  await games.createIndex({ white: 1 });
  await games.createIndex({ black: 1 });
  await db.collection("replay_delivery").createIndex({ state: 1, next: 1 });
  await db.collection("replay_delivery").createIndex({ game: 1, revision: 1 });
  await db.collection("notices").createIndex({ due: 1 });
}

const publicFields = { _id: 0 };
const idOnly = { _id: 0, id: 1 };
const order = { round: 1, slot: 1 };
const candidates = {
  result: { $ne: null },
  white: { $ne: null },
  black: { $ne: null },
  "data.replayPurgedAt": null,
};

export function operations(db, session) {
  const options = { session };
  const after = { session, returnDocument: "after", projection: publicFields };
  const collection = (name) => db.collection(name);
  const find = (name, filter = {}, sort = {}, projection = publicFields) =>
    collection(name).find(filter, { session, projection }).sort(sort);
  const one = (name, filter, projection = publicFields) =>
    collection(name).findOne(filter, { session, projection });
  const update = (name, filter, values) =>
    collection(name).updateOne(filter, { $set: values }, options);
  const change = (name, filter, update) =>
    collection(name).findOneAndUpdate(filter, update, after);
  const add = (name, filter, document) =>
    collection(name).updateOne(
      filter,
      { $setOnInsert: document },
      { session, upsert: true },
    );
  const remove = (name, filter) => collection(name).deleteMany(filter, options);
  const count = async (name, filter = {}) => ({
    n: await collection(name).countDocuments(filter, options),
  });
  const gameRows = async (filter) =>
    (await find("games", filter, order).toArray()).map(storedGame);
  const currentStamp = (id, stamp) =>
    one("games", { id, "data.stamp": stamp }, idOnly);
  const enqueueNotices = async (json) => {
    const notices = JSON.parse(json);
    if (notices.length)
      await collection("notices").bulkWrite(
        notices.map((n) => ({
          updateOne: {
            filter: { id: n.id },
            update: {
              $setOnInsert: { ...n, lease: 0, obsolete: 0, provider_id: null },
            },
            upsert: true,
          },
        })),
        options,
      );
  };
  async function enqueueReplays(side) {
    const games = find(
      "games",
      candidates,
      {},
      { ...idOnly, white: 1, black: 1, version: 1 },
    );
    for await (const g of games) {
      const id = [g.id, g.version, g[side]].join("/");
      await add(
        "replay_delivery",
        { id },
        {
          id,
          game: g.id,
          player: g[side],
          revision: g.version,
          state: "pending",
          next: 0,
          attempt: 0,
          provider: null,
        },
      );
    }
  }
  function storedGame(game) {
    return game && { ...game, data: JSON.stringify(game.data) };
  }
  return {
    findGuest: (email) => one("guests", { email }),
    sessionAccount: async (token, now) => {
      const s = await one("sessions", { token, expires: { $gt: now } });
      return s && one("accounts", { id: s.user });
    },
    countAttempt: (key, expires) =>
      collection("rate_limits").findOneAndUpdate(
        { key },
        { $inc: { count: 1 }, $setOnInsert: { expires } },
        { ...after, upsert: true },
      ),
    storeChallenge: async (ticket, email, digest, created, expires, cutoff) => {
      const row = { ticket, email, digest, created, expires, attempts: 5 };
      const result = await add("challenges", { email }, row);
      if (result.upsertedCount) return row;
      return change(
        "challenges",
        { email, created: { $lte: cutoff } },
        { $set: row },
      );
    },
    discardChallenge: (ticket) => remove("challenges", { ticket }),
    tryChallenge: (ticket, now) =>
      change(
        "challenges",
        { ticket, attempts: { $gt: 0 }, expires: { $gt: now } },
        { $inc: { attempts: -1 } },
      ),
    consumeChallenge: (ticket) =>
      collection("challenges").findOneAndDelete(
        { ticket },
        { session, projection: { ticket: 1, _id: 0 } },
      ),
    ensureAccount: (id, email) => add("accounts", { email }, { id, email }),
    createSession: async (token, expires, email) => {
      const account = await one("accounts", { email });
      return collection("sessions").insertOne(
        { token, expires, user: account.id },
        options,
      );
    },
    deleteSession: (token) => remove("sessions", { token }),
    rounds: () => find("rounds", {}, { id: 1 }, idOnly).toArray(),
    roundIds: () => find("rounds", {}, {}, idOnly).toArray(),
    heartbeat: () => one("rate_limits", { key: "cron-heartbeat" }),
    lastRun: () => one("rate_limits", { key: "director" }),
    recordHeartbeat: (count, expires) =>
      collection("rate_limits").updateOne(
        { key: "cron-heartbeat" },
        { $set: { count, expires } },
        { session, upsert: true },
      ),
    pendingNotices: () =>
      count("notices", { $or: [{ provider_id: null }, { obsolete: 1 }] }),
    myGames: (white, black) => gameRows({ $or: [{ white }, { black }] }),
    playerNames: (white, black) =>
      find(
        "entries",
        { id: { $in: [white, black] } },
        {},
        { ...idOnly, name: 1 },
      ).toArray(),
    guests: () =>
      find("guests", {}, { email: 1 }, { _id: 0, email: 1 }).toArray(),
    reports: () =>
      collection("disputes")
        .aggregate(
          [
            { $sort: { created: -1 } },
            {
              $lookup: {
                from: "entries",
                localField: "player",
                foreignField: "id",
                as: "entry",
              },
            },
            { $unwind: "$entry" },
            { $limit: 100 },
            {
              $project: {
                _id: 0,
                id: 1,
                game: 1,
                note: 1,
                resolution: 1,
                name: "$entry.name",
              },
            },
          ],
          options,
        )
        .toArray(),
    noticeCount: () => count("notices"),
    failedReplays: () => count("replay_delivery", { state: "failed" }),
    removeGuest: (email) => remove("guests", { email }),
    addGuest: (email, added) => add("guests", { email }, { email, added }),
    resolveReport: (resolution, id) =>
      change("disputes", { id, resolution: null }, { $set: { resolution } }),
    retryReplays: () =>
      collection("replay_delivery").updateMany(
        { state: "failed" },
        {
          $set: { state: "pending", provider: null, next: 0 },
          $inc: { attempt: 1 },
        },
        options,
      ),
    addEntry: (id, name, joined, pool) =>
      add("entries", { id }, { id, name, joined, pool }),
    openReport: (game, player) =>
      one("disputes", { game, player, resolution: null }, idOnly),
    addReport: (id, game, player, note, created) =>
      collection("disputes").insertOne(
        { id, game, player, note, created, resolution: null },
        options,
      ),
    entries: () => find("entries", {}, { joined: 1, id: 1 }).toArray(),
    summaries: () =>
      find("games", {}, order, {
        ...idOnly,
        round: 1,
        slot: 1,
        white: 1,
        black: 1,
        result: 1,
        winner: 1,
      }).toArray(),
    game: async (id) => storedGame(await one("games", { id })),
    gameRevision: async (id, version) =>
      storedGame(await one("games", { id, version })),
    addNotices: enqueueNotices,
    addGuardedNotices: async (json, id, stamp) => {
      if (await currentStamp(id, stamp)) await enqueueNotices(json);
    },
    updateGame: (white, black, result, winner, data, id, version) =>
      collection("games").updateOne(
        { id, version },
        {
          $set: { white, black, result, winner, data: JSON.parse(data) },
          $inc: { version: 1 },
        },
        options,
      ),
    cancelNotices: async (game, id, stamp) => {
      if (await currentStamp(id, stamp))
        return collection("notices").updateMany(
          { game },
          { $set: { obsolete: 1 } },
          options,
        );
    },
    addGames: (json) =>
      collection("games").insertMany(JSON.parse(json), options),
    createRound: (id, published) =>
      collection("rounds").insertOne({ id, published }, options),
    publishedRound: (id) => one("rounds", { id }, idOnly),
    waitingConsolation: async () => {
      const assigned = await find(
        "games",
        { round: 0 },
        {},
        { white: 1, black: 1, _id: 0 },
      ).toArray();
      return find(
        "entries",
        {
          pool: "consolation",
          id: { $nin: assigned.flatMap((g) => [g.white, g.black]) },
        },
        { joined: 1, id: 1 },
        idOnly,
      )
        .limit(2)
        .toArray();
    },
    addConsolation: async (id, white, black, data) => {
      const players = { $in: [white, black] };
      if (
        await one(
          "games",
          { round: 0, $or: [{ white: players }, { black: players }] },
          idOnly,
        )
      )
        return;
      const last = await find("games", { round: 0 }, { slot: -1 }, { slot: 1 })
        .limit(1)
        .next();
      return collection("games").insertOne(
        {
          id,
          white,
          black,
          data: JSON.parse(data),
          round: 0,
          slot: (last?.slot ?? -1) + 1,
          winner: null,
          result: null,
          version: 0,
        },
        options,
      );
    },
    openGames: () => gameRows({ result: null }),
    dueNotices: (now, scheduleAhead, due) =>
      collection("notices")
        .aggregate(
          [
            {
              $match: {
                lease: { $lte: now },
                $or: [
                  { obsolete: 1 },
                  ...(scheduleAhead ? [{ provider_id: null }] : []),
                  { due: { $lte: due } },
                ],
              },
            },
            { $sort: { obsolete: -1, due: 1 } },
            {
              $lookup: {
                from: "accounts",
                localField: "recipient",
                foreignField: "id",
                as: "account",
              },
            },
            { $unwind: "$account" },
            { $limit: 24 },
            { $set: { email: "$account.email" } },
            { $unset: ["account", "_id"] },
          ],
          options,
        )
        .toArray(),
    claimNotice: (lease, id, now) =>
      change("notices", { id, lease: { $lte: now } }, { $set: { lease } }),
    scheduleNotice: (provider_id, id) =>
      update("notices", { id }, { provider_id, lease: 0 }),
    removeNotice: (id) => remove("notices", { id }),
    leaseDirector: async (expires, now) => {
      const key = "director";
      if (
        (await add("rate_limits", { key }, { key, count: 0, expires }))
          .upsertedCount
      )
        return { key };
      return change(
        "rate_limits",
        { key, expires: { $lte: now } },
        { $set: { expires } },
      );
    },
    expireSessions: (now) => remove("sessions", { expires: { $lte: now } }),
    expireChallenges: (now) => remove("challenges", { expires: { $lte: now } }),
    expireLimits: (now) =>
      remove("rate_limits", {
        expires: { $lte: now },
        key: { $ne: "director" },
      }),
    completeDirector: (count, expires) =>
      update("rate_limits", { key: "director", expires }, { count }),
    enqueueWhiteReplay: () => enqueueReplays("white"),
    enqueueBlackReplay: () => enqueueReplays("black"),
    dueReplays: async (now) => {
      const jobs = [];
      const cursor = find(
        "replay_delivery",
        { state: "pending", next: { $lte: now } },
        { next: 1 },
      );
      try {
        for await (const r of cursor) {
          const g = await one(
            "games",
            { id: r.game, version: r.revision },
            { ...idOnly, white: 1, black: 1 },
          );
          if (!g) continue;
          const a = await one("accounts", { id: r.player });
          const w = await one("entries", { id: g.white }),
            b = await one("entries", { id: g.black });
          if (a && w && b)
            jobs.push({
              ...r,
              email: a.email,
              white_name: w.name,
              black_name: b.name,
            });
          if (jobs.length === 12) break;
        }
      } finally {
        await cursor.close();
      }
      return jobs;
    },
    claimReplay: (next, id, now) =>
      change(
        "replay_delivery",
        { id, state: "pending", next: { $lte: now } },
        { $set: { next } },
      ),
    scheduleReplay: (provider, next, id, lease) =>
      update("replay_delivery", { id, next: lease }, { provider, next }),
    awaitingPlayer: (id) =>
      one("replay_delivery", { id, state: "awaiting" }, idOnly),
    awaitPlayer: (provider, next, id, lease) =>
      update(
        "replay_delivery",
        { id, next: lease },
        { state: "awaiting", provider, next },
      ),
    confirmPlayer: (id) =>
      update(
        "replay_delivery",
        { id, state: "awaiting" },
        { state: "delivered" },
      ),
    resendPlayer: (id, now) =>
      collection("replay_delivery").updateOne(
        { id, state: "awaiting", next: { $lte: now } },
        { $set: { state: "pending", provider: null }, $inc: { attempt: 1 } },
        options,
      ),
    updateReplay: (state, next, id, lease) =>
      update("replay_delivery", { id, next: lease }, { state, next }),
    purgeReplays: async (now) => {
      for await (const g of find(
        "games",
        candidates,
        {},
        { ...idOnly, version: 1, white: 1, black: 1 },
      )) {
        const players = await collection("replay_delivery").distinct(
          "player",
          {
            game: g.id,
            revision: g.version,
            state: "delivered",
            player: { $in: [g.white, g.black] },
          },
          options,
        );
        if (players.length === 2)
          await collection("games").updateOne(
            { id: g.id, version: g.version },
            {
              $inc: { version: 1 },
              $set: {
                "data.moves": [],
                "data.rapidMoves": null,
                "data.ready": [],
                "data.proposal": null,
                "data.replayPurgedAt": now,
              },
            },
            options,
          );
      }
    },
    removeOldReceipts: async () => {
      for await (const r of find("replay_delivery")) {
        if (!(await one("games", { id: r.game, version: r.revision }, idOnly)))
          await remove("replay_delivery", { id: r.id });
      }
    },
  };
}
