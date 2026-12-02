"use client";

import { FileUp, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { TopBar } from "@/components/shell/TopBar";
import { Button, Chip, Dialog, Field, Menu, StateBlock } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAgents, useCreateFaqEntry, useDeleteFaqEntry, useFaq, useImportFaq, usePublish, useUpdateFaqEntry, type FaqWrite } from "@/lib/queries";
import type { FaqEntry, KnowledgeDoc } from "@/lib/types";
import { DeleteDocDialog, RenameDocDialog } from "./DocDialogs";
import { DocSidePanel } from "./DocSidePanel";
import { LinkAgentsDialog } from "./LinkAgentsDialog";
import styles from "./faq.module.css";
import kb from "../knowledge.module.css";

const GENERAL = "General";
type Source = "any" | "questions" | "manual";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

type Props = { doc: KnowledgeDoc; canEdit: boolean; timeZone: string };

/** One FAQ: its questions, edited one at a time, and the agents that quote it once published. */
export function FaqView({ doc, canEdit: editable, timeZone }: Props) {
  const router = useRouter();
  const faq = useFaq(doc.id);
  const { data: agents } = useAgents();
  const publish = usePublish();
  const importFaq = useImportFaq(doc.id);
  const fileRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [source, setSource] = useState<Source>("any");
  const [category, setCategory] = useState("");
  const [editing, setEditing] = useState<FaqEntry | "new" | null>(null);
  const [linking, setLinking] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Publishing helps only when the published agent quotes this FAQ.
  const published = faq.data?.has_published_agent ? agents?.find((a) => a.status === "published") : undefined;
  const fromQuestions = faq.data?.entries.filter((e) => e.source_group).length ?? 0;

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows = (faq.data?.entries ?? []).filter((e) => {
      if (source === "questions" && !e.source_group) return false;
      if (source === "manual" && e.source_group) return false;
      if (category && (e.category.trim() || GENERAL) !== category) return false;
      if (!needle) return true;
      return [e.question, e.answer, e.category, ...e.alternates].some((t) => t.toLowerCase().includes(needle));
    });
    const out = new Map<string, FaqEntry[]>();
    for (const e of rows) {
      const key = e.category.trim() || GENERAL;
      out.set(key, [...(out.get(key) ?? []), e]);
    }
    return [...out.entries()].sort(([a], [b]) => (a === GENERAL ? 1 : b === GENERAL ? -1 : a.localeCompare(b)));
  }, [faq.data, q, source, category]);

  const actions = editable ? (
    <>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv"
        hidden
        aria-label="CSV file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) importFaq.mutate(f);
          e.target.value = "";
        }}
      />
      <Button loading={importFaq.isPending} onClick={() => fileRef.current?.click()}>
        <FileUp size={16} strokeWidth={1.75} aria-hidden="true" /> Import CSV
      </Button>
      <Menu
        label={`More actions for ${doc.title}`}
        items={[
          { label: "Rename", onSelect: () => setRenaming(true) },
          { label: "Choose agents…", onSelect: () => setLinking(true) },
          { label: "Delete FAQ", danger: true, onSelect: () => setDeleting(true) },
        ]}
      />
    </>
  ) : undefined;

  const topBar = (
    <TopBar
      breadcrumb={[{ label: "Knowledge base", href: "/knowledge" }, { label: doc.title }]}
      chip={<Chip tone="amber">FAQ</Chip>}
      secondary={actions}
      primary={
        editable ? (
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" /> Add question
          </Button>
        ) : undefined
      }
    />
  );

  let body;
  if (faq.isError) {
    body = <StateBlock state="error" title="Could not load the FAQ" body={faq.error instanceof ApiError ? faq.error.detail : undefined} onRetry={() => faq.refetch()} />;
  } else if (!faq.data) {
    body = <StateBlock state="loading" title="Loading the FAQ" />;
  } else if (faq.data.entries.length === 0) {
    body = (
      <StateBlock
        state="empty"
        title="No questions yet"
        body="Add the questions callers ask and their answers. The agents that use this FAQ quote it once they are published. Questions callers keep asking show up in Caller questions."
        action={editable ? <Button variant="primary" onClick={() => setEditing("new")}>Add question</Button> : undefined}
      />
    );
  } else {
    body = (
      <>
        <div className={styles.toolbar}>
          <label className={styles.search}>
            <Search size={16} strokeWidth={1.75} aria-hidden="true" />
            <input type="search" placeholder="Search FAQ…" aria-label="Search FAQ" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <select className={styles.select} aria-label="Source" value={source} onChange={(e) => setSource(e.target.value as Source)}>
            <option value="any">Any source</option>
            <option value="questions">From caller questions</option>
            <option value="manual">Added by hand</option>
          </select>
          {faq.data.categories.length > 0 && (
            <select className={styles.select} aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {[...faq.data.categories, ...(faq.data.entries.some((e) => !e.category.trim()) ? [GENERAL] : [])].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <span className={styles.spacer} />
          {faq.data.unpublished > 0 && <span className={styles.unpublished}>{faq.data.unpublished} unpublished</span>}
          {editable && published && faq.data.unpublished > 0 && (
            <Button loading={publish.isPending} onClick={() => publish.mutate(published.id, { onSuccess: () => faq.refetch() })}>
              Publish {published.name}
            </Button>
          )}
        </div>
        {publish.error instanceof ApiError && (
          <div className={styles.errors} role="alert">
            {(publish.error.fields.errors ?? [publish.error.detail]).map((e) => (
              <p key={e}>{e}</p>
            ))}
          </div>
        )}
        {groups.length === 0 ? (
          <p className={styles.muted}>No questions match.</p>
        ) : (
          groups.map(([category, entries]) => (
            <section key={category} className={styles.group} aria-label={category}>
              <h2 className={styles.groupTitle}>{category}</h2>
              {entries.map((e) => (
                <article key={e.id} className={styles.entry}>
                  <div className={styles.entryText}>
                    <h3 className={styles.question}>{e.question}</h3>
                    <p className={styles.answer}>{e.answer}</p>
                    {e.alternates.length > 0 && <p className={styles.alternates}>Also asked as: {e.alternates.join("; ")}</p>}
                    <p className={styles.meta}>
                      {e.source_group ? (
                        <Link href={`/questions/${e.source_group.id}`}>
                          <Chip tone="ok">From caller questions, {plural(e.source_group.callers, "caller")}</Chip>
                        </Link>
                      ) : (
                        e.created_by && <span>Added by {e.created_by}</span>
                      )}
                      {!e.published && <Chip tone="amber">Not published</Chip>}
                    </p>
                  </div>
                  {editable && (
                    <Button size="sm" onClick={() => setEditing(e)} aria-label={`Edit ${e.question}`}>
                      Edit
                    </Button>
                  )}
                </article>
              ))}
            </section>
          ))
        )}
      </>
    );
  }

  return (
    <>
      {topBar}
      <div className={kb.detail}>
        <div className={`${kb.detailMain} ${styles.page}`}>
          {faq.data && !faq.data.has_published_agent && faq.data.entries.length > 0 && (
            <p className={styles.notice}>
              {doc.agents.length === 0
                ? "No agent uses this FAQ yet, so callers don't hear it. Choose the agents that should quote it."
                : "The live agent doesn't use this FAQ. Agents that use it quote it once they are published."}
            </p>
          )}
          {body}
        </div>
        <DocSidePanel doc={doc} canEdit={editable} timeZone={timeZone} onChooseAgents={() => setLinking(true)}>
          {fromQuestions > 0 && (
            <section className={kb.card} aria-labelledby="from-questions">
              <h2 id="from-questions" className={kb.cardTitle}>
                From caller questions
              </h2>
              <p className={kb.cardNote}>
                {plural(fromQuestions, "question")} here answered what callers kept asking.{" "}
                <Link href="/questions?status=answered">View in Caller questions</Link>
              </p>
            </section>
          )}
        </DocSidePanel>
      </div>
      {editing && (
        <EntryDialog
          faqId={doc.id}
          entry={editing === "new" ? null : editing}
          categories={faq.data?.categories ?? []}
          onClose={() => setEditing(null)}
        />
      )}
      {linking && <LinkAgentsDialog doc={doc} onClose={() => setLinking(false)} />}
      {renaming && <RenameDocDialog doc={doc} onClose={() => setRenaming(false)} />}
      {deleting && <DeleteDocDialog doc={doc} onClose={() => setDeleting(false)} onDeleted={() => router.replace("/knowledge")} />}
    </>
  );
}

function EntryDialog({ faqId, entry, categories, onClose }: { faqId: number; entry: FaqEntry | null; categories: string[]; onClose: () => void }) {
  const create = useCreateFaqEntry(faqId);
  const update = useUpdateFaqEntry();
  const remove = useDeleteFaqEntry();
  const [question, setQuestion] = useState(entry?.question ?? "");
  const [answer, setAnswer] = useState(entry?.answer ?? "");
  const [category, setCategory] = useState(entry?.category ?? "");
  const [alternates, setAlternates] = useState((entry?.alternates ?? []).join("\n"));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const saving = create.isPending || update.isPending;
  const error = (create.error ?? update.error) instanceof ApiError ? ((create.error ?? update.error) as ApiError).detail : null;

  function save() {
    const body: FaqWrite = {
      question: question.trim(),
      answer: answer.trim(),
      category: category.trim(),
      alternates: alternates.split("\n").map((a) => a.trim()).filter(Boolean),
    };
    if (entry) update.mutate({ id: entry.id, ...body }, { onSuccess: onClose });
    else create.mutate(body, { onSuccess: onClose });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={entry ? "Edit question" : "Add question"}
      size="lg"
      footer={
        <>
          {entry &&
            (confirmDelete ? (
              <Button className={styles.footerStart} variant="danger" loading={remove.isPending} onClick={() => remove.mutate(entry.id, { onSuccess: onClose })}>
                Delete for good
              </Button>
            ) : (
              <Button className={styles.footerStart} variant="danger" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            ))}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={saving} disabled={!question.trim() || !answer.trim()} onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <Field label="Question" value={question} maxLength={300} autoFocus onChange={(e) => setQuestion(e.target.value)} />
        <Field label="Answer" control="textarea" rows={6} value={answer} maxLength={4000} onChange={(e) => setAnswer(e.target.value)} hint="What the agent says. Callers hear it after the next publish." />
        <Field label="Category" value={category} maxLength={80} list="faq-categories" onChange={(e) => setCategory(e.target.value)} placeholder="General" hint="Groups the FAQ list. Leave empty for General." />
        <datalist id="faq-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        <Field label="Other ways callers ask it" control="textarea" rows={3} placeholder="Deposit cash mein de sakte hain?" value={alternates} onChange={(e) => setAlternates(e.target.value)} hint="One per line, in any language." />
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
