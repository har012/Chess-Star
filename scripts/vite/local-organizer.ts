import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdirSync, renameSync, writeFileSync, watch } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "vite";
import { sessionCookie } from "../../lib/server/access";
import { queries } from "../../lib/server/queries";
import { MongoStorage } from "../../lib/server/storage";
import { ORGANIZER } from "../../lib/tournament";

// Only the local MongoDB launcher enables this dev-server middleware.
export function localOrganizer(gateway: string, secret: string): Plugin {
  return {
    name: "local-chess-organizer",
    async configureServer(server) {
      const db = new MongoStorage(gateway, secret);
      await db
        .prepare(queries.ensureAccount)
        .bind(randomUUID(), ORGANIZER)
        .run();

      const dir = join(homedir(), ".chess-star");
      const shortcut = join(dir, "organizer.html");
      const endpoint = "/__local/organizer";
      const origin = "http://127.0.0.1:" + server.config.server.port;
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const mailWatcher = watch(dir, (_event, file) => {
        if (file === "gmail-sender.json") {
          mailWatcher.close();
          void server.restart();
        }
      });
      server.httpServer?.once("close", () => mailWatcher.close());
      let nonce: Buffer;
      function writeShortcut() {
        const next = randomBytes(32);
        const page = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="referrer" content="no-referrer"><title>Chess Star organizer</title>
<h1>Chess Star organizer</h1><p>Sign in as ${ORGANIZER} on this computer.</p>
<form method="post" action="${origin}${endpoint}">
<input type="hidden" name="key" value="${next.toString("hex")}">
<button type="submit">Sign in to Chess Star</button></form></html>`;
        const temp = join(dir, randomUUID() + ".tmp");
        writeFileSync(temp, page, { mode: 0o600, flag: "wx" });
        renameSync(temp, shortcut);
        nonce = next;
      }
      writeShortcut();
      server.middlewares.use(async (req, res, next) => {
        if (req.url !== endpoint) return next();
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Referrer-Policy", "no-referrer");
        if (
          req.method !== "POST" ||
          req.socket.remoteAddress !== "127.0.0.1" ||
          req.headers.host !== new URL(origin).host ||
          (req.headers.origin && req.headers.origin !== "null") ||
          req.headers["content-type"] !== "application/x-www-form-urlencoded" ||
          Number(req.headers["content-length"]) !== 68
        ) {
          res
            .writeHead(403)
            .end("Open the organizer shortcut on your computer.");
          return;
        }
        try {
          let body = "";
          for await (const chunk of req) {
            body += chunk.toString();
            if (body.length > 68) break;
          }
          if (
            !/^key=[a-f0-9]{64}$/.test(body) ||
            !timingSafeEqual(nonce, Buffer.from(body.slice(4), "hex"))
          ) {
            res.writeHead(403).end("Reopen the organizer shortcut to sign in.");
            return;
          }
          writeShortcut();
          const cookie = await sessionCookie(
            new Request(origin),
            db,
            ORGANIZER,
            Date.now(),
          );
          res.writeHead(303, { Location: "/", "Set-Cookie": cookie }).end();
        } catch {
          res
            .writeHead(503)
            .end(
              "Reconnect the local database and reopen the organizer shortcut.",
            );
        }
      });
    },
  };
}
