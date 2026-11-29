"use client";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { X, Mail, KeyRound, ShieldCheck, Trophy } from "lucide-react";
import { CLOSES, DOMAINS, OPENS, ROUNDS, RULES } from "../lib/tournament";
import { api, message, type TournamentState } from "./client";

export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const active = document.activeElement as HTMLElement | null;
    d.showModal();
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      d.close();
      document.body.style.overflow = old;
      active?.focus();
    };
  }, []);
  return (
    <dialog
      className="dialog"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const box = ref.current!.getBoundingClientRect();
          if (
            e.clientX < box.left ||
            e.clientX > box.right ||
            e.clientY < box.top ||
            e.clientY > box.bottom
          )
            close();
        }
      }}
    >
      <button
        className="iconbutton close"
        aria-label="Close dialog"
        onClick={close}
      >
        <X size={20} />
      </button>
      {children}
    </dialog>
  );
}
export function RulesDialog({ close }: { close: () => void }) {
  return (
    <Dialog title="Tournament rules" close={close}>
      <span className="squareicon">
        <ShieldCheck />
      </span>
      <h2>Tournament rules</h2>
      <p>Winter Chess Championship · 2026/27</p>
      <div className="rulelist">
        {RULES.map(([title, body], i) => (
          <details key={title} open={i === 0}>
            <summary>{title}</summary>
            <p>{body}</p>
          </details>
        ))}
      </div>
      <p className="credit">
        Chess pieces by Colin M. L. Burnett.{" "}
        <a href="/pieces/ATTRIBUTION.txt" target="_blank" rel="noreferrer">
          Artwork credits
        </a>
      </p>
    </Dialog>
  );
}
export function AuthDialog({
  data,
  intent,
  close,
  refresh,
  onDone,
}: {
  data: TournamentState | null;
  intent: "login" | "join";
  close: () => void;
  refresh: () => Promise<TournamentState>;
  onDone: () => void;
}) {
  const [step, setStep] = useState<"email" | "code" | "entry">(
      data?.user && intent === "join" ? "entry" : "email",
    ),
    [email, setEmail] = useState(""),
    [code, setCode] = useState(""),
    [name, setName] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [clock, changeClock] = useState(data?.now ?? Date.now()),
    [resendAt, setResendAt] = useState(0),
    [tick, setTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const remaining = Math.max(0, Math.ceil((resendAt - tick) / 1000));
  async function send() {
    await api("auth/code", { email });
    setCode("");
    setResendAt(Date.now() + 60000);
    setTick(Date.now());
    setStep("code");
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (step === "email") await send();
      else if (step === "code") {
        await api("auth/verify", { code });
        const fresh = await refresh();
        changeClock(fresh.now);
        if (intent === "join" && !fresh.me) setStep("entry");
        else onDone();
      } else {
        await api("join", { name });
        await refresh();
        onDone();
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const entering = step === "entry",
    closed = clock < OPENS || clock >= CLOSES;
  return (
    <Dialog
      title={entering ? "Championship registration" : "Verified email sign-in"}
      close={close}
    >
      <span className="squareicon">
        {entering ? <Trophy /> : step === "code" ? <KeyRound /> : <Mail />}
      </span>
      <h2>
        {entering
          ? "Championship registration"
          : step === "code"
            ? "Check your inbox"
            : "Sign in to Chess Star"}
      </h2>
      <p>
        {entering
          ? closed
            ? clock < OPENS
              ? "You’re signed in. Registration opens 1 December at 9 am IST."
              : "Registration for this championship has closed."
            : clock >= ROUNDS[4].start
              ? "The qualifying draw is complete. Join the consolation pool and we’ll pair you with the next available player."
              : "Choose the name players will see in pairings and standings."
          : step === "code"
            ? "Enter the six-digit code sent to " +
              email +
              ". It expires in ten minutes."
            : "Use a verified college email or an address approved by the sports secretary."}
      </p>
      {entering && closed ? (
        <button className="primary full" onClick={onDone}>
          Back to tournament
        </button>
      ) : (
        <form onSubmit={submit} className="formstack">
          {step === "email" && (
            <>
              <label>
                College email
                <input
                  autoFocus
                  autoComplete="email"
                  type="email"
                  placeholder="you@amsc.iitr.ac.in"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <p className="help">
                Eligible domains
                <br />
                {DOMAINS.map((d) => (
                  <span key={d} className="domain">
                    @{d}
                  </span>
                ))}
              </p>
            </>
          )}
          {step === "code" && (
            <label>
              Verification code
              <input
                autoFocus
                className="otp"
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              />
            </label>
          )}
          {entering && (
            <label>
              Player display name
              <input
                autoFocus
                autoComplete="nickname"
                required
                minLength={2}
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary full" disabled={busy}>
            {busy
              ? "Please wait…"
              : step === "email"
                ? "Send verification code"
                : step === "code"
                  ? "Verify and sign in"
                  : "Join championship"}
          </button>
        </form>
      )}
      {step === "code" && (
        <div className="chips">
          <button
            className="textbtn"
            onClick={() => {
              setStep("email");
              setError("");
            }}
          >
            Change email
          </button>
          <button
            className="textbtn"
            disabled={remaining > 0 || busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await send();
              } catch (e) {
                setError(message(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {remaining ? "Resend in " + remaining + "s" : "Resend code"}
          </button>
        </div>
      )}
    </Dialog>
  );
}
