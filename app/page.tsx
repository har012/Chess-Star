"use client";
import { useCallback, useEffect, useState } from "react";
import {
  CalendarDays,
  Swords,
  LayoutGrid,
  ChartNoAxesColumnIncreasing,
  LogIn,
  CircleUserRound,
  Settings2,
  ChevronDown,
} from "lucide-react";
import { ORGANIZER } from "../lib/tournament";
import { api, message, type TournamentState } from "./client";
import { AuthDialog, RulesDialog } from "./Dialogs";
import {
  Gate,
  Leaderboard,
  Matches,
  Overview,
  Schedule,
} from "./TournamentViews";
import MatchBoard from "./Board";
import Admin from "./Admin";

type View = "overview" | "schedule" | "matches" | "standings" | "admin";
const tabs = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "schedule", label: "Schedule", icon: CalendarDays },
  { id: "matches", label: "My matches", icon: Swords },
  { id: "standings", label: "Standings", icon: ChartNoAxesColumnIncreasing },
] as const;
function Brand() {
  return (
    <span className="brand">
      <img src="/favicon.svg" alt="" />
      <span>
        Chess<span className="brandstar">Star</span>
      </span>
    </span>
  );
}
function route() {
  const p = new URLSearchParams(window.location.search),
    v = p.get("view");
  return {
    view:
      v === "matches" || v === "schedule" || v === "standings" || v === "admin"
        ? (v as View)
        : ("overview" as View),
    match: p.get("match"),
  };
}
export default function Home() {
  const [view, setView] = useState<View>("overview"),
    [match, setMatch] = useState<string | null>(null),
    [data, setData] = useState<TournamentState | null>(null),
    [error, setError] = useState("");
  const [modal, dialog] = useState<null | "login" | "join" | "rules">(null),
    [menu, setMenu] = useState(false);
  const refresh = useCallback(async () => {
    const result = await api<TournamentState>("state");
    setData(result);
    setError("");
    return result;
  }, []);
  useEffect(() => {
    const sync = () => {
      const v = route();
      setView(v.view);
      setMatch(v.match);
      setMenu(false);
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);
  useEffect(() => {
    const load = () => refresh().catch((e) => setError(message(e)));
    void load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [refresh]);
  function go(v: View, id: string | null = null) {
    window.history.pushState(
      {},
      "",
      id
        ? "/?match=" + encodeURIComponent(id)
        : v === "overview"
          ? "/"
          : "/?view=" + v,
    );
    setMatch(id);
    setView(v);
    setMenu(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const login = () => {
      setMenu(false);
      dialog("login");
    },
    rules = () => dialog("rules"),
    enter = () => (data?.me ? go("matches") : dialog("join")),
    openBoard = (id: string) => go("matches", id);
  return (
    <>
      <header className="siteheader">
        <div className="headinner">
          <a
            className="brandlink"
            href="/"
            aria-label="Chess Star overview"
            onClick={(e) => {
              e.preventDefault();
              go("overview");
            }}
          >
            <Brand />
          </a>
          <nav aria-label="Tournament navigation">
            {tabs.map(({ id, label, icon: Icon }) => (
              <a
                href={id === "overview" ? "/" : "/?view=" + id}
                key={id}
                className={(match ? "matches" : view) === id ? "active" : ""}
                aria-current={
                  (match ? "matches" : view) === id ? "page" : undefined
                }
                onClick={(e) => {
                  e.preventDefault();
                  go(id);
                }}
              >
                <Icon size={16} />
                {label}
              </a>
            ))}
          </nav>
          <div className="account">
            {data?.user ? (
              <>
                <button
                  className="login"
                  aria-expanded={menu}
                  onClick={() => setMenu(!menu)}
                >
                  <CircleUserRound size={17} />
                  <span>Account</span>
                  <ChevronDown size={13} />
                </button>
                {menu && (
                  <div className="accountmenu">
                    <p>{data.user.email}</p>
                    {data.user.admin && (
                      <button onClick={() => go("admin")}>
                        <Settings2 size={15} /> Organizer desk
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        try {
                          await api("auth/logout", {});
                          await refresh();
                          go("overview");
                        } catch (e) {
                          setError(message(e));
                        }
                      }}
                    >
                      Sign out
                    </button>
                  </div>
                )}
              </>
            ) : (
              <button className="login" onClick={login}>
                <LogIn size={16} />
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>
      <main>
        {error && (
          <div className="error" role="alert">
            {error}{" "}
            <button
              className="textbtn"
              onClick={() => refresh().catch((e) => setError(message(e)))}
            >
              Retry
            </button>
          </div>
        )}
        {match ? (
          data?.user ? (
            <MatchBoard
              key={match}
              id={match}
              user={data.user}
              onBack={() => go("matches")}
            />
          ) : (
            <section className="panel sectiongap">
              <Gate
                title="Your championship board"
                copy="Sign in to open your private match. Your position and clock are saved here."
                login={login}
              />
            </section>
          )
        ) : view === "overview" ? (
          <Overview
            data={data}
            enter={enter}
            rules={rules}
            schedule={() => go("schedule")}
            login={login}
          />
        ) : view === "schedule" ? (
          <Schedule data={data} />
        ) : view === "matches" ? (
          <Matches
            data={data}
            gate={login}
            enter={enter}
            openBoard={openBoard}
          />
        ) : view === "standings" ? (
          <Leaderboard data={data} gate={login} rules={rules} />
        ) : data?.user?.admin ? (
          <Admin openBoard={openBoard} />
        ) : (
          <section className="panel sectiongap">
            <Gate
              title="Organizer desk"
              copy="The verified sports secretary account manages this tournament."
              login={login}
            />
          </section>
        )}
      </main>
      <footer>
        <div>
          <Brand />
          <span>IIT Roorkee · Winter Championship 2026/27</span>
        </div>
        <a href={"mailto:" + ORGANIZER}>Contact organizer</a>
      </footer>
      {modal === "rules" ? (
        <RulesDialog close={() => dialog(null)} />
      ) : modal ? (
        <AuthDialog
          data={data}
          intent={modal}
          close={() => dialog(null)}
          refresh={refresh}
          onDone={() => dialog(null)}
        />
      ) : null}
    </>
  );
}
