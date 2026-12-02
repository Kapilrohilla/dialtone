"use client";

import Link from "next/link";
import { Button, SlideOver, StateBlock, useToast } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { formatWhen } from "@/lib/format";
import { useResendWebhookDelivery, useWebhookDelivery } from "@/lib/queries";
import styles from "../webhooks.module.css";
import { DeliveryStatusChip, formatMs, ResponseChip } from "./status";

/** Seconds after the first attempt, e.g. "+5s"; the first is "0s". */
function offset(first: string, at: string): string {
  const s = Math.round((new Date(at).getTime() - new Date(first).getTime()) / 1000);
  return s <= 0 ? "0s" : `+${s}s`;
}

export function DeliverySlideOver({ id, onClose, timeZone }: { id: number; onClose: () => void; timeZone: string }) {
  const toast = useToast();
  const { data: d, isError, error, refetch } = useWebhookDelivery(id);
  const resend = useResendWebhookDelivery();
  const body = d ? JSON.stringify(d.request.body, null, 2) : "";
  const last = d?.attempt_log[d.attempt_log.length - 1];

  function copy() {
    Promise.resolve(navigator.clipboard?.writeText(body))
      .then(() => toast.show("Body copied.", "ok"))
      .catch(() => toast.show("Could not copy the body.", "bad"));
  }

  return (
    <SlideOver
      open
      wide
      onClose={onClose}
      title={
        d ? (
          <span className={styles.titleRow}>
            {d.event} <DeliveryStatusChip status={d.status} />
          </span>
        ) : (
          "Delivery"
        )
      }
      footer={
        d && (
          <Button variant="primary" loading={resend.isPending} onClick={() => resend.mutate(d.id)}>
            Resend
          </Button>
        )
      }
    >
      {isError ? (
        <StateBlock state="error" title="Could not load this delivery" body={error instanceof ApiError ? error.detail : undefined} onRetry={() => refetch()} />
      ) : !d ? (
        <StateBlock state="loading" title="Loading" />
      ) : (
        <>
          <section className={styles.section} aria-labelledby="d-summary">
            <h3 id="d-summary">Summary</h3>
            <dl className={styles.summary}>
              <dt>Endpoint</dt>
              <dd className={styles.mono}>{d.endpoint.url}</dd>
              <dt>Call</dt>
              <dd>{d.call ? <Link href={`/calls?room=${encodeURIComponent(d.call.room)}`}>{d.call.room}</Link> : "—"}</dd>
              <dt>Sent</dt>
              <dd>{formatWhen(d.created_at, timeZone)}</dd>
              <dt>{d.status === "delivered" ? "Delivered" : "Finished"}</dt>
              <dd>{d.finished_at ? formatWhen(d.finished_at, timeZone) : "Still sending"}</dd>
              <dt>Total time</dt>
              <dd>
                {formatMs(d.duration_ms)} over {d.attempts} {d.attempts === 1 ? "attempt" : "attempts"}
              </dd>
              {d.resend_of && (
                <>
                  <dt>Resend of</dt>
                  <dd>Delivery {d.resend_of}</dd>
                </>
              )}
            </dl>
          </section>

          <section className={styles.section} aria-labelledby="d-attempts">
            <h3 id="d-attempts">Attempts</h3>
            {d.attempt_log.length === 0 ? (
              <p className={styles.note}>Not tried yet.</p>
            ) : (
              <ol className={styles.timeline}>
                {d.attempt_log.map((a) => (
                  <li key={a.n} className={styles.attempt}>
                    <span>Attempt {a.n}</span>
                    <span className={styles.muted}>{offset(d.attempt_log[0].at, a.at)}</span>
                    <ResponseChip code={a.status_code} className={styles.code} />
                    <span className={styles.muted}>{formatMs(a.duration_ms)}</span>
                    {a.error && <span className={styles.attemptError}>{a.error}</span>}
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className={styles.section} aria-labelledby="d-request">
            <div className={styles.sectionHead}>
              <h3 id="d-request">Request</h3>
              <Button size="sm" onClick={copy}>
                Copy body
              </Button>
            </div>
            <dl className={styles.headers}>
              {Object.entries(d.request.headers).map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <pre className={styles.codeBlock} aria-label="Request body">
              {body}
            </pre>
          </section>

          {last && (
            <section className={styles.section} aria-labelledby="d-response">
              <h3 id="d-response">Response</h3>
              <p className={styles.note}>
                <ResponseChip code={last.status_code} className={styles.code} /> in {formatMs(last.duration_ms)}
              </p>
              {last.response ? (
                <pre className={styles.codeBlock} aria-label="Response body">
                  {last.response}
                </pre>
              ) : (
                <p className={styles.note}>{last.error || "Empty response body."}</p>
              )}
            </section>
          )}
        </>
      )}
    </SlideOver>
  );
}
