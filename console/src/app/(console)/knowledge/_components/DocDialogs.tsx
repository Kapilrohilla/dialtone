import { useState } from "react";
import { Button, Dialog, Field } from "@/components/ui";
import { useDeleteDoc, useSaveDoc } from "@/lib/queries";
import type { KnowledgeListItem } from "@/lib/types";
import { kindLabel } from "./LinkAgentsDialog";
import styles from "../knowledge.module.css";

export const usedBy = (n: number) => (n === 0 ? "Not used by any agent" : `Used by ${n} agent${n === 1 ? "" : "s"}`);

/** Confirms deleting a document or FAQ. `extra` adds a sentence, e.g. about unsaved edits. */
export function DeleteDocDialog({ doc, extra, onClose, onDeleted }: { doc: KnowledgeListItem; extra?: string; onClose: () => void; onDeleted?: () => void }) {
  const remove = useDeleteDoc();
  const what = kindLabel(doc);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Delete ${doc.title.trim() || `this ${what}`}?`}
      footer={
        <>
          <Button onClick={onClose}>Keep it</Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() =>
              remove.mutate(doc.id, {
                onSuccess: () => {
                  onClose();
                  onDeleted?.();
                },
                onError: onClose,
              })
            }
          >
            Delete {what}
          </Button>
        </>
      }
    >
      <p className={styles.dialogText}>
        {doc.used_by > 0
          ? `${usedBy(doc.used_by)}. Agents stop quoting it once they are published again; until then callers still hear it.`
          : "No agent uses it."}
        {extra ? ` ${extra}` : ""}
      </p>
    </Dialog>
  );
}

export function RenameDocDialog({ doc, onClose }: { doc: KnowledgeListItem; onClose: () => void }) {
  const save = useSaveDoc(doc.id);
  const [title, setTitle] = useState(doc.title);
  const clean = title.trim();
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Rename ${kindLabel(doc)}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={!clean || clean === doc.title} onClick={() => save.mutate({ title: clean }, { onSuccess: onClose })}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Title" value={title} maxLength={200} autoFocus onChange={(e) => setTitle(e.target.value)} />
    </Dialog>
  );
}
