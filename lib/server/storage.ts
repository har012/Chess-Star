import type { Runtime } from "./access";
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
    const res = await fetch(endpoint, {
      method: "POST",
      redirect: "manual",
      // A sleeping Render instance can take over 50 seconds to accept the first request.
      signal: AbortSignal.timeout(90000),
      headers: {
        Authorization: "Bearer " + this.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ operations: commands }),
    });
    if (!res.ok) throw Error("MongoDB gateway returned " + res.status);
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
