import type { ChipTone } from "@/components/ui";
import type { QuestionDestination, QuestionGap, QuestionSettings, QuestionStatus } from "@/lib/types";

export const STATUS_TABS: { id: QuestionStatus; label: string }[] = [
  { id: "needs_review", label: "Needs review" },
  { id: "collecting", label: "Collecting" },
  { id: "answered", label: "Answered" },
  { id: "rejected", label: "Rejected" },
];

export const GAP_LABELS: Record<QuestionGap, string> = {
  not_covered: "Couldn't answer",
  guessed: "Guessed",
  partial: "Partly covered",
};

export const GAP_TONES: Record<QuestionGap, ChipTone> = { not_covered: "bad", guessed: "amber", partial: "blue" };

export const DESTINATIONS: { id: QuestionDestination; label: string }[] = [
  { id: "faq", label: "FAQ" },
  { id: "document", label: "Knowledge document" },
  { id: "script", label: "Agent script" },
  { id: "workflow", label: "Workflow step" },
];

/** "3 callers" or "5 asks". */
export function thresholdLabel(s: Pick<QuestionSettings, "threshold" | "count">): string {
  const word = s.count === "asks" ? "ask" : "caller";
  return `${s.threshold} ${word}${s.threshold === 1 ? "" : "s"}`;
}

/** Seconds as m:ss. */
export function clockOf(s: number | null | undefined): string {
  if (s == null || !Number.isFinite(s)) return "";
  const t = Math.max(0, Math.floor(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
