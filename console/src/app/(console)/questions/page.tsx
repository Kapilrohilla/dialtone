"use client";

import { Search, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { TopBar } from "@/components/shell/TopBar";
import { Chip, StateBlock, Table, Td, Th } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { formatWhen } from "@/lib/format";
import { useMe, useQuestionAgents, useQuestions, type QuestionFilters } from "@/lib/queries";
import { GAP_LABELS, GAP_TONES, STATUS_TABS, thresholdLabel } from "@/lib/questions";
import type { QuestionStatus } from "@/lib/types";
import styles from "./questions.module.css";

export default function QuestionsPage() {
  // useSearchParams needs a Suspense boundary for the static build.
  return (
    <Suspense>
      <Inbox />
    </Suspense>
  );
}

const isStatus = (v: string | null): v is QuestionStatus => STATUS_TABS.some((t) => t.id === v);

const EMPTY: Record<QuestionStatus, { title: string; body: string }> = {
  needs_review: {
    title: "Nothing to review",
    body: "When enough different callers ask a question the agent can't answer, it shows up here with the calls as proof.",
  },
  collecting: { title: "No questions collecting", body: "Questions the agent couldn't answer wait here until enough callers ask them." },
  answered: { title: "No answered questions yet", body: "Questions you answer into the FAQ, a document, the script or a workflow show here." },
  rejected: { title: "No rejected questions", body: "Rejected questions keep collecting asks quietly and never come back for review." },
};

function Inbox() {
  const router = useRouter();
  const params = useSearchParams();
  const fromUrl = params.get("status");
  const [status, setStatus] = useState<QuestionStatus>(isStatus(fromUrl) ? fromUrl : "needs_review");
  const [q, setQ] = useState("");
  const [agent, setAgent] = useState("");
  const [gap, setGap] = useState("");
  const [sort, setSort] = useState("callers");
  const filters: QuestionFilters = { status, q: q.trim(), agent, gap, sort };
  const list = useQuestions(filters);
  const agents = useQuestionAgents();
  const { data: me } = useMe();
  const timeZone = me?.preferences.time_zone ?? "Asia/Kolkata";
  const data = list.data;
  const month = new Intl.DateTimeFormat("en-US", { month: "long", timeZone }).format(new Date());

  function pick(next: QuestionStatus) {
    setStatus(next);
    router.replace(`/questions?status=${next}`);
  }

  const settingsLink = data ? (
    <Link href="/settings/questions" className={styles.thresholdLink}>
      <SlidersHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
      Threshold: {thresholdLabel(data.settings)}
    </Link>
  ) : undefined;

  let body;
  if (list.isError) {
    body = <StateBlock state="error" title="Could not load caller questions" body={list.error instanceof ApiError ? list.error.detail : undefined} onRetry={() => list.refetch()} />;
  } else if (!data) {
    body = <StateBlock state="loading" title="Loading caller questions" />;
  } else if (data.results.length === 0) {
    const filtered = Boolean(filters.q || agent || gap);
    body = filtered ? (
      <StateBlock state="empty" title="No questions match" body="Try other filters." />
    ) : (
      <StateBlock state="empty" title={EMPTY[status].title} body={EMPTY[status].body} />
    );
  } else {
    body = (
      <Table aria-label="Caller questions">
        <thead>
          <tr>
            <Th>Callers</Th>
            <Th>Question</Th>
            <Th>Gap</Th>
            <Th className={styles.right}>Last asked</Th>
          </tr>
        </thead>
        <tbody>
          {data.results.map((g) => (
            <tr key={g.id} className={styles.row} onClick={() => router.push(`/questions/${g.id}?status=${status}`)}>
              <Td>
                <span className={styles.callers}>{g.callers}</span>
                {g.asks !== g.callers && <span className={styles.asks}>{g.asks} asks</span>}
              </Td>
              <Td>
                <Link href={`/questions/${g.id}?status=${status}`} className={styles.title} onClick={(e) => e.stopPropagation()}>
                  {g.title}
                </Link>
                {g.category && <span className={styles.category}>{g.category}</span>}
                {g.reopened && <Chip tone="bad">Asked again after answering</Chip>}
              </Td>
              <Td>{g.gap ? <Chip tone={GAP_TONES[g.gap]}>{GAP_LABELS[g.gap]}</Chip> : null}</Td>
              <Td className={`${styles.right} mono`}>{formatWhen(g.last_asked_at, timeZone)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    );
  }

  return (
    <>
      <TopBar title="Caller questions" secondary={settingsLink} />
      <div className={styles.page}>
        {data && (
          <p className={styles.intro}>
            {data.month.unanswered_asks} unanswered asks in {month}, {data.month.answered_live} answered and live
          </p>
        )}
        <div role="tablist" aria-label="Question status" className={styles.tabs}>
          {STATUS_TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={t.id === status} className={styles.tab} onClick={() => pick(t.id)}>
              {t.label} <Chip tone={t.id === "needs_review" ? "amber" : "muted"}>{data?.counts[t.id] ?? 0}</Chip>
            </button>
          ))}
        </div>
        <div className={styles.toolbar}>
          <label className={styles.search}>
            <Search size={16} strokeWidth={1.75} aria-hidden="true" />
            <input type="search" placeholder="Search questions…" aria-label="Search questions" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <select className={styles.select} aria-label="Agent" value={agent} onChange={(e) => setAgent(e.target.value)}>
            <option value="">All agents</option>
            {agents.data?.map((a) => (
              <option key={a.id} value={String(a.id)}>
                {a.name}
              </option>
            ))}
          </select>
          <select className={styles.select} aria-label="Gap" value={gap} onChange={(e) => setGap(e.target.value)}>
            <option value="">Any gap</option>
            {Object.entries(GAP_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <select className={styles.select} aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="callers">Most callers</option>
            <option value="asks">Most asks</option>
            <option value="recent">Recently asked</option>
            <option value="oldest">First asked</option>
          </select>
        </div>
        {body}
        {data && status === "needs_review" && data.counts.collecting > 0 && (
          <p className={styles.footnote}>
            {data.counts.collecting} more below the threshold.{" "}
            <button type="button" className={styles.linkButton} onClick={() => pick("collecting")}>
              See them.
            </button>
          </p>
        )}
      </div>
    </>
  );
}
