import { createServer } from "node:http";
import { timingSafeEqual, createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { MongoClient } from "mongodb";
import { initialize, operations } from "./storage.mjs";

const hash = (value) => createHash("sha256").update(value).digest();

export function createGateway(client, db, secret) {
  if (!secret || secret.length < 32)
    throw new Error(
      "Set a random MONGO_GATEWAY_TOKEN of at least 32 characters.",
    );
  const expected = hash("Bearer " + secret);
  return createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(data));
    };
    if (req.method === "GET" && req.url === "/health") {
      try {
        await db.command({ ping: 1 }, { timeoutMS: 5000 });
        return send(200, { ready: true });
      } catch {
        return send(503, { ready: false });
      }
    }
    if (req.url !== "/v1/operations" || req.method !== "POST")
      return send(404, {});
    if (!timingSafeEqual(hash(req.headers.authorization ?? ""), expected))
      return send(401, {});
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 4 * 1024 * 1024) return send(413, {});
        chunks.push(chunk);
      }
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        return send(400, {});
      }
      const ops = body?.operations;
      if (!Array.isArray(ops) || !ops.length || ops.length > 32)
        return send(400, {});
      const known = operations(db);
      if (
        ops.some(
          (o) =>
            !o ||
            !Object.hasOwn(known, o.name) ||
            !["all", "first", "run"].includes(o.mode) ||
            !Array.isArray(o.args) ||
            o.args.some(
              (v) => v !== null && !["string", "number"].includes(typeof v),
            ),
        )
      )
        return send(400, {});
      async function execute(session) {
        const handlers = operations(db, session);
        const results = [];
        for (const op of ops) {
          const value = await handlers[op.name](...op.args);
          if (op.mode === "run") {
            results.push({
              meta: {
                changes:
                  value?.modifiedCount ??
                  value?.deletedCount ??
                  value?.insertedCount ??
                  0,
              },
            });
          } else if (op.mode === "all") {
            results.push({ results: value });
          } else {
            results.push(value ?? null);
          }
        }
        return results;
      }
      const result =
        ops.length === 1
          ? await execute(undefined)
          : await client.withSession((session) =>
              session.withTransaction(() => execute(session), {
                readConcern: { level: "snapshot" },
                writeConcern: { w: "majority" },
              }),
            );
      send(200, result);
    } catch (error) {
      console.error("MongoDB operation failed", error.codeName ?? error.name);
      send(error.code === 11000 ? 409 : 503, {
        error: "Database operation failed",
      });
    }
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const client = new MongoClient(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
    });
    const db = client.db(process.env.MONGODB_DB || "chess_star");
    await client.connect();
    await initialize(db);
    const server = createGateway(client, db, process.env.MONGO_GATEWAY_TOKEN);
    server.listen(Number(process.env.PORT || 8080), "0.0.0.0");
    process.on("SIGTERM", () => server.close(() => client.close()));
  } catch (error) {
    console.error(
      "MongoDB service startup failed. Check the URI, network access and secret settings.",
      error.name,
    );
    process.exit(1);
  }
}
