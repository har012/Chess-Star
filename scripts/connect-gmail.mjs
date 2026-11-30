import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { readFile, writeFile, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";

const dir = join(homedir(), ".chess-star");
const mailbox = "gensec.sports.sre@iitr.ac.in";
const { installed } = JSON.parse(
  await readFile(join(dir, "gmail-client.json"), "utf8"),
);
if (!installed?.client_id || !installed?.client_secret)
  throw Error("A Desktop app client JSON is required.");
const state = randomBytes(32).toString("hex");
const verifier = randomBytes(48).toString("base64url");
const sendScope = "https://www.googleapis.com/auth/gmail.send";
let busy = false;
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  const url = new URL(req.url, origin);
  if (req.headers.host !== new URL(origin).host || req.method !== "GET")
    return res.writeHead(400).end();
  if (url.pathname === "/connect") {
    const google = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    google.search = new URLSearchParams({
      client_id: installed.client_id,
      redirect_uri: origin + "/callback",
      response_type: "code",
      scope: "openid email " + sendScope,
      state,
      access_type: "offline",
      prompt: "consent",
      login_hint: mailbox,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    }).toString();
    return res.writeHead(302, { Location: google.href }).end();
  }
  if (
    url.pathname !== "/callback" ||
    url.searchParams.get("state") !== state ||
    busy
  )
    return res.writeHead(400).end();
  busy = true;
  try {
    const code = url.searchParams.get("code");
    if (!code) throw Error("Google authorization was declined or restricted.");
    const exchange = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: installed.client_id,
        client_secret: installed.client_secret,
        code,
        redirect_uri: origin + "/callback",
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
    });
    const tokens = await exchange.json();
    if (
      !exchange.ok ||
      !tokens.refresh_token ||
      !tokens.scope?.split(" ").includes(sendScope)
    )
      throw Error("Google did not grant offline sending access.");
    const identity = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      { headers: { Authorization: "Bearer " + tokens.access_token } },
    );
    const user = await identity.json();
    if (
      !identity.ok ||
      user.email_verified !== true ||
      user.email?.toLowerCase() !== mailbox
    )
      throw Error("Please authorize the official sports secretary account.");
    const tmp = join(dir, "gmail-" + state + ".tmp");
    await writeFile(
      tmp,
      JSON.stringify({
        GMAIL_CLIENT_ID: installed.client_id,
        GMAIL_CLIENT_SECRET: installed.client_secret,
        GMAIL_REFRESH_TOKEN: tokens.refresh_token,
        MAIL_FROM: mailbox,
      }),
      { mode: 0o600, flag: "wx" },
    );
    await rename(tmp, join(dir, "gmail-sender.json"));
    res.end("Chess Star is authorized. You can close this tab.");
    console.log("Gmail authorized for the organizer.");
    server.close();
  } catch (error) {
    busy = false;
    res
      .writeHead(400)
      .end(
        "Authorization incomplete. Reopen the local connection link. " +
          error.message,
      );
  }
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
console.log(origin + "/connect");
const timeout = setTimeout(() => {
  console.error("The Gmail link expired. Re-run the connection command for a fresh link.");
  process.exitCode = 1;
  server.close();
}, 30 * 60 * 1000);
timeout.unref();
server.once("close", () => clearTimeout(timeout));
