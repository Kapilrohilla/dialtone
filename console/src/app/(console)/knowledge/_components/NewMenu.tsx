import { ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui";
import type { KnowledgeKind } from "@/lib/types";
import menu from "@/components/ui/Menu.module.css";
import styles from "../knowledge.module.css";

const ITEMS: { kind: KnowledgeKind; label: string; hint: string }[] = [
  { kind: "doc", label: "Document", hint: "Text the agent can quote" },
  { kind: "faq", label: "FAQ", hint: "Questions and their answers" },
];

/** The amber "New" button: picks a document or a FAQ. */
export function NewMenu({ loading, onCreate }: { loading: boolean; onCreate: (kind: KnowledgeKind) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    items.current[0]?.focus();
    const outside = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    return () => document.removeEventListener("mousedown", outside);
  }, [open]);

  function onKeyDown(e: KeyboardEvent) {
    const at = items.current.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items.current[(at + (e.key === "ArrowDown" ? 1 : -1) + ITEMS.length) % ITEMS.length]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "Tab") setOpen(false);
  }

  return (
    <div ref={root} className={menu.root}>
      <Button variant="primary" loading={loading} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}>
        New
        <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" />
      </Button>
      {open && (
        <div id={id} role="menu" aria-label="New" className={menu.menu} onKeyDown={onKeyDown}>
          {ITEMS.map((it, i) => (
            <button
              key={it.kind}
              ref={(el) => {
                items.current[i] = el;
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={`${menu.item} ${styles.newItem}`}
              onClick={() => {
                setOpen(false);
                onCreate(it.kind);
              }}
            >
              <span>{it.label}</span>
              <span className={styles.newHint}>{it.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
