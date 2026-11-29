import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const guests = sqliteTable("guests", {
  email: text("email").primaryKey(),
  added: integer("added").notNull(),
});
export const replayDelivery = sqliteTable(
  "replay_delivery",
  {
    id: text("id").primaryKey(),
    game: text("game").notNull(),
    player: text("player").notNull(),
    revision: integer("revision").notNull(),
    provider: text("provider"),
    state: text("state").notNull(),
    next: integer("next").notNull(),
    attempt: integer("attempt").notNull().default(0),
  },
  (t) => [
    index("replay_due").on(t.state, t.next),
    index("replay_game").on(t.game, t.revision),
  ],
);
export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
});
export const sessions = sqliteTable("sessions", {
  token: text("token").primaryKey(),
  user: text("user").notNull(),
  expires: integer("expires").notNull(),
});
export const challenges = sqliteTable("challenges", {
  ticket: text("ticket").primaryKey(),
  email: text("email").notNull().unique(),
  digest: text("digest").notNull(),
  attempts: integer("attempts").notNull(),
  created: integer("created").notNull(),
  expires: integer("expires").notNull(),
});
export const limits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  expires: integer("expires").notNull(),
});
export const entries = sqliteTable("entries", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  joined: integer("joined").notNull(),
  pool: text("pool").notNull(),
});
export const rounds = sqliteTable("rounds", {
  id: integer("id").primaryKey(),
  published: integer("published").notNull(),
});
export const games = sqliteTable(
  "games",
  {
    id: text("id").primaryKey(),
    round: integer("round").notNull(),
    slot: integer("slot").notNull(),
    white: text("white"),
    black: text("black"),
    winner: text("winner"),
    result: text("result"),
    data: text("data").notNull(),
    version: integer("version").notNull(),
  },
  (table) => [
    uniqueIndex("round_slot").on(table.round, table.slot),
    index("game_white").on(table.white),
    index("game_black").on(table.black),
  ],
);
export const notices = sqliteTable(
  "notices",
  {
    id: text("id").primaryKey(),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    game: text("game"),
    appointment: integer("appointment"),
    due: integer("due").notNull(),
    providerId: text("provider_id"),
    lease: integer("lease").notNull().default(0),
    obsolete: integer("obsolete").notNull().default(0),
  },
  (t) => [index("notices_due").on(t.due)],
);
export const disputes = sqliteTable("disputes", {
  id: text("id").primaryKey(),
  game: text("game").notNull(),
  player: text("player").notNull(),
  note: text("note").notNull(),
  created: integer("created").notNull(),
  resolution: text("resolution"),
});
