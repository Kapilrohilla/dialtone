"use client";

import { Phone, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, Dialog, Field } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useOutboundTrunks, usePlaceCall } from "@/lib/queries";
import type { CallAttempt } from "@/lib/types";
import styles from "./Outbound.module.css";

type LeadRow = { id: number; key: string; value: string };

export type CallNowAgent = {
  id: number;
  name: string;
  status: "draft" | "published" | "archived";
  /** The company the agent says it calls from (settings.company_name); "" when not set. */
  company: string;
  phone_number: string;
};

type Props = {
  agent: CallNowAgent;
  onClose: () => void;
  /** The call was placed: the dock takes over. */
  onPlaced: (attempt: CallAttempt) => void;
  /** Prefill (Try again from the dock). */
  initial?: { phone: string; name: string };
};

const KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const last10 = (n: string) => n.replace(/\D/g, "").slice(-10);
let nextRow = 1;

/** Agent page → Call now: the published agent rings one number through an outbound trunk. */
export function CallNowDialog({ agent, onClose, onPlaced, initial }: Props) {
  const trunks = useOutboundTrunks();
  const place = usePlaceCall();
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [name, setName] = useState(initial?.name ?? "");
  const [purpose, setPurpose] = useState("");
  const [rows, setRows] = useState<LeadRow[]>([]);
  const [trunkId, setTrunkId] = useState<string>("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);

  const published = agent.status === "published";
  const list = trunks.data ?? [];
  // The agent's own number when it can place calls, else the first.
  const own = agent.phone_number ? list.find((t) => last10(t.phone_number) === last10(agent.phone_number)) : undefined;
  const chosen = trunkId || String(own?.id ?? list[0]?.id ?? "");

  function setRow(id: number, patch: Partial<LeadRow>) {
    setRows((r) => r.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function submit() {
    const next: Record<string, string> = {};
    if (!phone.trim()) next.phone = "Enter the number to call.";
    const lead: Record<string, string> = {};
    for (const row of rows) {
      const key = row.key.trim();
      if (!key && !row.value.trim()) continue;
      if (!KEY_RE.test(key)) {
        next.lead = `“${key || "(blank)"}” isn't a field name: start with a letter; use letters, digits and _.`;
        break;
      }
      lead[key] = row.value.trim();
    }
    if (purpose.trim()) lead.purpose = purpose.trim();
    setErrors(next);
    setProblem(null);
    if (Object.keys(next).length) return;
    place.mutate(
      { phone: phone.trim(), name: name.trim() || undefined, lead, trunk_id: chosen ? Number(chosen) : undefined, agent_id: agent.id },
      {
        onSuccess: onPlaced,
        onError: (e) => {
          if (e instanceof ApiError && (e.fields.phone || e.fields.lead || e.fields.trunk_id)) {
            setErrors({ phone: e.fields.phone?.[0] ?? "", lead: e.fields.lead?.[0] ?? "", trunk: e.fields.trunk_id?.[0] ?? "" });
          } else setProblem(e instanceof ApiError ? e.detail : "Couldn't reach the call server.");
        },
      },
    );
  }

  const noTrunk = trunks.isSuccess && list.length === 0;
  const canCall = published && !noTrunk && trunks.isSuccess;
  const company = agent.company || "your company";

  return (
    <Dialog
      open
      onClose={onClose}
      title="Call a number"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={place.isPending} disabled={!canCall} onClick={submit}>
            <Phone size={16} aria-hidden="true" /> Call now
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        {!published ? (
          <p className={styles.alert} role="alert">
            Publish this agent first: calls run the published version.
          </p>
        ) : noTrunk ? (
          <p className={styles.alert} role="alert">
            No number can place calls yet. Set one up in <Link href="/settings/phone-numbers">Settings, Phone numbers</Link>.
          </p>
        ) : trunks.isError ? (
          <p className={styles.alert} role="alert">
            Couldn&rsquo;t load your outbound numbers.
          </p>
        ) : null}
        {problem && (
          <p className={styles.alert} role="alert">
            {problem}
          </p>
        )}
        <Field
          label="Phone number"
          className={styles.mono}
          type="tel"
          placeholder="+91 98201 45567"
          autoFocus
          value={phone}
          error={errors.phone || null}
          onChange={(e) => setPhone(e.target.value)}
        />
        <Field label="Name (optional)" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
        <Field
          label="Why you're calling (optional)"
          placeholder="aapke rental renewal"
          maxLength={200}
          value={purpose}
          hint="The agent says it in the opening line: “Yeh call … ke baare mein hai.”"
          onChange={(e) => setPurpose(e.target.value)}
        />
        <div className={styles.leadGroup}>
          <span className={styles.leadLabel}>Lead details</span>
          {rows.map((row) => (
            <div key={row.id} className={styles.leadRow}>
              <input
                className={`${styles.leadInput} ${styles.keyInput}`}
                aria-label="Field"
                placeholder="city"
                value={row.key}
                onChange={(e) => setRow(row.id, { key: e.target.value })}
              />
              <input
                className={styles.leadInput}
                aria-label={`Value of ${row.key || "field"}`}
                placeholder="Pune"
                value={row.value}
                onChange={(e) => setRow(row.id, { value: e.target.value })}
              />
              <button type="button" className={styles.remove} aria-label={`Remove ${row.key || "field"}`} onClick={() => setRows((r) => r.filter((x) => x.id !== row.id))}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          ))}
          {errors.lead && (
            <p className={styles.alert} role="alert">
              {errors.lead}
            </p>
          )}
          <Button size="sm" className={styles.add} onClick={() => setRows((r) => [...r, { id: nextRow++, key: "", value: "" }])}>
            Add field
          </Button>
          <p className={styles.note}>The agent gets these as the lead record and won&rsquo;t ask for them again.</p>
        </div>
        {list.length > 0 && (
          <Field
            control="select"
            label="Call from"
            className={styles.mono}
            value={chosen}
            error={errors.trunk || null}
            onChange={(e) => setTrunkId(e.target.value)}
          >
            {list.map((t) => (
              <option key={t.id} value={t.id}>
                {t.phone_number}
                {t.name ? ` (${t.name})` : ""}
              </option>
            ))}
          </Field>
        )}
        <p className={styles.note}>
          {agent.name} calls between 09:00 and 21:00 India time, says it&rsquo;s calling from {company}, and says so when the call is recorded.
        </p>
      </div>
    </Dialog>
  );
}
