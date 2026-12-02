"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, Dialog, Menu } from "@/components/ui";
import { TopBar } from "@/components/shell/TopBar";
import { useSaveDoc, type DocUpdate } from "@/lib/queries";
import type { KnowledgeDoc } from "@/lib/types";
import { useLeaveGuard } from "@/lib/useLeaveGuard";
import { DeleteDocDialog } from "./DocDialogs";
import { DocEditor, type EditorMode } from "./DocEditor";
import { DocSidePanel } from "./DocSidePanel";
import { LinkAgentsDialog } from "./LinkAgentsDialog";
import { VersionHistory } from "./VersionHistory";
import styles from "../knowledge.module.css";

/** The text being edited, plus the saved text (and its revision) it was started from. */
type Draft = { id: number; rev: number; baseTitle: string; baseBody: string; title: string; body: string };

/** One field after a save: a saved field is now the saved text, an unedited one takes the server's text (it may
 *  be newer), and an edit made while saving stays. */
function settle(value: string, base: string, sent: string | undefined, saved: string, norm: (v: string) => string) {
  if (sent !== undefined) return { value: norm(value) === sent ? saved : value, base: saved };
  if (norm(value) === base) return { value: saved, base: saved };
  return { value, base };
}

function afterSave(d: Draft, saved: KnowledgeDoc, sent: DocUpdate): Draft {
  const title = settle(d.title, d.baseTitle, sent.title, saved.title, (v) => v.trim());
  const body = settle(d.body, d.baseBody, sent.body_md, saved.body_md, (v) => v);
  return { ...d, rev: saved.current_revision, title: title.value, baseTitle: title.base, body: body.value, baseBody: body.base };
}

const seed = (d: KnowledgeDoc): Draft => ({ id: d.id, rev: d.current_revision, baseTitle: d.title, baseBody: d.body_md, title: d.title, body: d.body_md });

type Props = { doc: KnowledgeDoc; canEdit: boolean; timeZone: string };

/** One document: edited in place, saved on Save or ⌘S, with the agents that quote it beside it. */
export function DocView({ doc, canEdit, timeZone }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => seed(doc));
  const save = useSaveDoc(doc.id, (saved, sent) => setDraft((d) => (d.id === saved.id ? afterSave(d, saved, sent) : d)));
  const [mode, setMode] = useState<EditorMode>("rich");
  const [history, setHistory] = useState(false);
  const [linking, setLinking] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // A newer saved revision replaces an untouched draft silently; an edited one is kept and the person is told.
  const touched = (d: Draft) => d.title.trim() !== d.baseTitle || d.body !== d.baseBody;
  let newerSaved = false;
  if (doc.current_revision > draft.rev) {
    if (touched(draft)) newerSaved = true;
    else setDraft(seed(doc));
  }

  // Only the fields this person edited are sent, so a newer saved body is never replaced by an old one.
  const changes: DocUpdate = {};
  if (draft.title.trim() !== draft.baseTitle) changes.title = draft.title.trim();
  if (draft.body !== draft.baseBody) changes.body_md = draft.body;
  const dirty = Object.keys(changes).length > 0;
  const { pending, guarded, stay, leave } = useLeaveGuard(dirty);

  const latest = useRef({ dirty, changes, canSave: canEdit && !save.isPending, save });
  useEffect(() => {
    latest.current = { dirty, changes, canSave: canEdit && !save.isPending, save };
  });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "s") return;
      e.preventDefault();
      const { dirty, changes, canSave, save } = latest.current;
      if (dirty && canSave) save.mutate(changes);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const title = draft.title.trim() || "Untitled document";
  const menu = canEdit
    ? [
        { label: "Choose agents…", onSelect: () => setLinking(true) },
        { label: "Delete document", danger: true, onSelect: () => setDeleting(true) },
      ]
    : [];

  return (
    <>
      <TopBar
        breadcrumb={[{ label: "Knowledge base", href: "/knowledge" }, { label: title }]}
        status={dirty ? <span className={styles.unsaved}>Unsaved changes</span> : undefined}
        secondary={
          <>
            <Button variant="text" onClick={() => setHistory(true)}>
              Version history
            </Button>
            {menu.length > 0 && <Menu label={`More actions for ${title}`} items={menu} />}
          </>
        }
        primary={
          canEdit ? (
            <Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(changes)}>
              Save
            </Button>
          ) : undefined
        }
      />
      <div className={styles.detail}>
        <div className={styles.detailMain}>
          <DocEditor
            title={draft.title}
            body={draft.body}
            mode={mode}
            readOnly={!canEdit}
            onTitle={(t) => setDraft((d) => ({ ...d, title: t }))}
            onBody={(b) => setDraft((d) => ({ ...d, body: b }))}
            onMode={setMode}
            onLoadTheirs={newerSaved ? () => guarded(() => setDraft(seed(doc))) : undefined}
          />
        </div>
        <DocSidePanel doc={doc} canEdit={canEdit} timeZone={timeZone} onChooseAgents={() => setLinking(true)} />
      </div>
      <VersionHistory
        docId={doc.id}
        open={history}
        onClose={() => setHistory(false)}
        timeZone={timeZone}
        canEdit={canEdit}
        onRestore={(body) =>
          guarded(() => {
            setDraft((d) => ({ ...d, body }));
            setHistory(false);
          })
        }
      />
      {linking && <LinkAgentsDialog doc={doc} onClose={() => setLinking(false)} />}
      {deleting && (
        <DeleteDocDialog
          doc={doc}
          extra={dirty ? "Your unsaved edits are lost too." : undefined}
          onClose={() => setDeleting(false)}
          onDeleted={() => router.replace("/knowledge")}
        />
      )}
      <Dialog
        open={pending !== null}
        onClose={stay}
        title={`Discard unsaved changes to ${title}?`}
        footer={
          <>
            <Button onClick={stay}>Keep editing</Button>
            <Button variant="danger" onClick={leave}>
              Discard
            </Button>
          </>
        }
      >
        <p className={styles.dialogText}>Your edits have not been saved. Agents keep quoting the saved text until you save.</p>
      </Dialog>
    </>
  );
}
