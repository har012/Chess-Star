export const ORGANIZER = "gensec.sports.sre@iitr.ac.in";
export const DOMAINS = ["amsc.iitr.ac.in", "pe.iitr.ac.in", "pt.iitr.ac.in"];
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const ist = (day: string, time = "00:00") =>
  Date.parse(day + "T" + time + ":00+05:30");
export const OPENS = ist("2026-12-01", "09:00");
export const CLOSES = ist("2027-01-10", "20:00");
export const END = ist("2027-01-11");
export type Round = {
  id: number;
  title: string;
  start: number;
  end: number;
  slot: number;
};
function round(
  id: number,
  title: string,
  start: string,
  end: string,
  slot: string,
  time = "09:00",
): Round {
  return {
    id,
    title,
    start: ist(start, time),
    end: ist(end),
    slot: ist(slot, "19:00"),
  };
}
export const ROUNDS = [
  round(1, "Swiss round 1", "2026-12-01", "2026-12-06", "2026-12-04", "19:00"),
  round(2, "Swiss round 2", "2026-12-06", "2026-12-10", "2026-12-08"),
  round(3, "Swiss round 3", "2026-12-10", "2026-12-15", "2026-12-13"),
  round(4, "Swiss round 4", "2026-12-15", "2026-12-19", "2026-12-17"),
  round(5, "Swiss round 5", "2026-12-19", "2026-12-24", "2026-12-22"),
  round(6, "Quarterfinals", "2027-01-02", "2027-01-06", "2027-01-04"),
  round(7, "Semifinals", "2027-01-06", "2027-01-10", "2027-01-08"),
  round(8, "Championship final", "2027-01-10", "2027-01-11", "2027-01-10"),
];
export function formatIST(time: number, withTime = true) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    ...(withTime ? { hour: "numeric", minute: "2-digit", hour12: true } : {}),
  }).format(time);
}
export type Entry = {
  id: string;
  name: string;
  joined: number;
  pool: "championship" | "consolation";
};
export type Pairing = { white: string | null; black: string | null };
export type Result =
  | "white"
  | "black"
  | "draw"
  | "double-forfeit"
  | "bye"
  | "empty"
  | "unpaired";
export type Summary = Pairing & {
  id: string;
  round: number;
  slot: number;
  result: Result | null;
  winner: string | null;
};
export type Standing = Entry & {
  points: number;
  wins: number;
  played: number;
  buchholz: number;
  balance: number;
  opponents: string[];
  bye: boolean;
};
export function standings(entries: Entry[], games: Summary[]): Standing[] {
  const rows = new Map<string, Standing>(
    entries
      .filter((e) => e.pool === "championship")
      .map((e) => [
        e.id,
        {
          ...e,
          points: 0,
          wins: 0,
          played: 0,
          buchholz: 0,
          balance: 0,
          opponents: [],
          bye: false,
        },
      ]),
  );
  for (const g of games.filter((g) => g.round >= 1 && g.round <= 5)) {
    const white = rows.get(g.white ?? ""),
      black = rows.get(g.black ?? "");
    if (white && black) {
      white.opponents.push(black.id);
      black.opponents.push(white.id);
      white.balance++;
      black.balance--;
      if (g.result && g.result !== "double-forfeit") {
        white.played++;
        black.played++;
      }
    }
    if (g.result === "draw") {
      if (white) white.points += 0.5;
      if (black) black.points += 0.5;
    }
    const winner = rows.get(g.winner ?? "");
    if (winner) {
      winner.points++;
      if (g.result === "bye") winner.bye = true;
      else winner.wins++;
    }
  }
  for (const p of rows.values())
    p.buchholz = p.opponents.reduce(
      (total, id) => total + (rows.get(id)?.points ?? 0),
      0,
    );
  return [...rows.values()].sort(
    (a, b) =>
      b.points - a.points ||
      b.buchholz - a.buchholz ||
      b.wins - a.wins ||
      a.joined - b.joined ||
      a.id.localeCompare(b.id),
  );
}

