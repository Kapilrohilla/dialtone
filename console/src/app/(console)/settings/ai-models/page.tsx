"use client";

import { Chip, Panel, StateBlock, useToast } from "@/components/ui";
import { TopBar } from "@/components/shell/TopBar";
import { ApiError } from "@/lib/api";
import { useAiModels, useUpdateWorkspace } from "@/lib/queries";
import type { AiModel, AiModelPurpose } from "@/lib/types";
import styles from "../settings.module.css";
import own from "./ai-models.module.css";

const DEFAULT = "";

/** Which model Dialtone uses for each job. The .env value is the default; a choice here reaches the next call or
 *  run, nothing needs publishing. Owners and admins change it; everyone else sees it read-only. */
export default function AiModelsSettingsPage() {
  const { data, isError, error, refetch } = useAiModels();

  return (
    <>
      <TopBar title="AI models" />
      <div className={styles.page}>
        {!data ? (
          isError ? (
            <StateBlock state="error" title="Could not load the AI models" body={error instanceof ApiError ? error.detail : undefined} onRetry={() => refetch()} />
          ) : (
            <StateBlock state="loading" title="Loading" />
          )
        ) : (
          <Panel>
            <div className={own.stack}>
              <p className={styles.note}>
                Choose which model Dialtone uses for each job. Changes reach the next call or run; nothing needs publishing.
              </p>
              {!data.can_manage && <p className={own.notice}>Only owners and admins can change this.</p>}
              <p className={own.pipeline}>
                <Chip tone="amber">Pipeline: {data.pipeline}</Chip>
                <span className={styles.note}>
                  Set by your server admin in <code>.env</code>.
                </span>
              </p>
              {data.keys.every((k) => !k.set) ? (
                <NoKeys keys={data.keys.map((k) => k.env)} purposes={data.purposes} />
              ) : (
                <section className={own.group} aria-labelledby="analysis-h">
                  <h2 id="analysis-h">Analysis &amp; tools</h2>
                  {data.purposes.map((p) => (
                    <PurposeRow key={p.key} purpose={p} canChange={data.can_manage} />
                  ))}
                </section>
              )}
              <p className={styles.note}>
                Live-call models (live voice, voice LLM, speech-to-text, text-to-speech and caller mood) are still set in{" "}
                <code>.env</code> on the server.
              </p>
            </div>
          </Panel>
        )}
      </div>
    </>
  );
}

function optionLabel(m: AiModel) {
  return m.available ? m.id : `${m.id} (needs ${m.key_env})`;
}

function PurposeRow({ purpose, canChange }: { purpose: AiModelPurpose; canChange: boolean }) {
  const update = useUpdateWorkspace();
  const toast = useToast();
  const selectId = `ai-model-${purpose.key}`;
  const pending = update.isPending ? update.variables?.ai_models?.[purpose.key] : undefined;
  const value = pending !== undefined ? (pending ?? DEFAULT) : (purpose.selected ?? DEFAULT);
  const current = purpose.models.find((m) => m.id === purpose.effective) ?? purpose.default;

  function choose(next: string) {
    update.mutate(
      { ai_models: { [purpose.key]: next === DEFAULT ? null : next } },
      {
        onSuccess: () => toast.show(`${purpose.label}: ${next || `the default, ${purpose.default.id}`} from the next run.`, "ok"),
        onError: (e) => {
          const field = e instanceof ApiError ? e.fields.ai_models?.[0] : undefined;
          toast.show(field ?? (e instanceof ApiError ? e.detail : "Could not save."), "bad");
        },
      },
    );
  }

  return (
    <div className={own.row}>
      <div className={own.text}>
        <label htmlFor={selectId} className={own.label}>
          {purpose.label}
        </label>
        <p className={own.description}>{purpose.description}</p>
      </div>
      {current.provider_label && <Chip tone="blue">{current.provider_label}</Chip>}
      <select
        id={selectId}
        className={own.select}
        value={value}
        disabled={!canChange || update.isPending}
        onChange={(e) => choose(e.target.value)}
      >
        <option value={DEFAULT}>Default ({purpose.default.id})</option>
        {purpose.models.map((m) => (
          <option key={m.id} value={m.id} disabled={!m.available}>
            {optionLabel(m)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** No provider key at all: nothing can be chosen, so say which key unlocks which job. */
function NoKeys({ keys, purposes }: { keys: string[]; purposes: AiModelPurpose[] }) {
  return (
    <section className={own.group} aria-labelledby="no-keys-h">
      <h2 id="no-keys-h">No AI provider keys set</h2>
      <p className={styles.note}>
        Add a key to <code>.env</code> on the server and restart Dialtone. Each key unlocks these jobs:
      </p>
      <ul className={own.keys}>
        {keys.map((env) => (
          <li key={env} className={own.keyRow}>
            <code className={own.key}>{env}</code>
            <span className={styles.note}>
              {purposes
                .filter((p) => p.models.some((m) => m.key_env === env))
                .map((p) => p.label)
                .join(", ")}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
