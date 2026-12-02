import { Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui";
import { formatWhen } from "@/lib/format";
import type { KnowledgeListItem } from "@/lib/types";
import styles from "../knowledge.module.css";

type Props = {
  doc: KnowledgeListItem;
  canEdit: boolean;
  timeZone: string;
  onChooseAgents: () => void;
  /** More panels below, e.g. where a FAQ's questions came from. */
  children?: ReactNode;
};

/** Beside a document or FAQ: the agents that quote it, and its details. */
export function DocSidePanel({ doc, canEdit, timeZone, onChooseAgents, children }: Props) {
  const faq = doc.kind === "faq";
  return (
    <aside className={styles.side} aria-label="About this item">
      <section className={styles.card} aria-labelledby="used-by">
        <div className={styles.cardHead}>
          <h2 id="used-by" className={styles.cardTitle}>
            Used by
          </h2>
          <span className={styles.muted}>
            {doc.agents.length} agent{doc.agents.length === 1 ? "" : "s"}
          </span>
        </div>
        {doc.agents.length === 0 ? (
          <p className={styles.cardNote}>No agent quotes this {faq ? "FAQ" : "document"} yet.</p>
        ) : (
          <ul className={styles.agentChips} aria-label="Agents">
            {doc.agents.map((a) => (
              <li key={a.id}>
                <Link href={`/agents/${a.id}`} className={styles.agentChip}>
                  {a.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <Button size="sm" className={styles.cardButton} onClick={onChooseAgents}>
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" /> Choose agents
          </Button>
        )}
      </section>
      <section className={styles.card} aria-labelledby="details">
        <h2 id="details" className={styles.cardTitle}>
          Details
        </h2>
        <dl className={styles.details}>
          <dt>Type</dt>
          <dd>{faq ? "FAQ" : "Document"}</dd>
          <dt>Version</dt>
          <dd>v{doc.current_revision}</dd>
          <dt>Size</dt>
          <dd>
            {doc.size.toLocaleString("en-IN")} {faq ? (doc.size === 1 ? "question" : "questions") : doc.size === 1 ? "word" : "words"}
          </dd>
          <dt>Last edited</dt>
          <dd>
            {formatWhen(doc.updated_at, timeZone)}
            {doc.edited_by && <span className={styles.who}> · {doc.edited_by}</span>}
          </dd>
        </dl>
      </section>
      {children}
    </aside>
  );
}
