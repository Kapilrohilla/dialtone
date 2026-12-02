"use client";

import { useParams } from "next/navigation";
import { StateBlock } from "@/components/ui";
import { TopBar } from "@/components/shell/TopBar";
import { ApiError } from "@/lib/api";
import { useKnowledgeDoc, useMe } from "@/lib/queries";
import { canEdit as roleCanEdit } from "@/lib/roles";
import { DocView } from "../_components/DocView";
import { FaqView } from "../_components/FaqView";
import styles from "../knowledge.module.css";

/** A document or a FAQ, opened from the knowledge base list. */
export default function KnowledgeItemPage() {
  const { id } = useParams<{ id: string }>();
  const doc = useKnowledgeDoc(Number(id) || undefined);
  const { data: me, isPending: meLoading } = useMe();
  const timeZone = me?.preferences.time_zone ?? "Asia/Kolkata";

  if (doc.isError || !doc.data || meLoading) {
    return (
      <>
        <TopBar breadcrumb={[{ label: "Knowledge base", href: "/knowledge" }, { label: doc.data?.title ?? "Loading" }]} />
        <div className={styles.page}>
          {doc.isError ? (
            doc.error instanceof ApiError && doc.error.status === 404 ? (
              <StateBlock state="empty" title="This document was deleted or never existed" />
            ) : (
              <StateBlock state="error" title="Could not load this document" body={doc.error instanceof ApiError ? doc.error.detail : undefined} onRetry={() => doc.refetch()} />
            )
          ) : (
            <StateBlock state="loading" title="Loading" />
          )}
        </div>
      </>
    );
  }
  const props = { doc: doc.data, canEdit: roleCanEdit(me?.role), timeZone };
  // Keyed so another document starts with a fresh draft.
  return doc.data.kind === "faq" ? <FaqView key={doc.data.id} {...props} /> : <DocView key={doc.data.id} {...props} />;
}
