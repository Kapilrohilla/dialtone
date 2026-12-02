import Link from "next/link";
import { useState } from "react";
import { Button, Dialog, StateBlock } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAgents, useLinkAgents } from "@/lib/queries";
import type { KnowledgeListItem } from "@/lib/types";
import styles from "../knowledge.module.css";

export function kindLabel(doc: Pick<KnowledgeListItem, "kind">) {
  return doc.kind === "faq" ? "FAQ" : "document";
}

/** Check the agents that should quote this document or FAQ. Archived agents aren't offered. */
export function LinkAgentsDialog({ doc, onClose }: { doc: KnowledgeListItem; onClose: () => void }) {
  const { data: agents, isError, error, refetch } = useAgents();
  const link = useLinkAgents(doc.id);
  const [checked, setChecked] = useState(() => new Set(doc.agents.map((a) => a.id)));
  const live = agents?.filter((a) => a.status !== "archived");

  function toggle(id: number) {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setChecked(next);
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Agents that use ${doc.title}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={link.isPending} disabled={!live} onClick={() => link.mutate([...checked], { onSuccess: onClose })}>
            Save
          </Button>
        </>
      }
    >
      {isError ? (
        <StateBlock state="error" title="Could not load agents" body={error instanceof ApiError ? error.detail : undefined} onRetry={() => refetch()} />
      ) : !live ? (
        <StateBlock state="loading" title="Loading agents" />
      ) : live.length === 0 ? (
        <StateBlock state="empty" title="No agents yet." action={<Link href="/agents">Open agents</Link>} />
      ) : (
        <>
          <ul className={styles.checkList}>
            {live.map((a) => (
              <li key={a.id}>
                <label className={styles.check}>
                  <input type="checkbox" checked={checked.has(a.id)} onChange={() => toggle(a.id)} />
                  {a.name}
                  {a.status === "published" && <span className={styles.liveTag}>Live</span>}
                </label>
              </li>
            ))}
          </ul>
          <p className={styles.dialogText}>Callers hear the change once each agent is published again.</p>
        </>
      )}
    </Dialog>
  );
}
