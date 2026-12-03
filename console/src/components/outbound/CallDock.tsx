"use client";

import { ExternalLink, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { isFinalAttempt, useCallAttempt, useHangUp } from "@/lib/queries";
import type { CallAttempt } from "@/lib/types";
import dock from "@/components/sim/VoiceTest.module.css";
import styles from "./Outbound.module.css";

type Step = "dialing" | "ringing" | "answered";
const STEPS: { key: Step; label: string }[] = [
  { key: "dialing", label: "Dialing" },
  { key: "ringing", label: "Ringing" },
  { key: "answered", label: "Answered" },
];

const FAILED: Record<string, string> = {
  busy: "Busy",
  no_answer: "No answer",
  failed: "Call failed",
  canceled: "Call canceled",
};

function step(a: CallAttempt): Step {
  if (a.status === "answered" || a.status === "completed") return "answered";
  if (a.status === "dialing" && a.progress === "ringing") return "ringing";
  return "dialing";
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${String(m).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The time since `from`, ticking every second while `running`. */
function useElapsed(from: string | null, until: string | null, running: boolean): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  if (!from) return null;
  const end = until ? Date.parse(until) : now;
  return Math.max(0, Math.round((end - Date.parse(from)) / 1000));
}

type Props = {
  /** The call as placed; the dock polls it until it ends. */
  placed: CallAttempt;
  onClose: () => void;
  /** Call the same number again (after busy, no answer or a failure). */
  onRetry: (attempt: CallAttempt) => void;
};

/** A call the agent placed, bottom right: Dialing → Ringing → Answered, then how it ended. */
export function CallDock({ placed, onClose, onRetry }: Props) {
  const { data } = useCallAttempt(placed.id);
  const hangUp = useHangUp();
  const attempt = data ?? placed;
  const over = isFinalAttempt(attempt.status);
  const current = step(attempt);
  const currentIndex = STEPS.findIndex((s) => s.key === current);
  const seconds = useElapsed(attempt.answered_at ?? attempt.created_at, over ? attempt.ended_at : null, !over);
  const failed = over && attempt.status !== "completed";
  const who = attempt.name ? `${attempt.phone}, ${attempt.name}` : attempt.phone;

  return (
    <section className={dock.dock} role="region" aria-label="Outbound call">
      <header className={dock.header}>
        <div className={dock.title}>
          <span className={dock.kicker}>{over ? "Outbound call" : "Calling"}</span>
          <span className={`${dock.name} ${styles.number}`}>{who}</span>
        </div>
        {over && (
          <button type="button" className={dock.icon} aria-label="Close" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </header>
      <div className={dock.body}>
        {!failed && (
          <div className={dock.statusRow}>
            <ol className={styles.steps} aria-label="Call progress">
              {STEPS.map((s, i) => (
                <li
                  key={s.key}
                  data-state={over && attempt.status === "completed" ? "done" : i < currentIndex ? "done" : i === currentIndex ? "current" : "next"}
                  aria-current={!over && i === currentIndex ? "step" : undefined}
                >
                  {s.label}
                </li>
              ))}
            </ol>
            {seconds !== null && <span className={styles.timer}>{clock(seconds)}</span>}
          </div>
        )}
        {attempt.status === "completed" && <p className={styles.result}>Call ended. The disposition shows in Call history once the report is in.</p>}
        {failed && (
          <p className={styles.resultBad} role="status">
            {FAILED[attempt.status] ?? "Call failed"}
            {attempt.sip_status_code ? <span className={styles.code}> (SIP {attempt.sip_status_code})</span> : null}
            {attempt.status === "failed" && attempt.error ? `: ${attempt.error}` : ""}
          </p>
        )}
      </div>
      <footer className={dock.footer}>
        {!over && attempt.status === "answered" && (
          <Link className={dock.open} href={`/live?room=${encodeURIComponent(attempt.room)}`}>
            Open live call <ExternalLink size={14} aria-hidden="true" />
          </Link>
        )}
        {over && attempt.call_room && attempt.status === "completed" && (
          <Link className={dock.open} href={`/calls?room=${encodeURIComponent(attempt.call_room)}`}>
            Open in Call history <ExternalLink size={14} aria-hidden="true" />
          </Link>
        )}
        {!over && (
          <Button size="sm" variant="danger" loading={hangUp.isPending} onClick={() => hangUp.mutate(attempt.id)}>
            Hang up
          </Button>
        )}
        {failed && (
          <Button size="sm" onClick={() => onRetry(attempt)}>
            Try again
          </Button>
        )}
      </footer>
    </section>
  );
}
