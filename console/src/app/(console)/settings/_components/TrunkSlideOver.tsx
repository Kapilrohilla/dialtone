"use client";

import { useState } from "react";
import { Button, Field, Segmented, SlideOver, useToast } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useDeleteTrunk, useSaveTrunk, useTestTrunk } from "@/lib/queries";
import type { NumberSeries, OutboundTrunk, OutboundTrunkInput, TrunkTransport } from "@/lib/types";
import styles from "../settings.module.css";

const TRANSPORTS: { value: TrunkTransport; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "udp", label: "UDP" },
  { value: "tcp", label: "TCP" },
  { value: "tls", label: "TLS" },
];

export const SERIES_LABELS: Record<NumberSeries, string> = {
  regular: "Regular",
  "1600": "1600 series (transactional)",
  "140": "140 series (promotional)",
};

type Props = {
  /** The saved trunk; null adds one. */
  trunk: OutboundTrunk | null;
  /** The number to set up when adding from a row of the table; empty lets the admin type it. */
  number: string;
  onClose: () => void;
};

const FIELDS = ["phone_number", "address", "auth_username", "auth_password", "max_channels", "number_series", "transport", "name"] as const;

/** Settings → Phone numbers: the carrier trunk a number places calls through, with a test call. */
export function TrunkSlideOver({ trunk, number, onClose }: Props) {
  const toast = useToast();
  const save = useSaveTrunk();
  const remove = useDeleteTrunk();
  const test = useTestTrunk();
  const [phone, setPhone] = useState(trunk?.phone_number ?? number);
  const [name, setName] = useState(trunk?.name ?? "");
  const [address, setAddress] = useState(trunk?.address ?? "");
  const [transport, setTransport] = useState<TrunkTransport>(trunk?.transport ?? "auto");
  const [username, setUsername] = useState(trunk?.auth_username ?? "");
  const [password, setPassword] = useState("");
  const [channels, setChannels] = useState(String(trunk?.max_channels ?? 5));
  const [series, setSeries] = useState<NumberSeries>(trunk?.number_series ?? "regular");
  const [testTo, setTestTo] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmRemove, setConfirmRemove] = useState(false);
  const saved = trunk ?? save.data ?? null;
  const lastTest = test.data?.trunk.last_test ?? saved?.last_test ?? null;

  function submit() {
    const next: Record<string, string> = {};
    if (!phone.trim()) next.phone_number = "Enter the number calls come from.";
    if (!address.trim()) next.address = "Enter your carrier's SIP address.";
    const n = Number(channels);
    if (!Number.isInteger(n) || n < 1 || n > 500) next.max_channels = "Enter a whole number from 1 to 500.";
    setErrors(next);
    if (Object.keys(next).length) return;
    const body: Partial<OutboundTrunkInput> = {
      phone_number: phone.trim(),
      name: name.trim(),
      address: address.trim(),
      transport,
      auth_username: username.trim(),
      max_channels: n,
      number_series: series,
    };
    if (password) body.auth_password = password;
    save.mutate(
      { id: saved?.id, ...body },
      {
        onSuccess: (t) => {
          setPassword("");
          setPhone(t.phone_number);
          toast.show(saved ? "Outbound trunk saved." : "Outbound calling is on for this number. Send a test call to check it.", "ok");
        },
        onError: (e) => {
          if (e instanceof ApiError && FIELDS.some((f) => e.fields[f])) {
            setErrors(Object.fromEntries(FIELDS.filter((f) => e.fields[f]).map((f) => [f, e.fields[f][0]])));
          } else toast.show(e instanceof ApiError ? e.detail : "Could not save the trunk.", "bad");
        },
      },
    );
  }

  function sendTest() {
    if (!saved) return;
    if (!testTo.trim()) {
      setErrors((e) => ({ ...e, test: "Enter a phone number to ring." }));
      return;
    }
    setErrors((e) => ({ ...e, test: "" }));
    test.mutate(
      { id: saved.id, phone: testTo.trim() },
      {
        onError: (e) => {
          if (e instanceof ApiError && e.fields.phone) setErrors((x) => ({ ...x, test: e.fields.phone[0] }));
          else toast.show(e instanceof ApiError ? e.detail : "Couldn't reach the call server.", "bad");
        },
      },
    );
  }

  return (
    <SlideOver
      open
      wide
      onClose={onClose}
      title={saved ? `Outbound trunk for ${saved.phone_number}` : "Set up outbound calling"}
      footer={
        <>
          {saved && !confirmRemove && (
            <Button variant="text" onClick={() => setConfirmRemove(true)}>
              Turn off outbound
            </Button>
          )}
          {saved && confirmRemove && (
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(saved.id, { onSuccess: onClose })}>
              Turn off outbound calling
            </Button>
          )}
          <Button variant="primary" loading={save.isPending} onClick={submit}>
            Save
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <p className={styles.note}>
          Calls go out through your carrier&rsquo;s SIP trunk (Twilio today; Tata, Jio or Airtel work the same way). The number is the caller ID people see.
        </p>
        <Field
          label="Phone number"
          className={styles.mono}
          placeholder="+91 80 4718 2200"
          value={phone}
          error={errors.phone_number || null}
          onChange={(e) => setPhone(e.target.value)}
        />
        <Field label="Name (optional)" placeholder="Twilio Mumbai" maxLength={100} value={name} error={errors.name || null} onChange={(e) => setName(e.target.value)} />
        <Field
          label="SIP address"
          className={styles.mono}
          placeholder="example.pstn.twilio.com"
          value={address}
          error={errors.address || null}
          hint="The carrier's termination host, without sip:"
          onChange={(e) => setAddress(e.target.value)}
        />
        <div className={styles.fieldGroup}>
          <span className={styles.groupLabel}>Transport</span>
          <Segmented label="Transport" options={TRANSPORTS} value={transport} onChange={setTransport} />
        </div>
        <Field label="Username" autoComplete="off" value={username} error={errors.auth_username || null} onChange={(e) => setUsername(e.target.value)} />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          placeholder={saved?.has_password ? "Saved; type to replace it" : ""}
          value={password}
          error={errors.auth_password || null}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Field
          label="Max calls at once"
          type="number"
          min={1}
          max={500}
          value={channels}
          error={errors.max_channels || null}
          hint="The channels your carrier allows on this number."
          onChange={(e) => setChannels(e.target.value)}
        />
        <Field
          control="select"
          label="Caller ID series"
          value={series}
          error={errors.number_series || null}
          hint="Promotional calls need a 140-series number; transactional and service calls a 1600-series number where required."
          onChange={(e) => setSeries(e.target.value as NumberSeries)}
        >
          {(Object.keys(SERIES_LABELS) as NumberSeries[]).map((s) => (
            <option key={s} value={s}>
              {SERIES_LABELS[s]}
            </option>
          ))}
        </Field>

        {saved && (
          <section className={styles.testBox} aria-label="Test call">
            <h3 className={styles.testTitle}>Send a test call</h3>
            <p className={styles.note}>Rings the number through this trunk with no agent and hangs up a few seconds after it&rsquo;s answered.</p>
            <div className={styles.copyRow}>
              <Field
                label="Number to ring"
                className={styles.mono}
                placeholder="+91 98201 45567"
                value={testTo}
                error={errors.test || null}
                onChange={(e) => setTestTo(e.target.value)}
              />
              <Button loading={test.isPending} onClick={sendTest}>
                Send test call
              </Button>
            </div>
            {test.isPending && <p className={styles.note}>Ringing; this can take up to 30 seconds.</p>}
            {lastTest && !test.isPending && (
              <p role="status" className={lastTest.ok ? styles.okText : styles.badText}>
                {lastTest.ok ? "Test call answered: the trunk works." : `Test call failed. ${lastTest.detail}`}
              </p>
            )}
          </section>
        )}
      </div>
    </SlideOver>
  );
}
