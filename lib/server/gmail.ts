import { ORGANIZER } from "../tournament";

export type GmailSettings = {
  GMAIL_CLIENT_ID?: string;
  GMAIL_CLIENT_SECRET?: string;
  GMAIL_REFRESH_TOKEN?: string;
};
export function gmailReady(env: GmailSettings) {
  return Boolean(
    env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN,
  );
}
const encode = (s: string) =>
  btoa(
    Array.from(new TextEncoder().encode(s), (b) => String.fromCharCode(b)).join(
      "",
    ),
  );
const wrap = (s: string) => s.match(/.{1,76}/g)?.join("\r\n") ?? "";
export async function gmailSend(
  env: GmailSettings,
  to: string,
  subject: string,
  text: string,
  attachment?: { filename: string; content: string },
) {
  if (
    /[\r\n]/.test(to) ||
    (attachment && !/^[\w.-]+$/.test(attachment.filename))
  )
    throw Error("Invalid mail header");
  const token = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: env.GMAIL_CLIENT_ID!,
      client_secret: env.GMAIL_CLIENT_SECRET!,
      refresh_token: env.GMAIL_REFRESH_TOKEN!,
    }),
  });
  if (!token.ok) throw Error("Gmail authorization requires attention");
  const { access_token } = (await token.json()) as { access_token: string };
  const headers = [
    "From: Chess Star <" + ORGANIZER + ">",
    "To: " + to,
    "Subject: =?UTF-8?B?" + encode(subject) + "?=",
    "MIME-Version: 1.0",
  ];
  const plain = [
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap(encode(text)),
  ];
  if (attachment) {
    const boundary = "chess-" + crypto.randomUUID();
    headers.push(
      'Content-Type: multipart/mixed; boundary="' + boundary + '"',
      "",
      "--" + boundary,
      ...plain,
      "--" + boundary,
      "Content-Type: application/x-chess-pgn",
      'Content-Disposition: attachment; filename="' + attachment.filename + '"',
      "Content-Transfer-Encoding: base64",
      "",
      wrap(attachment.content),
      "--" + boundary + "--",
    );
  } else headers.push(...plain);
  const raw = encode(headers.join("\r\n"))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  const response = await fetch(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      headers: {
        Authorization: "Bearer " + access_token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ raw }),
    },
  );
  if (!response.ok) throw Error("Gmail could not send the message");
  const { id } = (await response.json()) as { id: string };
  if (!id) throw Error("Gmail did not return a message ID");
  return "gmail/" + id;
}
