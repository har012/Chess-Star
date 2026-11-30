// Each integration test owns an isolated database on a local replica set.
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { MongoClient } from "mongodb";
import { createGateway } from "./server.mjs";
import { initialize } from "./storage.mjs";

export async function testDatabase(uri) {
  if (!/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\//.test(uri))
    throw Error("Use a local MongoDB replica set for tests.");
  const client = await new MongoClient(uri).connect();
  const db = client.db("chess_test_" + randomUUID().replaceAll("-", ""));
  await initialize(db);
  const token = randomBytes(32).toString("hex");
  const server = createGateway(client, db, token).listen(0, "127.0.0.1");
  await once(server, "listening");
  const endpoint = "http://127.0.0.1:" + server.address().port;
  return {
    db,
    endpoint,
    token,
    async close() {
      const closed = once(server, "close");
      server.close();
      server.closeIdleConnections();
      await closed;
      try {
        await db.dropDatabase();
      } finally {
        await client.close();
      }
    },
  };
}
