"use client";
import { useState } from "react";
import {
  CalendarDays,
  Clock3,
  Trophy,
  Swords,
  BookOpen,
  GitFork,
  Timer,
  ShieldCheck,
  Mail,
  CalendarCheck2,
  LockKeyhole,
  Layers3,
  LogIn,
} from "lucide-react";
import {
  CLOSES,
  END,
  formatIST,
  OPENS,
  ROUNDS,
  ROUND_LABEL,
} from "../lib/tournament";
import type { TournamentState } from "./client";

const stats = [
  { label: "Time control", value: "10 + 5", icon: Timer },
  { label: "Qualifying format", value: "Swiss rounds", icon: Layers3 },
  { label: "Playoff places", value: "Top 8", icon: GitFork },
  { label: "Championship final", value: "10 January", icon: Trophy },
];
function Dates({ when }: { when: number }) {
  const date = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      ...options,
    }).format(when);
  return (
    <span className="dateblock">
      <b>{date({ day: "2-digit" })}</b>
      <small>{date({ month: "short" })}</small>
    </span>
  );
}
export function Gate({
  title,
  copy,
  login,
}: {
  title: string;
  copy: string;
  login: () => void;
}) {
  return (
    <div className="empty">
      <span className="squareicon">
        <LockKeyhole />
      </span>
      <h2>{title}</h2>
      <p>{copy}</p>
      <button className="secondary" onClick={login}>
        <LogIn size={16} />
        Sign in
      </button>
    </div>
  );
}
function RoundSchedule({ full, data }: { full?: boolean; data: TournamentState | null }) {
  const now = data?.now ?? OPENS - 1;
  const list = full ? ROUNDS : ROUNDS.filter((r) => r.end > now).slice(0, 3);
  return (
    <table className="roundschedule" aria-label="Round draws and default match times in India Standard Time">
      <thead>
        <tr>
          <th scope="col">Round</th>
          <th scope="col">Draw opens (IST)</th>
          <th scope="col">Default match (IST)</th>
        </tr>
      </thead>
      <tbody>
        {(list.length ? list : ROUNDS.slice(-3)).map((r) => (
          <tr key={r.id}>
            <th scope="row">
              {r.title}
              {data && r.start <= now && now < r.end && (
                <small>{data.published.includes(r.id) ? "Draw published" : "Awaiting draw"}</small>
              )}
              {full && <small>Through {formatIST(r.end - 1, false)}</small>}
            </th>
            <td><time dateTime={new Date(r.start).toISOString()}>{formatIST(r.start)}</time></td>
            <td><time dateTime={new Date(r.slot).toISOString()}>{formatIST(r.slot)}</time></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function pairingNotice(data: TournamentState) {
  const next = data.mine.find((m) => !m.result);
  if (next) return `Your ${ROUND_LABEL(next.round)} board is ready. Your match time is ${formatIST(next.scheduled)} IST.`;
  if (data.me?.pool === "consolation")
    return "Your board appears when another consolation player is available.";
  const joined = data.me?.joined;
  const round = ROUNDS.find((r) =>
    r.id <= 5 && joined !== undefined && joined < r.start &&
    data.now < r.end && !data.published.includes(r.id)
  );
  if (!round) return "See My matches for your boards and the full schedule for playoff dates.";
  const draw = data.now < round.start
    ? `The draw opens ${formatIST(round.start)} IST.`
    : "Pairings are awaiting publication.";
  return `${draw} The default match time for ${round.title} is ${formatIST(round.slot)} IST. Watch your email for your pairing.`;
}
export function PageHead({
  kicker,
  title,
  children,
}: {
  kicker: string;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="pagehead">
      <div>
        <p className="eyebrow">{kicker}</p>
        <h1>{title}</h1>
      </div>
      {children}
    </div>
  );
}
export function Overview({
  data,
  enter,
  rules,
  schedule,
  login,
}: {
  data: TournamentState | null;
  enter: () => void;
  rules: () => void;
  schedule: () => void;
  login: () => void;
}) {
  const now = data?.now ?? OPENS - 1,
    joined = !!data?.me;
  const status =
    now < OPENS
      ? "Registration opens 1 Dec"
      : now < CLOSES
        ? "Registration open"
        : now < END
          ? "Registration closed"
          : "Championship complete";
  return (
    <>
      <section className="hero">
        <img
          className="herophoto"
          src="/images/championship-hero.webp"
          alt=""
          fetchPriority="high"
        />
        <div className="heroshade" />
        <div className="herocopy">
          <p className="heroeyebrow">
            <span className="livebar" /> IIT ROORKEE <i /> 2026–27
          </p>
          <h1>
            Winter Chess
            <br />
            <em>Championship</em>
          </h1>
          <p className="herodates">
            <CalendarDays size={17} />1 December 2026 <span>–</span> 10 January
            2027
          </p>
          <div className="heroactions">
            <button
              className="primary"
              onClick={enter}
              disabled={!joined && now >= CLOSES}
            >
              <Swords size={17} />
              {joined
                ? "My matches"
                : now >= CLOSES
                  ? "Registration closed"
                  : "Join championship"}
            </button>
            <button className="heroalt" onClick={rules}>
              <BookOpen size={17} />
              Tournament rules
            </button>
          </div>
        </div>
      </section>
      <div className="statstrip">
        {stats.map(({ label, value, icon: Icon }) => (
          <div className="stat" key={label}>
            <span className="staticon">
              <Icon size={22} />
            </span>
            <div>
              <small>{label}</small>
              <b>{value}</b>
            </div>
          </div>
        ))}
      </div>
      <div className="overviewgrid">
        <section className="panel">
          <div className="panelhead">
            <div>
              <p className="eyebrow">FIXTURES</p>
              <h2>Round schedule</h2>
            </div>
            <button className="textbtn viewall" onClick={schedule}>
              Full schedule
            </button>
          </div>
          <RoundSchedule data={data} />
        </section>
        <section className="panel entrypanel">
          <div className="panelhead">
            <div>
              <p className="eyebrow">PLAYER DESK</p>
              <h2>{joined ? "Your tournament" : "Tournament entry"}</h2>
            </div>
            <span className="entryicon">
              <ShieldCheck size={24} />
            </span>
          </div>
          <div className="entrybody">
            <span className="pill">
              <span className="statusdot" />
              {joined ? "Registered" : status}
            </span>
            <p>
              {data?.me
                ? pairingNotice(data)
                : "Verify your college email and join the draw. You’ll get your pairing and match link by email."}
            </p>
            <button
              className="secondary full"
              onClick={joined || data?.user ? enter : login}
            >
              {joined ? <Swords size={16} /> : <Mail size={16} />}{" "}
              {joined
                ? "View my matches"
                : data?.user
                  ? "Championship registration"
                  : "Sign in with email"}
            </button>
          </div>
        </section>
      </div>
    </>
  );
}
function Bracket({ data }: { data: TournamentState | null }) {
  const seed = [
    ["Seed 1", "Seed 8"],
    ["Seed 4", "Seed 5"],
    ["Seed 2", "Seed 7"],
    ["Seed 3", "Seed 6"],
  ];
  return (
    <div className="bracket">
      {[6, 7, 8].map((round, j) => (
        <div className="bracketcol" key={round}>
          <h3>{["Quarterfinals", "Semifinals", "Final"][j]}</h3>
          {Array.from({ length: 4 >> j }, (_, i) => {
            const row = data?.bracket.find(
              (g) => g.round === round && g.slot === i,
            );
            const names = row
              ? [row.whiteName ?? "Bye", row.blackName ?? "Bye"]
              : j === 0
                ? seed[i]
                : [
                    "Winner of " + (j === 1 ? "QF " : "SF ") + (2 * i + 1),
                    "Winner of " + (j === 1 ? "QF " : "SF ") + (2 * i + 2),
                  ];
            return (
              <div className="bracketpair" key={i}>
                {names.map((n, k) => (
                  <span
                    className={
                      row?.winner &&
                      row.winner === (k === 0 ? row.white : row.black)
                        ? "advance"
                        : ""
                    }
                    key={k}
                  >
                    {n}
                  </span>
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
export function Schedule({ data }: { data: TournamentState | null }) {
  const [stage, setStage] = useState("rounds");
  return (
    <>
      <PageHead kicker="WINTER CHAMPIONSHIP" title="Tournament schedule">
        <span className="pill">
          <Clock3 size={15} />
          India Standard Time
        </span>
      </PageHead>
      <div className="segmented">
        <button
          className={stage === "rounds" ? "on" : ""}
          onClick={() => setStage("rounds")}
        >
          Round schedule
        </button>
        <button
          className={stage === "bracket" ? "on" : ""}
          onClick={() => setStage("bracket")}
        >
          Playoff bracket
        </button>
      </div>
      {stage === "rounds" ? (
        <section className="panel">
          <div className="panelnote">
            <Mail size={17} />
            When the draw is published, check My matches and your email for your board.
            Both players can agree to a different time within the round.
          </div>
          <RoundSchedule full data={data} />
          <div className="panelnote">
            <CalendarCheck2 size={17} />
            Holiday break · 24 December – 1 January. No scheduled games.
          </div>
        </section>
      ) : (
        <section className="panel spacer">
          <h2>Top-eight knockout</h2>
          <p>
            Quarterfinal seeds are set when the five qualifying rounds finish.
          </p>
          <Bracket data={data} />
        </section>
      )}
    </>
  );
}
export function Matches({
  data,
  gate,
  enter,
  openBoard,
}: {
  data: TournamentState | null;
  gate: () => void;
  enter: () => void;
  openBoard: (id: string) => void;
}) {
  return (
    <>
      <PageHead kicker="PLAYER DESK" title="My matches" />
      <section className="panel">
        {!data?.user ? (
          <Gate
            title="Find your next match"
            copy="Sign in to see your opponent, agree on a time, and play on your championship board."
            login={gate}
          />
        ) : data.mine.length ? (
          <div className="mymatches">
            {data.mine.map((m) => (
              <div className="stagerow" key={m.id}>
                <Dates when={m.scheduled} />
                <div className="stageinfo">
                  <strong>{ROUND_LABEL(m.round)}</strong>
                  <span>
                    {m.whiteName ?? "Bye"} vs {m.blackName ?? "Bye"}
                  </span>
                  <span>
                    {formatIST(m.scheduled)} IST ·{" "}
                    {m.result ? m.reason : m.started ? "Playing" : "Scheduled"}
                  </span>
                </div>
                <button className="secondary" onClick={() => openBoard(m.id)}>
                  {m.result ? "View game" : "Open board"}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty">
            <span className="squareicon">
              <Swords />
            </span>
            <h2>
              {data.me ? "Waiting for a pairing" : "Join the championship"}
            </h2>
            <p>
              {data.me
                ? pairingNotice(data)
                : "Enter the draw to receive a match and a private board."}
            </p>
            {!data.me && (
              <button className="primary" onClick={enter}>
                Join championship
              </button>
            )}
          </div>
        )}
      </section>
    </>
  );
}
export function Leaderboard({
  data,
  gate,
  rules,
}: {
  data: TournamentState | null;
  gate: () => void;
  rules: () => void;
}) {
  return (
    <>
      <PageHead kicker="WINTER CHAMPIONSHIP" title="Leaderboard">
        <button className="secondary" onClick={rules}>
          <BookOpen size={16} />
          Scoring rules
        </button>
      </PageHead>
      <section className="panel">
        {!data?.user ? (
          <Gate
            title="College standings"
            copy="Sign in to see player rankings, scores and tie-breaks."
            login={gate}
          />
        ) : data.standings.length ? (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  {[
                    "Rank",
                    "Player",
                    "Points",
                    "Opponents’ points",
                    "Wins",
                    "Played",
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.standings.map((p, i) => (
                  <tr key={p.id}>
                    <td>{i + 1}</td>
                    <td>
                      {p.name}
                      {p.id === data.user?.id ? " (you)" : ""}
                    </td>
                    <td className="accent">{p.points}</td>
                    <td>{p.buchholz}</td>
                    <td>{p.wins}</td>
                    <td>{p.played}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">
            <span className="squareicon">
              <Trophy />
            </span>
            <h2>Awaiting the field</h2>
            <p>Registered players and qualifying points will appear here.</p>
          </div>
        )}
      </section>
    </>
  );
}
