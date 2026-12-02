"use client";

import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Button, Chip, Menu, Segmented, StateBlock, Table, Td, Th, type MenuItem } from "@/components/ui";
import { TopBar } from "@/components/shell/TopBar";
import { ApiError } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useCreateDoc, useKnowledgeList, useMe } from "@/lib/queries";
import { canEdit as roleCanEdit } from "@/lib/roles";
import type { KnowledgeKind, KnowledgeListItem } from "@/lib/types";
import { DeleteDocDialog, RenameDocDialog } from "./_components/DocDialogs";
import { LinkAgentsDialog } from "./_components/LinkAgentsDialog";
import { NewMenu } from "./_components/NewMenu";
import { UploadButton } from "./_components/UploadButton";
import styles from "./knowledge.module.css";

type TypeFilter = "all" | KnowledgeKind;
type UseFilter = "all" | "used" | "unused";
type SortKey = "title" | "used_by" | "updated_at";
type Sort = { key: SortKey; desc: boolean };

const PAGE_SIZE = 20;

const TYPES: { value: TypeFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "doc", label: "Documents" },
  { value: "faq", label: "FAQs" },
];

const plural = (n: number, word: string) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;
const sizeOf = (d: KnowledgeListItem) => (d.kind === "faq" ? plural(d.size, "question") : plural(d.size, "word"));

function compare(a: KnowledgeListItem, b: KnowledgeListItem, key: SortKey) {
  if (key === "title") return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
  if (key === "used_by") return a.used_by - b.used_by;
  return a.updated_at.localeCompare(b.updated_at);
}

export default function KnowledgePage() {
  // useSearchParams needs a Suspense boundary for the static build.
  return (
    <Suspense>
      <Knowledge />
    </Suspense>
  );
}