// Edmonds' unweighted matching finds a full legal pairing whenever one exists.
// Neighbour order favours close scores and balanced colours without ever repeating a pairing.
export function swissPairings(ranked: Standing[], number: number): Pairing[] {
  const order = [...ranked];
  const n = order.length;
  if (!n) return [];
  const hasDummy = n % 2 === 1,
    size = n + (hasDummy ? 1 : 0);
  const dummy = n;
  const edges = Array.from({ length: size }, () => [] as number[]);
  for (let i = 0; i < n; i++) {
    const a = order[i];
    const cost = (j: number) =>
      Math.abs(a.points - order[j].points) * 10000 +
      Math.abs(a.balance + order[j].balance) * 10 +
      Math.abs(i - j);
    for (let j = 0; j < n; j++)
      if (i !== j && !a.opponents.includes(order[j].id)) edges[i].push(j);
    edges[i].sort((x, y) => cost(x) - cost(y));
  }
  if (hasDummy) {
    edges[dummy] = order
      .map((_, i) => i)
      .sort((x, y) => Number(order[x].bye) - Number(order[y].bye) || y - x);
    for (const i of edges[dummy]) edges[i].push(dummy);
  }
  const match = Array<number>(size).fill(-1);
  function augment(root: number) {
    const parent = Array<number>(size).fill(-1),
      base = Array.from({ length: size }, (_, i) => i),
      used = Array<boolean>(size).fill(false);
    const queue = [root];
    used[root] = true;
    function ancestor(a: number, b: number) {
      const path = new Set<number>();
      while (true) {
        a = base[a];
        path.add(a);
        if (match[a] === -1) break;
        a = parent[match[a]];
      }
      while (!path.has(base[b])) b = parent[match[base[b]]];
      return base[b];
    }
    function mark(
      v: number,
      common: number,
      child: number,
      flower: Set<number>,
    ) {
      while (base[v] !== common) {
        flower.add(base[v]);
        flower.add(base[match[v]]);
        parent[v] = child;
        child = match[v];
        v = parent[match[v]];
      }
    }
    for (let h = 0; h < queue.length; h++) {
      const v = queue[h];
      for (const u of edges[v]) {
        if (base[u] === base[v] || match[v] === u) continue;
        if (u === root || (match[u] !== -1 && parent[match[u]] !== -1)) {
          const common = ancestor(v, u),
            flower = new Set<number>();
          mark(v, common, u, flower);
          mark(u, common, v, flower);
          for (let k = 0; k < size; k++)
            if (flower.has(base[k])) {
              base[k] = common;
              if (!used[k]) {
                used[k] = true;
                queue.push(k);
              }
            }
        } else if (parent[u] === -1) {
          parent[u] = v;
          if (match[u] === -1) {
            let end = u;
            while (end !== -1) {
              const from = parent[end],
                next = match[from];
              match[end] = from;
              match[from] = end;
              end = next;
            }
            return;
          }
          used[match[u]] = true;
          queue.push(match[u]);
        }
      }
    }
  }
  if (hasDummy) augment(dummy);
  for (let i = 0; i < n; i++) if (match[i] === -1) augment(i);
  const pairs: Pairing[] = [];
  for (let i = 0; i < n; i++) {
    const j = match[i],
      a = order[i];
    if (j === dummy || j === -1) {
      pairs.push({ white: a.id, black: null });
      continue;
    }
    if (j < i) continue;
    const b = order[j],
      swap =
        a.balance > b.balance ||
        (a.balance === b.balance && (pairs.length + number) % 2 === 0);
    pairs.push({ white: swap ? b.id : a.id, black: swap ? a.id : b.id });
  }
  return pairs;
}
export const ROUND_LABEL = (id: number) =>
  ROUNDS[id - 1]?.title ?? "Consolation match";
export const RULES = [
  [
    "Entry & eligibility",
    "Verify an approved address, then join the championship with your display name. Sign-ups open 1 December at 9 am IST. Join before a round’s draw to play in it. Missed rounds score zero. After the fifth draw, new entries join the consolation pool through 10 January at 8 pm IST.",
  ],
  [
    "Qualifiers & ranking",
    "Five Swiss rounds pair players on similar scores without repeat opponents. A win earns 1 point, a draw ½ and a loss 0. With uneven numbers one player can receive a 1-point bye. A player who has already received a bye earns zero for another unpaired round. Ties use the sum of opponents’ points, then wins, then earlier registration.",
  ],
  [
    "Match times & clocks",
    "Each player has 10 minutes plus 5 seconds per move. Each pairing has a default appointment. Either player may propose another time in the round. Both must agree to change it. Check in up to 10 minutes early. After 10 minutes of grace the player present wins. If neither checks in, both score zero.",
  ],
  [
    "Playoffs & drawn games",
    "The top eight are seeded into quarterfinals. Empty places give a bye. A drawn knockout game triggers a 5+3 replay with colours reversed. If that replay is drawn, the higher Swiss seed advances. If both players miss a knockout match, neither advances.",
  ],
  [
    "Your game replay",
    "Both players receive a PGN attachment after the match. Save your copy to replay it in your match room. Once both mail servers confirm delivery, the tournament removes the stored moves and keeps the official result and standings.",
  ],
  [
    "Fair play & disputes",
    "Play your own moves without engines, outside help or a second account. Reconnect to the same board if your connection drops. The clock keeps running. Use Report issue on your match before the next draw so the sports secretary can review the game. No matches are required during 24 December–1 January.",
  ],
];
