import { Problem, type Runtime } from "./access";
import { queries } from "./queries";

type Value = string | number | null;
export interface Statement {
  bind(...args: Value[]): Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface Storage {
  prepare(query: string): Statement;
  batch(statements: Statement[]): Promise<{ meta: { changes: number } }[]>;
}

type Command = { name: string; args: Value[]; mode: "run" | "first" | "all" };
const names = new Map<string, string>(
  Object.entries(queries).map(([name, query]) => [query, name]),
);

// Keep only a timestamp across Worker requests. Each request owns its own fetch.
let readyOrigin = "";
let lastReady = 0;

function unavailable(detail: string): never {
  lastReady = 0;
  console.error("MongoDB gateway unavailable", detail);
  throw new Problem(503, "Chess Star could not reach the tournament database. Please try again in a minute.");
}

async function waitForGateway(endpoint: URL) {
  if (readyOrigin === endpoint.origin && Date.now() - lastReady < 5 * 60_000) return;
  const health = new URL("/health", endpoint);
  const signal = AbortSignal.timeout(75_000);
  let detail = "Readiness check timed out";
  let delay = 1000;
  while (!signal.aborted) {
    try {
      const res = await fetch(health, { redirect: "manual", cache: "no-store", signal });
      if (res.ok && (await res.json() as { ready?: boolean }).ready === true) {
        readyOrigin = endpoint.origin;
        lastReady = Date.now();
        return;
      }
      detail = "Readiness check returned " + res.status;
      await res.body?.cancel().catch(() => {});
      if (res.status >= 300 && res.status < 500 && res.status !== 429) break;
    } catch {
      detail = "Readiness check could not reach the gateway";
    }
    if (!signal.aborted) await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay * 2, 8000);
  }
  unavailable(detail);
}

export class MongoStorage implements Storage {
  constructor(
    private origin: string,
    private token: string,
  ) {}
  async execute(commands: Command[]) {
    const endpoint = new URL("/v1/operations", this.origin);
    const local =
      endpoint.protocol === "http:" && endpoint.hostname === "127.0.0.1";
    if ((!local && endpoint.protocol !== "https:") || !this.token)
      throw Error("MongoDB gateway settings are incomplete.");
    if (!local) await waitForGateway(endpoint);
    // Only readiness checks are retried. An interrupted write may already have committed.
    const res = await fetch(endpoint, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(90000),
      headers: {
        Authorization: "Bearer " + this.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ operations: commands }),
    }).catch(() => unavailable("Operation request failed"));
    if (res.status >= 500) unavailable("Operation returned " + res.status);
    if (!res.ok) throw Error("MongoDB gateway returned " + res.status);
    if (!local) {
      readyOrigin = endpoint.origin;
      lastReady = Date.now();
    }
    return (await res.json()) as unknown[];
  }
  prepare(query: string) {
    const name = names.get(query);
    if (!name) throw Error("Unregistered tournament database operation.");
    return new MongoStatement(this, name, []);
  }
  async batch(statements: MongoStatement[]) {
    return (await this.execute(statements.map((s) => s.command("run")))) as {
      meta: { changes: number };
    }[];
  }
}
class MongoStatement implements Statement {
  constructor(
    private db: MongoStorage,
    private name: string,
    private args: Value[],
  ) {}
  bind(...args: Value[]) {
    return new MongoStatement(this.db, this.name, args);
  }
  command(mode: Command["mode"]): Command {
    return { name: this.name, args: this.args, mode };
  }
  private async single<T>(mode: Command["mode"]) {
    return (await this.db.execute([this.command(mode)]))[0] as T;
  }
  first<T>() {
    return this.single<T | null>("first");
  }
  all<T>() {
    return this.single<{ results: T[] }>("all");
  }
  run() {
    return this.single<{ meta: { changes: number } }>("run");
  }
}

export function runtime(
  env: Runtime & {
    STORAGE_MODE?: string;
    MONGO_GATEWAY_URL?: string;
    MONGO_GATEWAY_TOKEN?: string;
  },
): Runtime | null {
  if (!env.STORAGE_MODE || env.STORAGE_MODE === "d1") return env;
  if (
    env.STORAGE_MODE === "mongodb" &&
    env.MONGO_GATEWAY_URL &&
    env.MONGO_GATEWAY_TOKEN
  ) {
    return {
      ...env,
      DB: new MongoStorage(env.MONGO_GATEWAY_URL, env.MONGO_GATEWAY_TOKEN),
    };
  }
  // Maintenance mode freezes both public requests and scheduled writes during cutover.
  return null;
}
