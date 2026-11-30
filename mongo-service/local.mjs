import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { MongoClient } from "mongodb";
import { initialize } from "./storage.mjs";
import { createGateway } from "./server.mjs";

const dbName = process.env.MONGODB_DB || "chess_star";
const uri = process.env.MONGODB_URI || parseEnv(
  await readFile(new URL("./.env", import.meta.url), "utf8")
).MONGODB_URI;
if (!uri) throw new Error("Set MONGODB_URI in mongo-service/.env.");
const client = new MongoClient(uri, {
  serverSelectionTimeoutMS: 10000,
});
try {
  await client.connect();
  const db = client.db(dbName);
  await initialize(db);
  const token = randomBytes(32).toString("hex");
  const server = createGateway(client, db, token);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const vars = { ...process.env };
  delete vars.MONGODB_URI;
  vars.CHESS_LOCAL_GATEWAY = "http://127.0.0.1:" + server.address().port;
  vars.CHESS_LOCAL_TOKEN = token;
  const root = fileURLToPath(new URL("../", import.meta.url));
  console.log("MongoDB connected. Using database " + dbName + ".");
  const frontend = spawn(
    process.execPath,
    ["scripts/run-framework.mjs", "dev"],
    { cwd: root, stdio: "inherit", env: vars },
  );
  for (const sig of ["SIGINT", "SIGTERM"])
    process.once(sig, () => frontend.kill());
  const timer = setInterval(async () => {
    try {
      const response = await fetch("http://127.0.0.1:5173/api/chess/state", {
        signal: AbortSignal.timeout(45000),
      });
      await response.body?.cancel();
    } catch {
      /* The dev server can restart during local edits. */
    }
  }, 60000);
  const [code] = await once(frontend, "exit");
  clearInterval(timer);
  server.close();
  process.exitCode = code ?? 0;
} catch (error) {
  console.error(
    "Local startup failed. Check the Atlas database user, network access and Node version.",
    error.codeName ?? error.name,
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
