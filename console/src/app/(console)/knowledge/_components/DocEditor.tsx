import { Button, Segmented } from "@/components/ui";
import { TokenEditor } from "@/components/editor/TokenEditor";
import styles from "../knowledge.module.css";

export type EditorMode = "rich" | "markdown";

type Props = {
  title: string;
  body: string;
  mode: EditorMode;
  readOnly: boolean;
  onTitle: (title: string) => void;
  onBody: (body: string) => void;
  onMode: (mode: EditorMode) => void;
  /** Set when a newer saved version exists and this draft has edits. */
  onLoadTheirs?: () => void;
};

export function DocEditor({ title, body, mode, readOnly, onTitle, onBody, onMode, onLoadTheirs }: Props) {
  return (
    <div className={styles.doc}>
      {onLoadTheirs && (
        <div className={styles.stale} role="status">
          <span>Someone saved a newer version of this document. Saving will replace their changes.</span>
          <Button variant="text" onClick={onLoadTheirs}>
            Load their version
          </Button>
        </div>
      )}
      <input className={styles.title} aria-label="Document title" value={title} readOnly={readOnly} maxLength={200} onChange={(e) => onTitle(e.target.value)} />
      <Segmented
        className={styles.toggle}
        label="Editor"
        options={[
          { value: "rich", label: "Rich text" },
          { value: "markdown", label: "Markdown" },
        ]}
        value={mode}
        onChange={onMode}
      />
      {mode === "rich" ? (
        <TokenEditor className={styles.editor} mode="document" value={body} onChange={onBody} readOnly={readOnly} aria-label="Document text" />
      ) : (
        <textarea className={styles.markdown} aria-label="Document Markdown" value={body} readOnly={readOnly} spellCheck={false} onChange={(e) => onBody(e.target.value)} />
      )}
      <p className={styles.note}>The agent only quotes what is written here.</p>
    </div>
  );
}
