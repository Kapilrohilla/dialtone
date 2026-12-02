"use client";

import { useState } from "react";
import { Button, Field, SlideOver, Switch, useToast } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useCreateWebhookEndpoint, useRotateWebhookSecret, useSendWebhookTest, useUpdateWebhookEndpoint } from "@/lib/queries";
import type { WebhookEndpoint, WebhookEndpointList, WebhookEventName } from "@/lib/types";
import styles from "../webhooks.module.css";

type Props = {
  /** null adds a new endpoint. */
  endpoint: WebhookEndpoint | null;
  events: WebhookEndpointList["events"];
  onClose: () => void;
  /** After a new endpoint is saved: the slide-over switches to editing it, so its secret shows. */
  onCreated: (ep: WebhookEndpoint) => void;
};

export function EndpointSlideOver({ endpoint, events, onClose, onCreated }: Props) {
  const toast = useToast();
  const create = useCreateWebhookEndpoint();
  const update = useUpdateWebhookEndpoint();
  const rotate = useRotateWebhookSecret();
  const test = useSendWebhookTest();
  const [url, setUrl] = useState(endpoint?.url ?? "");
  const [description, setDescription] = useState(endpoint?.description ?? "");
  const [picked, setPicked] = useState<WebhookEventName[]>(endpoint?.events ?? events.map((e) => e.name));
  const [active, setActive] = useState(endpoint?.is_active ?? true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState(false);
  const saving = create.isPending || update.isPending;

  const dirty =
    !endpoint ||
    url.trim() !== endpoint.url ||
    description.trim() !== endpoint.description ||
    active !== endpoint.is_active ||
    picked.length !== endpoint.events.length ||
    picked.some((e) => !endpoint.events.includes(e));

  function toggle(name: WebhookEventName, on: boolean) {
    setPicked((p) => (on ? [...p, name] : p.filter((e) => e !== name)));
  }

  function save() {
    const next: Record<string, string> = {};
    if (!url.trim()) next.url = "Enter the URL to send events to.";
    if (picked.length === 0) next.events = "Choose at least one event.";
    setErrors(next);
    if (Object.keys(next).length) return;
    const body = { url: url.trim(), description: description.trim(), events: picked, is_active: active };
    const onError = (e: Error) => {
      if (e instanceof ApiError && (e.fields.url || e.fields.events)) {
        setErrors({ url: e.fields.url?.[0] ?? "", events: e.fields.events?.[0] ?? "" });
      } else toast.show(e instanceof ApiError ? e.detail : "Could not save the endpoint.", "bad");
    };
    if (endpoint) {
      update.mutate({ id: endpoint.id, ...body }, { onSuccess: () => toast.show("Endpoint saved.", "ok"), onError });
    } else {
      create.mutate(body, {
        onSuccess: (ep) => {
          toast.show("Endpoint added. Copy its signing secret into your receiver.", "ok");
          onCreated(ep);
        },
        onError,
      });
    }
  }

  function copy(secret: string) {
    Promise.resolve(navigator.clipboard?.writeText(secret))
      .then(() => toast.show("Signing secret copied.", "ok"))
      .catch(() => toast.show("Could not copy the secret.", "bad"));
  }

  return (
    <SlideOver
      open
      wide
      onClose={onClose}
      title={endpoint ? "Edit endpoint" : "Add endpoint"}
      footer={
        <>
          {endpoint && (
            <Button loading={test.isPending} onClick={() => test.mutate(endpoint.id)}>
              Send test event
            </Button>
          )}
          <Button variant="primary" loading={saving} disabled={!dirty} onClick={save}>
            Save endpoint
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <Field
          label="Endpoint URL"
          type="url"
          placeholder="https://example.com/hooks/dialtone"
          value={url}
          error={errors.url || null}
          hint="Use https. We POST JSON here and expect a 2xx reply within 10 seconds."
          onChange={(e) => setUrl(e.target.value)}
        />
        <Field
          label="Description (optional)"
          placeholder="What this endpoint is for"
          maxLength={200}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <fieldset className={styles.fieldset} aria-describedby={errors.events ? "events-error" : undefined}>
          <legend className={styles.legend}>Events to send</legend>
          {events.map((ev) => (
            <label key={ev.name} className={styles.check}>
              <input type="checkbox" checked={picked.includes(ev.name)} onChange={(e) => toggle(ev.name, e.target.checked)} />
              <div>
                <strong>{ev.name}</strong>
                <span>{ev.description}</span>
              </div>
            </label>
          ))}
          {errors.events && (
            <p id="events-error" className={styles.fieldError}>
              {errors.events}
            </p>
          )}
        </fieldset>
        {endpoint?.secret && (
          <div className={styles.fieldset}>
            <span className={styles.legend}>Signing secret</span>
            <div className={styles.secret}>
              <code className={styles.secretValue} aria-label="Signing secret">
                {revealed ? endpoint.secret : `${endpoint.secret.slice(0, 6)}${"•".repeat(12)}${endpoint.secret.slice(-4)}`}
              </code>
              <Button size="sm" onClick={() => setRevealed((r) => !r)}>
                {revealed ? "Hide" : "Reveal"}
              </Button>
              <Button size="sm" onClick={() => copy(endpoint.secret)}>
                Copy
              </Button>
              <Button size="sm" loading={rotate.isPending} onClick={() => rotate.mutate(endpoint.id)}>
                Rotate
              </Button>
            </div>
            <p className={styles.note}>
              Check the <code>X-Signature</code> header: <code>sha256=</code> and the HMAC-SHA256 of the raw body, keyed with this secret.
            </p>
          </div>
        )}
        <Switch label="Active" checked={active} onChange={setActive} />
        <p className={styles.note}>{active ? "Events are sent as they happen." : "Paused: no events are sent until you turn it back on."}</p>
      </div>
    </SlideOver>
  );
}
