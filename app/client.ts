import type { Entry, Summary } from "../lib/tournament";
import type { Game } from "../lib/server/game";

export type User = { id: string; email: string; admin: boolean };
export type PlayerRank = {
  id: string;
  name: string;
  points: number;
  wins: number;
  played: number;
  buchholz: number;
};
export type Named = {
  whiteName: string | null;
  blackName: string | null;
  winnerName: string | null;
};
export type MyMatch = Named &
  Pick<Summary, "id" | "round" | "white" | "black" | "result" | "winner"> & {
    scheduled: number;
    started: boolean;
    reason: string;
  };
export type TournamentState = {
  now: number;
  user: User | null;
  me: Entry | null;
  mailReady: boolean;
  published: number[];
  standings: PlayerRank[];
  bracket: (Summary & Named)[];
  mine: MyMatch[];
};
export type BoardData = Game & {
  awaitingReceipt: boolean;
  whiteName: string;
  blackName: string;
  now: number;
};
export type AdminData = {
  failedReplays: number;
  guests: string[];
  reports: {
    id: string;
    game: string;
    name: string;
    note: string;
    resolution: string | null;
  }[];
  queued: number;
  mailReady: boolean;
};
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await fetch("/api/chess/" + path, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    ...(body
      ? {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  let value;
  try {
    value = await response.json();
  } catch {
    throw new ApiError(
      response.status,
      "Could not reach the tournament server. Please try again.",
    );
  }
  if (!response.ok) {
    const reason =
      value &&
      typeof value === "object" &&
      "error" in value &&
      typeof value.error === "string"
        ? value.error
        : "The request could not be completed.";
    throw new ApiError(response.status, reason);
  }
  return value as T;
}
export const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "The request could not be completed.";