function Knowledge() {
  const router = useRouter();
  const params = useSearchParams();
  const list = useKnowledgeList();
  const { data: me, isPending: meLoading } = useMe();
  const create = useCreateDoc();
  const editable = roleCanEdit(me?.role);
  const timeZone = me?.preferences.time_zone ?? "Asia/Kolkata";

  const [q, setQ] = useState("");
  const [type, setType] = useState<TypeFilter>(params.get("type") === "faq" ? "faq" : params.get("type") === "doc" ? "doc" : "all");
  const [use, setUse] = useState<UseFilter>("all");
  const [sort, setSort] = useState<Sort>({ key: "updated_at", desc: true });
  const [page, setPage] = useState(0);
  const [renaming, setRenaming] = useState<KnowledgeListItem | null>(null);
  const [linking, setLinking] = useState<KnowledgeListItem | null>(null);
  const [deleting, setDeleting] = useState<KnowledgeListItem | null>(null);

  // Links from before documents had their own page: /knowledge?doc=12.
  const legacy = Number(params.get("doc")) || undefined;
  useEffect(() => {
    if (legacy) router.replace(`/knowledge/${legacy}`);
  }, [legacy, router]);

  const docs = list.data;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const out = (docs ?? []).filter(
      (d) =>
        (type === "all" || d.kind === type) &&
        (use === "all" || (use === "used" ? d.used_by > 0 : d.used_by === 0)) &&
        (!needle || d.title.toLowerCase().includes(needle)),
    );
    return out.sort((a, b) => compare(a, b, sort.key) * (sort.desc ? -1 : 1));
  }, [docs, q, type, use, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE);
  const open = (id: number) => router.push(`/knowledge/${id}`);

  function newItem(kind: KnowledgeKind) {
    create.mutate(kind === "faq" ? { kind } : { title: "Untitled document", body_md: "" }, { onSuccess: (d) => open(d.id) });
  }

  function filter<T>(set: (v: T) => void) {
    return (v: T) => {
      set(v);
      setPage(0);
    };
  }

  function sortBy(key: SortKey) {
    setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== "title" }));
    setPage(0);
  }

  function menu(d: KnowledgeListItem): MenuItem[] {
    const items: MenuItem[] = [{ label: "Open", onSelect: () => open(d.id) }];
    if (editable) {
      items.push(
        { label: "Rename", onSelect: () => setRenaming(d) },
        { label: "Choose agents…", onSelect: () => setLinking(d) },
        { label: "Delete", danger: true, onSelect: () => setDeleting(d) },
      );
    }
    return items;
  }

  const empty = docs?.length === 0;
  const actions = editable && !meLoading && !empty;
  const topBar = (
    <TopBar
      title="Knowledge base"
      secondary={actions ? <UploadButton onUploaded={(d) => open(d.id)} /> : undefined}
      primary={actions ? <NewMenu loading={create.isPending} onCreate={newItem} /> : undefined}
    />
  );

  function header(key: SortKey, label: string) {
    const active = sort.key === key;
    const Arrow = sort.desc ? ArrowDown : ArrowUp;
    return (
      <Th aria-sort={active ? (sort.desc ? "descending" : "ascending") : undefined}>
        <button type="button" className={styles.sort} onClick={() => sortBy(key)}>
          {label}
          {active && <Arrow size={14} strokeWidth={1.75} aria-hidden="true" />}
        </button>
      </Th>
    );
  }

  let body;
  if (list.isError) {
    body = <StateBlock state="error" title="Could not load the knowledge base" body={list.error instanceof ApiError ? list.error.detail : undefined} onRetry={() => list.refetch()} />;
  } else if (!docs || meLoading || legacy) {
    body = (
      <div className={styles.skeletonRows} aria-label="Loading the knowledge base">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className={styles.skeleton} aria-hidden="true" />
        ))}
      </div>
    );
  } else if (empty) {
    body = (
      <StateBlock
        state="empty"
        title="No knowledge yet"
        body="Add documents and FAQs your agents can quote on calls, such as prices, plans, policies and the questions callers ask."
        action={
          editable ? (
            <div className={styles.emptyActions}>
              <NewMenu loading={create.isPending} onCreate={newItem} />
              <UploadButton onUploaded={(d) => open(d.id)} />
            </div>
          ) : undefined
        }
      />
    );
  } else {
    body = (
      <>
        <div className={styles.toolbar}>
          <label className={styles.search}>
            <Search size={16} strokeWidth={1.75} aria-hidden="true" />
            <input type="search" placeholder="Search by title" aria-label="Search by title" value={q} onChange={(e) => filter(setQ)(e.target.value)} />
          </label>
          <Segmented label="Type" options={TYPES} value={type} onChange={filter(setType)} />
          <select className={styles.select} aria-label="Used by" value={use} onChange={(e) => filter(setUse)(e.target.value as UseFilter)}>
            <option value="all">Any agent use</option>
            <option value="used">In use</option>
            <option value="unused">Not used</option>
          </select>
          <span className={styles.count}>{plural(rows.length, "item")}</span>
        </div>
        {rows.length === 0 ? (
          <StateBlock state="empty" title="Nothing matches" body="Try another search or filter." />
        ) : (
          <Table aria-label="Knowledge" rowHeight={48}>
            <thead>
              <tr>
                {header("title", "Title")}
                <Th>Type</Th>
                {header("used_by", "Used by")}
                <Th>Size</Th>
                {header("updated_at", "Last edited")}
                <Th>
                  <span className={styles.srOnly}>Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.id} className={styles.clickRow} onClick={(e) => !(e.target as HTMLElement).closest("button, a") && open(d.id)}>
                  <Td className={styles.titleCell}>
                    <Link href={`/knowledge/${d.id}`} className={styles.titleLink}>
                      {d.title}
                    </Link>
                  </Td>
                  <Td>{d.kind === "faq" ? <Chip tone="amber">FAQ</Chip> : <Chip tone="muted">Document</Chip>}</Td>
                  <Td className={styles.agentsCell}>
                    {d.agents.length === 0 ? (
                      <span className={styles.muted}>Not used</span>
                    ) : (
                      <span className={styles.agents} title={d.agents.map((a) => a.name).join(", ")}>
                        <span className={styles.agentNames}>{d.agents[0].name}</span>
                        {d.agents.length > 1 && <span className={styles.muted}>+{d.agents.length - 1}</span>}
                      </span>
                    )}
                  </Td>
                  <Td className={`${styles.muted} ${styles.nowrap}`}>{sizeOf(d)}</Td>
                  <Td className={styles.nowrap}>
                    <span>{timeAgo(d.updated_at, new Date(), timeZone)}</span>
                    {d.edited_by && <span className={styles.who}> · {d.edited_by}</span>}
                  </Td>
                  <Td className={styles.menuCell}>
                    <Menu label={`More actions for ${d.title}`} items={menu(d)} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {rows.length > PAGE_SIZE && (
          <nav className={styles.pager} aria-label="Pages">
            <span>
              {at * PAGE_SIZE + 1}–{Math.min(rows.length, (at + 1) * PAGE_SIZE)} of {rows.length}
            </span>
            <Button size="sm" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}>
              <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
            </Button>
            <Button size="sm" aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
              <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </nav>
        )}
      </>
    );
  }

  return (
    <>
      {topBar}
      <div className={styles.page}>{body}</div>
      {renaming && <RenameDocDialog doc={renaming} onClose={() => setRenaming(null)} />}
      {linking && <LinkAgentsDialog doc={linking} onClose={() => setLinking(null)} />}
      {deleting && <DeleteDocDialog doc={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}
