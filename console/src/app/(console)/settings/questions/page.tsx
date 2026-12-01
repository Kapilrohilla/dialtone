"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { TopBar } from "@/components/shell/TopBar";
import { Button, Chip, Panel, Segmented, StateBlock, useToast } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useMe, useQuestionSettings, useQuestionSettingsPreview, useSaveQuestionSettings } from "@/lib/queries";
import { GAP_LABELS } from "@/lib/questions";
import { canManageTeam } from "@/lib/roles";
import type { QuestionGap, QuestionSettings } from "@/lib/types";
import base from "../settings.module.css";
import styles from "./questions-settings.module.css";

const WINDOWS = [7, 14, 30, 60, 90];
const MIN_CALLS: { value: number; label: string }[] = [
  { value: 0, label: "Don't skip" },
  { value: 15, label: "Under 15 seconds" },
  { value: 30, label: "Under 30 seconds" },
  { value: 60, label: "Under a minute" },
];

/** When a caller question is sent for review, and how questions are grouped. Saving recounts every question. */
export default function QuestionSettingsPage() {
  const saved = useQuestionSettings();
  const { data: me } = useMe();
  if (saved.isError) {
    return (
      <>
        <TopBar title="Caller questions" />
        <div className={base.page}>
          <StateBlock state="error" title="Could not load the settings" body={saved.error instanceof ApiError ? saved.error.detail : undefined} onRetry={() => saved.refetch()} />
        </div>
      </>
    );
  }
  if (!saved.data || !me) {
    return (
      <>
        <TopBar title="Caller questions" />
        <div className={base.page}>
          <StateBlock state="loading" title="Loading" />
        </div>
      </>
    );
  }
  return <Form key={JSON.stringify(saved.data.settings)} initial={saved.data.settings} defaults={saved.data.defaults} canChange={canManageTeam(me.role)} />;
}

function Form({ initial, defaults, canChange }: { initial: QuestionSettings; defaults: QuestionSettings; canChange: boolean }) {
  const [s, setS] = useState(initial);
  const save = useSaveQuestionSettings();
  const toast = useToast();
  const dirty = JSON.stringify(s) !== JSON.stringify(initial);
  const preview = useQuestionSettingsPreview(s);
  const set = <K extends keyof QuestionSettings>(k: K, v: QuestionSettings[K]) => setS((cur) => ({ ...cur, [k]: v }));
  const toggleGap = (g: QuestionGap, on: boolean) => {
    const next = on ? [...s.gaps, g] : s.gaps.filter((x) => x !== g);
    if (next.length) set("gaps", next);
  };
  const disabled = !canChange || save.isPending;

  return (
    <>
      <TopBar title="Caller questions" />
      <div className={base.page}>
        {preview.data && (
          <p className={styles.banner} role="status">
            <span>
              {preview.data.needs_review} question{preview.data.needs_review === 1 ? "" : "s"} would wait for review.
            </span>
            <span className="mono">Calculated from {preview.data.calls} calls</span>
          </p>
        )}
        <Panel>
          <div className={styles.rows}>
            <div className={styles.row}>
              <span id="threshold-l">Ask me after this many {s.count === "asks" ? "asks" : "callers"}</span>
              <div className={styles.stepper} role="group" aria-labelledby="threshold-l">
                <Button size="sm" aria-label="Fewer" disabled={disabled || s.threshold <= 1} onClick={() => set("threshold", s.threshold - 1)}>
                  <Minus size={14} aria-hidden="true" />
                </Button>
                <input
                  className={styles.number}
                  type="number"
                  min={1}
                  max={100}
                  aria-label="Threshold"
                  value={s.threshold}
                  disabled={disabled}
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(n)) set("threshold", Math.min(100, Math.max(1, n)));
                  }}
                />
                <Button size="sm" aria-label="More" disabled={disabled || s.threshold >= 100} onClick={() => set("threshold", s.threshold + 1)}>
                  <Plus size={14} aria-hidden="true" />
                </Button>
              </div>
            </div>
            <div className={styles.row}>
              <span>Count</span>
              <Segmented
                label="Count"
                value={s.count}
                onChange={(v) => !disabled && set("count", v)}
                options={[
                  { value: "callers", label: "Different callers" },
                  { value: "asks", label: "Every ask" },
                ]}
              />
            </div>
            <div className={styles.row}>
              <label htmlFor="window">Within</label>
              <select id="window" className={styles.select} value={s.window_days} disabled={disabled} onChange={(e) => set("window_days", Number(e.target.value))}>
                {WINDOWS.map((d) => (
                  <option key={d} value={d}>
                    Last {d} days
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.row}>
              <span>Group similar questions</span>
              <Segmented
                label="Group similar questions"
                value={s.strictness}
                onChange={(v) => !disabled && set("strictness", v)}
                options={[
                  { value: "strict", label: "Strict" },
                  { value: "balanced", label: "Balanced" },
                  { value: "loose", label: "Loose" },
                ]}
              />
            </div>
            <div className={styles.row}>
              <span>What counts as a gap</span>
              <div className={styles.checks}>
                {(Object.keys(GAP_LABELS) as QuestionGap[]).map((g) => (
                  <label key={g}>
                    <input type="checkbox" checked={s.gaps.includes(g)} disabled={disabled || (s.gaps.length === 1 && s.gaps.includes(g))} onChange={(e) => toggleGap(g, e.target.checked)} />
                    {GAP_LABELS[g]}
                  </label>
                ))}
              </div>
            </div>
            <div className={styles.row}>
              <label htmlFor="min-call">Skip short calls</label>
              <select id="min-call" className={styles.select} value={s.min_call_s} disabled={disabled} onChange={(e) => set("min_call_s", Number(e.target.value))}>
                {MIN_CALLS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.row}>
              <label htmlFor="draft">Draft answers for me</label>
              <input id="draft" type="checkbox" checked={s.draft_answers} disabled={disabled} onChange={(e) => set("draft_answers", e.target.checked)} />
            </div>
            <div className={styles.row}>
              <span>Notify</span>
              <div className={styles.checks}>
                <label>
                  <input type="checkbox" checked={s.notify_sidebar} disabled={disabled} onChange={(e) => set("notify_sidebar", e.target.checked)} />
                  Sidebar count
                </label>
                <label className={styles.soon}>
                  <input type="checkbox" checked={false} disabled readOnly />
                  Daily email <Chip tone="muted">Soon</Chip>
                </label>
              </div>
            </div>
          </div>
        </Panel>
        <p className={base.note}>
          Grouping changes apply to questions asked from now on. The other settings recount every question when you save.
        </p>
        {!canChange && <p className={base.note}>Only owners and admins can change this.</p>}
        {save.error instanceof ApiError && (
          <p className={styles.error} role="alert">
            {save.error.detail}
          </p>
        )}
        {canChange && (
          <div className={base.footer}>
            <Button disabled={save.isPending || JSON.stringify(s) === JSON.stringify(defaults)} onClick={() => setS(defaults)}>
              Reset
            </Button>
            <Button
              variant="primary"
              disabled={!dirty}
              loading={save.isPending}
              onClick={() => save.mutate(s, { onSuccess: () => toast.show("Saved. The inbox is recounted.", "ok") })}
            >
              Save changes
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
