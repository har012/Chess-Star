import { DOMAINS, MINUTE, ORGANIZER } from "../tournament";

export type Runtime = {
  DB: D1Database;
  RESEND_API_KEY?: string;
  MAIL_FROM?: string;
  SITE_ORIGIN?: string;
  JOB_TOKEN?: string;
};
export type Account = { id: string; email: string };
export class Problem extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function reject(status: number, message: string): never {
  throw new Problem(status, message);
}
export const sql = (
  db: D1Database,
  query: string,
  ...args: (string | number | null)[]
) => db.prepare(query).bind(...args);
export async function rows<T>(statement: D1PreparedStatement) {
  return (await statement.all<T>()).results;
}
export const normalize = (value: unknown) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";
export const validEmail = (email: string) =>
  email.length <= 254 &&
  /^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email);
export async function eligible(db: D1Database, email: string) {
  if (!validEmail(email)) return false;
  return (
    email === ORGANIZER ||
    DOMAINS.includes(email.split("@")[1]) ||
    !!(await sql(db, "SELECT 1 FROM guests WHERE email=?", email).first())
  );
}
export function token() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
async function digest(value: string) {
  const data = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(data), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
function cookieValue(request: Request, key: string) {
  return (
    (request.headers.get("Cookie") ?? "")
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(key + "="))
      ?.slice(key.length + 1) ?? ""
  );
}
export function cookie(
  request: Request,
  name: string,
  value: string,
  seconds: number,
) {
  return (
    name +
    "=" +
    value +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
    seconds +
    (new URL(request.url).protocol === "https:" ? "; Secure" : "")
  );
}
export function json(data: unknown, status = 200, cookies: string[] = []) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(JSON.stringify(data), { status, headers });
}
export async function account(request: Request, env: Runtime, now: number) {
  const raw = cookieValue(request, "chess_session");
  if (!/^[a-f0-9]{64}$/.test(raw)) return null;
  const user = await sql(
    env.DB,
    "SELECT a.id,a.email FROM sessions s JOIN accounts a ON s.user=a.id WHERE s.token=? AND s.expires>?",
    await digest(raw),
    now,
  ).first<Account>();
  return user && (await eligible(env.DB, user.email)) ? user : null;
}
export function checkMailer(env: Runtime) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM)
    reject(
      503,
      "Email delivery is awaiting organizer setup. Please try again once the tournament sender is connected.",
    );
}
export async function sendMail(
  env: Runtime,
  to: string,
  subject: string,
  body: string,
  key: string,
  scheduledAt?: number,
  attachment?: { filename: string; content: string },
) {
  checkMailer(env);
  const request: RequestInit = {
    method: "POST",
    headers: {
      Authorization: "Bearer " + env.RESEND_API_KEY,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [to],
      subject,
      text: body,
      reply_to: ORGANIZER,
      ...(attachment ? { attachments: [attachment] } : {}),
      ...(scheduledAt
        ? { scheduled_at: new Date(scheduledAt).toISOString() }
        : {}),
    }),
  };
  let response = await fetch("https://api.resend.com/emails", request);
  if (response.status === 429) {
    const seconds = Math.max(
      1,
      Number(response.headers.get("retry-after") || 1),
    );
    if (seconds <= 3) {
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      response = await fetch("https://api.resend.com/emails", request);
    }
  }
  if (!response.ok)
    reject(
      503,
      "The email provider could not accept this message. Check the sender configuration or try again shortly.",
    );
  const receipt = (await response.json()) as { id?: string };
  if (!receipt.id)
    reject(503, "The email provider could not confirm delivery.");
  return receipt.id;
}
export async function cancelMail(env: Runtime, id: string) {
  const response = await fetch(
    "https://api.resend.com/emails/" + encodeURIComponent(id) + "/cancel",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY },
    },
  );
  if (!response.ok && response.status !== 404 && response.status !== 409)
    reject(503, "The scheduled email could not be updated.");
}
async function rateLimit(
  db: D1Database,
  key: string,
  now: number,
  maximum: number,
  window: number,
) {
  const bucket = Math.floor(now / window);
  const row = await sql(
    db,
    "INSERT INTO rate_limits(key,count,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count",
    await digest(bucket + "|" + key),
    (bucket + 1) * window,
  ).first<{ count: number }>();
  if (!row || row.count > maximum)
    reject(429, "Too many attempts. Please try again later.");
}
export async function requestCode(
  req: Request,
  env: Runtime,
  input: Record<string, unknown>,
  now: number,
) {
  const email = normalize(input.email);
  if (!(await eligible(env.DB, email)))
    reject(
      403,
      "Use a college email from one of the three listed domains, or ask the organizer to approve this address.",
    );
  checkMailer(env);
  await rateLimit(env.DB, "send:" + email, now, 6, 60 * MINUTE);
  const ip = req.headers.get("CF-Connecting-IP");
  if (ip) await rateLimit(env.DB, "send-ip:" + ip, now, 60, 60 * MINUTE);
  const ticket = token();
  let random = 0;
  do {
    random = crypto.getRandomValues(new Uint32Array(1))[0];
  } while (random >= 4294000000);
  const code = String(random % 1000000).padStart(6, "0"),
    ticketHash = await digest(ticket);
  const saved = await sql(
    env.DB,
    "INSERT INTO challenges(ticket,email,digest,attempts,created,expires) VALUES(?,?,?,5,?,?) ON CONFLICT(email) DO UPDATE SET ticket=excluded.ticket,digest=excluded.digest,attempts=5,created=excluded.created,expires=excluded.expires WHERE challenges.created<=? RETURNING ticket",
    ticketHash,
    email,
    await digest(ticket + "|" + code),
    now,
    now + 10 * MINUTE,
    now - MINUTE,
  ).first();
  if (!saved)
    reject(
      429,
      "A code was requested recently. Wait one minute before trying again.",
    );
  try {
    await sendMail(
      env,
      email,
      "Your Chess Star sign-in code",
      code +
        " is your IIT Roorkee Chess Star sign-in code. It expires in 10 minutes. Enter it in the browser where you requested it.",
      "otp-" + ticketHash,
    );
  } catch (error) {
    await sql(
      env.DB,
      "DELETE FROM challenges WHERE ticket=?",
      ticketHash,
    ).run();
    throw error;
  }
  return json({ ok: true }, 200, [cookie(req, "chess_ticket", ticket, 600)]);
}
export async function verifyCode(
  req: Request,
  env: Runtime,
  input: Record<string, unknown>,
  now: number,
) {
  const ticket = cookieValue(req, "chess_ticket"),
    code = String(input.code ?? "");
  const invalid = () =>
    reject(
      400,
      "That code has expired or is incorrect. Check the six digits or request a fresh code.",
    );
  if (!/^[a-f0-9]{64}$/.test(ticket) || !/^\d{6}$/.test(code)) return invalid();
  const hash = await digest(ticket);
  const challenge = await sql(
    env.DB,
    "UPDATE challenges SET attempts=attempts-1 WHERE ticket=? AND attempts>0 AND expires>? RETURNING email,digest",
    hash,
    now,
  ).first<{ email: string; digest: string }>();
  if (!challenge || challenge.digest !== (await digest(ticket + "|" + code)))
    return invalid();
  if (!(await eligible(env.DB, challenge.email)))
    reject(403, "This address is no longer approved.");
  const deleted = await sql(
    env.DB,
    "DELETE FROM challenges WHERE ticket=? RETURNING ticket",
    hash,
  ).first();
  if (!deleted) return invalid();
  const raw = token();
  await env.DB.batch([
    sql(
      env.DB,
      "INSERT INTO accounts(id,email) VALUES(?,?) ON CONFLICT(email) DO NOTHING",
      crypto.randomUUID(),
      challenge.email,
    ),
    sql(
      env.DB,
      "INSERT INTO sessions(token,user,expires) SELECT ?,id,? FROM accounts WHERE email=?",
      await digest(raw),
      now + 30 * 24 * 60 * MINUTE,
      challenge.email,
    ),
  ]);
  return json({ ok: true }, 200, [
    cookie(req, "chess_session", raw, 30 * 86400),
    cookie(req, "chess_ticket", "", 0),
  ]);
}
export async function signOut(req: Request, env: Runtime) {
  await sql(
    env.DB,
    "DELETE FROM sessions WHERE token=?",
    await digest(cookieValue(req, "chess_session")),
  ).run();
  return json({ ok: true }, 200, [cookie(req, "chess_session", "", 0)]);
}
