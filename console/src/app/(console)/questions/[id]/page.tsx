"use client";

import { ChevronLeft, ChevronRight, ExternalLink, Sparkles } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { TopBar } from "@/components/shell/TopBar";
import { Button, Chip, Dialog, Field, StateBlock } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { formatWhen } from "@/lib/format";
import {
  useAgents,
  useDraftAnswer,
  useFaq,
  useKnowledgeList,
  useMe,
  useMergeQuestion,
  useQuestion,
  useQuestionAsks,
  useQuestions,
  useRejectQuestion,
  useReopenQuestion,
  useResolveQuestion,
  useWorkflow,
  useWorkflows,
} from "@/lib/queries";
import { DESTINATIONS, GAP_LABELS, GAP_TONES, STATUS_TABS, clockOf } from "@/lib/questions";
import { canEdit as roleCanEdit } from "@/lib/roles";
import type { QuestionAsk, QuestionDestination, QuestionDetail, QuestionStatus, ResolveBody } from "@/lib/types";
import styles from "../questions.module.css";

export default function QuestionReviewPage() {
  return (
    <Suspense>
      <Review />
    </Suspense>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function Review() {
  const { id: raw } = useParams<{ id: string }>();
  const id = Number(raw);
  const params = useSearchParams();
  const router = useRouter();
  const status = (STATUS_TABS.find((t) => t.id === params.get("status"))?.id ?? "needs_review") as QuestionStatus;
  const question = useQuestion(id);
  const asks = useQuestionAsks(id);
  const siblings = useQuestions({ status, sort: "callers" });
  const { data: me } = useMe();
  const editable = roleCanEdit(me?.role);
  const timeZone = me?.preferences.time_zone ?? "Asia/Kolkata";
  const tabLabel = STATUS_TABS.find((t) => t.id === status)?.label ?? "Needs review";

  const ids = siblings.data?.results.map((g) => g.id) ?? [];
  const at = ids.indexOf(id);
  const go = (to: number | undefined) => to !== undefined && router.push(`/questions/${to}?status=${status}`);

  const crumbs = [
    { label: "Caller questions", href: `/questions?status=${status}` },
    { label: at >= 0 ? `${tabLabel}, ${at + 1} of ${ids.length}` : tabLabel },
  ];
  const nav = (
    <>
      <Button disabled={at <= 0} onClick={() => go(ids[at - 1])}>
        <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" /> Previous
      </Button>
      <Button disabled={at < 0 || at >= ids.length - 1} onClick={() => go(ids[at + 1])}>
        Next question <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
      </Button>
    </>
  );

  if (question.isError) {
    return (
      <>
        <TopBar breadcrumb={crumbs} />
        <div className={styles.page}>
          <StateBlock
            state="error"
            title={question.error instanceof ApiError && question.error.status === 404 ? "This question doesn't exist" : "Could not load this question"}
            body={question.error instanceof ApiError ? question.error.detail : undefined}
            onRetry={() => question.refetch()}
          />
        </div>
      </>
    );
  }
  if (!question.data) {
    return (
      <>
        <TopBar breadcrumb={crumbs} />
        <div className={styles.page}>
          <StateBlock state="loading" title="Loading question" />
        </div>
      </>
    );
  }
  const g = question.data;

  return (
    <>
      <TopBar breadcrumb={crumbs} secondary={nav} />
      <div className={styles.page}>
        <header className={styles.head}>
          <h1 className={styles.h1}>{g.title}</h1>
          <div className={styles.chips}>
            {g.gap && <Chip tone={GAP_TONES[g.gap]}>{GAP_LABELS[g.gap]}</Chip>}
            {g.version && <Chip tone="neutral">{`${g.version.agent} v${g.version.number}`}</Chip>}
            {g.category && <Chip tone="neutral">{g.category}</Chip>}
            {g.reopened && <Chip tone="bad">Asked again after answering</Chip>}
            {g.status === "merged" && <Chip tone="muted">Merged</Chip>}
          </div>
          <dl className={styles.facts}>
            <div><dt>Different callers</dt><dd>{g.total_callers}</dd></div>
            <div><dt>Times asked</dt><dd>{g.total_asks}</dd></div>
            <div><dt>First asked</dt><dd className="mono">{formatWhen(g.first_asked_at, timeZone)}</dd></div>
            <div><dt>Last asked</dt><dd className="mono">{formatWhen(g.last_asked_at, timeZone)}</dd></div>
            <div><dt>Calls</dt><dd>{g.calls}</dd></div>
          </dl>
          {g.draft?.note && <p className={styles.note}>{g.draft.note}</p>}
        </header>
        <div className={styles.reviewGrid}>
          <section className={styles.evidence} aria-labelledby="evidence-h">
            <h2 id="evidence-h" className={styles.h2}>
              Calls where it was asked{asks.data ? ` (${asks.data.results.length} of ${asks.data.total} shown)` : ""}
            </h2>
            {asks.isError ? (
              <StateBlock state="error" title="Could not load the calls" body={asks.error instanceof ApiError ? asks.error.detail : undefined} onRetry={() => asks.refetch()} />
            ) : !asks.data ? (
              <StateBlock state="loading" title="Loading calls" />
            ) : asks.data.results.length === 0 ? (
              <StateBlock state="empty" title="No calls" body="The calls of this question were removed by the retention policy." />
            ) : (
              asks.data.results.map((a) => <AskCard key={a.id} ask={a} timeZone={timeZone} />)
            )}
            {g.phrasings.length > 0 && (
              <>
                <h2 className={styles.h2}>How callers asked it</h2>
                <ul className={styles.phrasings}>
                  {g.phrasings.map((p) => (
                    <li key={p.text}>
                      <span>{p.text}</span>
                      <span className={styles.muted}>{plural(p.count, "time")}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <aside className={styles.side} aria-label="Answer it">
            {g.status === "answered" || g.status === "rejected" || g.status === "merged" ? (
              <Outcome g={g} editable={editable} timeZone={timeZone} />
            ) : editable ? (
              <AnswerForm g={g} onDone={() => go(ids[at + 1])} />
            ) : (
              <p className={styles.muted}>Only editors can answer questions.</p>
            )}
          </aside>
        </div>
      </div>
    </>
  );
}

function AskCard({ ask, timeZone }: { ask: QuestionAsk; timeZone: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const seek = () => {
    if (audio.current && ask.recording_at_s != null) audio.current.currentTime = ask.recording_at_s;
  };
  return (
    <article className={styles.ask}>
      <header className={styles.askHead}>
        <span className={styles.askCaller}>{ask.caller_ending ? `Caller ending ${ask.caller_ending}` : "Caller"}</span>
        <span className={`${styles.muted} mono`}>{formatWhen(ask.started_at, timeZone)}</span>
        {ask.disposition && <Chip tone="neutral">{ask.disposition}</Chip>}
        <Chip tone={GAP_TONES[ask.gap]}>{GAP_LABELS[ask.gap]}</Chip>
        <Link href={`/calls?room=${encodeURIComponent(ask.room)}`} className={styles.openCall}>
          Open call <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
        </Link>
      </header>
      {ask.recording_url ? (
        <div className={styles.player}>
          <audio ref={audio} controls preload="metadata" src={ask.recording_url} onLoadedMetadata={seek} aria-label={`Recording of the call with caller ${ask.caller_ending}`} />
          {ask.recording_at_s != null && (
            <button type="button" className={styles.linkButton} onClick={seek}>
              Jump to {clockOf(ask.recording_at_s)}
            </button>
          )}
        </div>
      ) : (
        <p className={styles.muted}>No recording of this call.</p>
      )}
      <ol className={styles.lines}>
        {(ask.lines.length ? ask.lines : [
          { speaker: "caller" as const, text: ask.text, at_s: ask.at_s, highlight: "question" as const },
          ...(ask.agent_reply ? [{ speaker: "agent" as const, text: ask.agent_reply, at_s: null, highlight: "reply" as const }] : []),
        ]).map((ln, i) => (
          <li key={i} className={styles.line} data-highlight={ln.highlight ?? undefined}>
            <span className={`${styles.at} mono`}>{clockOf(ln.at_s)}</span>
            <span className={styles.lineText}>
              <strong>{ln.speaker === "agent" ? "Agent" : "Caller"}:</strong> &ldquo;{ln.text}&rdquo;
            </span>
          </li>
        ))}
      </ol>
    </article>
  );
}

function Outcome({ g, editable, timeZone }: { g: QuestionDetail; editable: boolean; timeZone: string }) {
  const reopen = useReopenQuestion(g.id);
  const dest = DESTINATIONS.find((d) => d.id === g.resolution?.destination)?.label;
  return (
    <div className={styles.card}>
      {g.status === "answered" && g.resolution && (
        <>
          <h2 className={styles.h2}>Answered</h2>
          <p className={styles.answerText}>{g.resolution.answer}</p>
          <p className={styles.muted}>
            In the {dest ?? "FAQ"}
            {g.resolution.resolved_by ? `, by ${g.resolution.resolved_by}` : ""} {formatWhen(g.resolution.resolved_at, timeZone)}.{" "}
            {g.resolution.resolved_in_version
              ? `Live since ${g.resolution.resolved_in_version.agent} v${g.resolution.resolved_in_version.number}.`
              : "Not published yet: callers don't hear it until an agent is published."}
          </p>
          {g.resolution.destination === "faq" && typeof g.resolution.target.faq_id === "number" && (
            <Link href={`/knowledge/${g.resolution.target.faq_id}`}>Open {typeof g.resolution.target.name === "string" ? g.resolution.target.name : "the FAQ"}</Link>
          )}
        </>
      )}
      {g.status === "rejected" && g.rejection && (
        <>
          <h2 className={styles.h2}>Rejected</h2>
          <p className={styles.answerText}>{g.rejection.reason}</p>
          <p className={styles.muted}>
            {g.rejection.rejected_by ? `By ${g.rejection.rejected_by} ` : ""}
            {formatWhen(g.rejection.rejected_at, timeZone)}. It keeps collecting asks but won&apos;t come back for review.
          </p>
        </>
      )}
      {g.status === "merged" && (
        <p className={styles.muted}>
          Merged into <Link href={`/questions/${g.merged_into}`}>another question</Link>.
        </p>
      )}
      {editable && g.status !== "merged" && (
        <Button loading={reopen.isPending} onClick={() => reopen.mutate({})}>
          Reopen
        </Button>
      )}
    </div>
  );
}

function AnswerForm({ g, onDone }: { g: QuestionDetail; onDone: () => void }) {
  const resolve = useResolveQuestion(g.id);
  const reject = useRejectQuestion(g.id);
  const merge = useMergeQuestion(g.id);
  const draft = useDraftAnswer(g.id);
  const docs = useKnowledgeList();
  const faqs = docs.data?.filter((d) => d.kind === "faq") ?? [];
  const { data: agents } = useAgents();
  const workflows = useWorkflows();
  const open = useQuestions({ status: "needs_review" });
  const collecting = useQuestions({ status: "collecting" });

  const [answer, setAnswer] = useState(g.draft?.answer ?? "");
  const [question, setQuestion] = useState(g.title);
  const [dest, setDest] = useState<QuestionDestination>(g.draft?.destination || "faq");
  const [category, setCategory] = useState(g.category);
  const [docId, setDocId] = useState("");
  const [faqPick, setFaqPick] = useState("");
  // With one FAQ there is nothing to pick; with none, the server makes the first one.
  const faqId = faqPick || (faqs.length === 1 ? String(faqs[0].id) : "");
  const faq = useFaq(faqId ? Number(faqId) : undefined);
  const [agentId, setAgentId] = useState("");
  const [workflowId, setWorkflowId] = useState("");
  const [stepId, setStepId] = useState("");
  const [publish, setPublish] = useState(true);
  const [notify, setNotify] = useState(true);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [merging, setMerging] = useState(false);
  const [into, setInto] = useState("");
  const [result, setResult] = useState<string[] | null>(null);
  const workflow = useWorkflow(Number(workflowId), { enabled: Boolean(workflowId) });

  // Ask for a draft once, when the workspace wants drafts and there is none yet.
  const asked = useRef(false);
  useEffect(() => {
    if (g.draft_answers && !g.draft && !asked.current) {
      asked.current = true;
      draft.mutate({}, { onSuccess: (d) => d.draft && setAnswer((a) => a || d.draft!.answer) });
    }
  }, [g.draft_answers, g.draft, draft]);

  const target: ResolveBody["target"] =
    dest === "faq" ? (faqId ? { faq_id: Number(faqId) } : undefined) : dest === "document" ? { document_id: Number(docId) } : dest === "script" ? { agent_id: Number(agentId) } : dest === "workflow" ? { workflow_id: Number(workflowId), step_id: stepId } : undefined;
  const ready = answer.trim() && ((dest === "faq" && docs.data && (faqs.length === 0 || faqId)) || (dest === "document" && docId) || (dest === "script" && agentId) || (dest === "workflow" && workflowId && stepId));
  const others = [...(open.data?.results ?? []), ...(collecting.data?.results ?? [])].filter((o) => o.id !== g.id);

  function save() {
    // mutateAsync: the answered question replaces this form, so per-call callbacks would never run.
    resolve
      .mutateAsync({ destination: dest, answer: answer.trim(), question: question.trim(), category: category.trim(), target, publish, notify_again: notify })
      .then((r) => (r.publish_errors.length ? setResult(r.publish_errors) : onDone()))
      .catch(() => undefined);
  }

  return (
    <div className={styles.card}>
      <div className={styles.cardHead}>
        <h2 className={styles.h2}>Answer it</h2>
        {g.draft && <span className={styles.muted}>Resolution draft</span>}
      </div>
      <Field label="Question" value={question} maxLength={300} onChange={(e) => setQuestion(e.target.value)} />
      <Field
        label="Answer"
        control="textarea"
        rows={5}
        value={answer}
        maxLength={4000}
        placeholder={draft.isPending ? "Drafting an answer…" : "What the agent should say"}
        onChange={(e) => setAnswer(e.target.value)}
        hint={
          g.draft || draft.isSuccess ? (
            <span className={styles.drafted}>
              <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" /> Drafted for you. Check the facts and fill in anything in [brackets].
            </span>
          ) : undefined
        }
      />
      {!g.draft && !draft.isPending && (
        <Button size="sm" variant="text" onClick={() => draft.mutate({}, { onSuccess: (d) => d.draft && setAnswer(d.draft.answer) })}>
          <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" /> Draft an answer
        </Button>
      )}
      {draft.error instanceof ApiError && <p className={styles.error}>{draft.error.detail}</p>}

      <fieldset className={styles.radios}>
        <legend>Where the answer goes</legend>
        {DESTINATIONS.map((d) => (
          <label key={d.id} className={styles.radio}>
            <input type="radio" name="destination" value={d.id} checked={dest === d.id} onChange={() => setDest(d.id)} />
            <span>{d.label}</span>
            {g.draft?.destination === d.id && <Chip tone="amber">Suggested</Chip>}
          </label>
        ))}
      </fieldset>

      {dest === "faq" && (
        <>
          {faqs.length > 1 && (
            <Field label="FAQ" control="select" value={faqId} onChange={(e) => setFaqPick(e.target.value)}>
              <option value="">Pick a FAQ</option>
              {faqs.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title}
                </option>
              ))}
            </Field>
          )}
          <Field label="FAQ category" value={category} list="question-faq-categories" maxLength={80} onChange={(e) => setCategory(e.target.value)} />
          <datalist id="question-faq-categories">
            {faq.data?.categories.map((c) => <option key={c} value={c} />)}
          </datalist>
        </>
      )}
      {dest === "document" && (
        <Field label="Knowledge document" control="select" value={docId} onChange={(e) => setDocId(e.target.value)}>
          <option value="">Pick a document</option>
          {docs.data?.filter((d) => d.kind === "doc").map((d) => (
            <option key={d.id} value={d.id}>{d.title}</option>
          ))}
        </Field>
      )}
      {dest === "script" && (
        <Field label="Agent" control="select" value={agentId} onChange={(e) => setAgentId(e.target.value)} hint='Added to a "Caller questions" section of the script.'>
          <option value="">Pick an agent</option>
          {agents?.filter((a) => a.status !== "archived").map((a) => (
            <option key={a.id} value={a.id}>{a.name}</option>
          ))}
        </Field>
      )}
      {dest === "workflow" && (
        <>
          <Field label="Workflow" control="select" value={workflowId} onChange={(e) => { setWorkflowId(e.target.value); setStepId(""); }}>
            <option value="">Pick a workflow</option>
            {workflows.data?.map((w) => (
              <option key={w.id} value={w.id}>{w.name}</option>
            ))}
          </Field>
          {workflowId && (
            <Field label="Step" control="select" value={stepId} onChange={(e) => setStepId(e.target.value)} hint="The answer is added to what this step says.">
              <option value="">Pick a step</option>
              {workflow.data?.graph.steps.map((s) => (
                <option key={s.id} value={s.id}>{s.name || s.id}</option>
              ))}
            </Field>
          )}
        </>
      )}
      <p className={styles.preview}>+ {question.trim() || g.title}</p>
      <label className={styles.check}>
        <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Publish after saving
      </label>
      <label className={styles.check}>
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> Tell me if it&apos;s asked again
      </label>
      {resolve.error instanceof ApiError && <p className={styles.error} role="alert">{resolve.error.detail}</p>}
      {result && (
        <div className={styles.errorBox} role="alert">
          <p>Saved, but the agent wasn&apos;t published:</p>
          {result.map((e) => <p key={e}>{e}</p>)}
        </div>
      )}
      <div className={styles.actions}>
        <Button variant="primary" disabled={!ready} loading={resolve.isPending} onClick={save}>
          Save answer
        </Button>
        <Button onClick={() => setRejecting(true)}>Reject</Button>
        {others.length > 0 && <Button variant="text" onClick={() => setMerging(true)}>Merge</Button>}
      </div>

      <Dialog
        open={rejecting}
        onClose={() => setRejecting(false)}
        title="Reject this question?"
        footer={
          <>
            <Button onClick={() => setRejecting(false)}>Cancel</Button>
            <Button variant="danger" disabled={!reason.trim()} loading={reject.isPending} onClick={() => reject.mutateAsync({ reason: reason.trim() }).then(onDone, () => undefined)}>
              Reject
            </Button>
          </>
        }
      >
        <Field label="Why?" control="textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} hint="It keeps collecting asks but won't come back for review." error={reject.error instanceof ApiError ? reject.error.detail : null} />
      </Dialog>
      <Dialog
        open={merging}
        onClose={() => setMerging(false)}
        title="Merge into another question"
        footer={
          <>
            <Button onClick={() => setMerging(false)}>Cancel</Button>
            <Button variant="primary" disabled={!into} loading={merge.isPending} onClick={() => merge.mutateAsync({ into: Number(into) }).then(onDone, () => undefined)}>
              Merge
            </Button>
          </>
        }
      >
        <Field label="Same question as" control="select" value={into} onChange={(e) => setInto(e.target.value)} hint="Its calls move to that question." error={merge.error instanceof ApiError ? merge.error.detail : null}>
          <option value="">Pick a question</option>
          {others.map((o) => (
            <option key={o.id} value={o.id}>{o.title}</option>
          ))}
        </Field>
      </Dialog>
    </div>
  );
}
