"use client";

import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import { Button, Chip, Dialog, Menu, StateBlock, Table, Td, Th, useToast } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { useDeleteWebhookEndpoint, useSendWebhookTest, useUpdateWebhookEndpoint } from "@/lib/queries";
import type { WebhookEndpoint, WebhookEndpointList } from "@/lib/types";
import styles from "../webhooks.module.css";
import { EndpointStatusChip } from "./status";

type Props = {
  list: WebhookEndpointList;
  onEdit: (ep: WebhookEndpoint) => void;
  onAdd: () => void;
  onShowDeliveries: (ep: WebhookEndpoint) => void;
};

export function EndpointsTab({ list, onEdit, onAdd, onShowDeliveries }: Props) {
  const toast = useToast();
  const update = useUpdateWebhookEndpoint();
  const test = useSendWebhookTest();
  const remove = useDeleteWebhookEndpoint();
  const [deleting, setDeleting] = useState<WebhookEndpoint | null>(null);
  const manage = list.can_manage;

  function setActive(ep: WebhookEndpoint, is_active: boolean) {
    update.mutate(
      { id: ep.id, is_active },
      {
        onSuccess: () => toast.show(is_active ? "Endpoint resumed." : "Endpoint paused. No events are sent to it.", "ok"),
        onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not save.", "bad"),
      },
    );
  }

  if (list.endpoints.length === 0) {
    return (
      <StateBlock
        state="empty"
        title="No endpoints yet"
        body={manage ? "Add an endpoint to send call events to your own systems." : "An owner or admin can add one."}
        action={manage ? <Button variant="primary" onClick={onAdd}>Add endpoint</Button> : undefined}
      />
    );
  }

  return (
    <>
      <Table rowHeight={72}>
        <thead>
          <tr>
            <Th>Endpoint</Th>
            <Th>Events</Th>
            <Th>Status</Th>
            <Th>Last delivery</Th>
            <Th>Success (24h)</Th>
            {manage && (
              <Th className={styles.actions}>
                <span className="sr-only">Actions</span>
              </Th>
            )}
          </tr>
        </thead>
        <tbody>
          {list.endpoints.map((ep) => (
            <tr key={ep.id} className={manage ? styles.row : undefined}>
              <Td>
                <div className={styles.endpoint}>
                  {manage ? (
                    <button type="button" className={`${styles.rowButton} ${styles.url}`} onClick={() => onEdit(ep)}>
                      {ep.url}
                    </button>
                  ) : (
                    <span className={styles.url}>{ep.url}</span>
                  )}
                  {ep.description && <span className={styles.desc}>{ep.description}</span>}
                  {ep.status === "failing" && (
                    <span className={styles.warning}>
                      <AlertTriangle size={14} strokeWidth={1.75} aria-hidden="true" />
                      {ep.consecutive_failures === 1 ? "Last delivery failed" : `${ep.consecutive_failures} failures in a row`}
                      {ep.last_error ? `, last error: ${ep.last_error}` : ""}
                    </span>
                  )}
                </div>
              </Td>
              <Td>
                <div className={styles.chips}>
                  {ep.events.map((e) => (
                    <Chip key={e} tone="neutral" className={styles.eventChip}>
                      {e}
                    </Chip>
                  ))}
                </div>
              </Td>
              <Td>
                <EndpointStatusChip status={ep.status} />
              </Td>
              <Td>
                {ep.last_delivery ? (
                  <span className={styles.last}>
                    <span>{timeAgo(ep.last_delivery.at)}</span>
                    <span className={ep.last_delivery.status === "failed" ? styles.warning : styles.muted}>
                      {ep.last_delivery.response_status ?? (ep.last_delivery.status === "failed" ? "No response" : "Sending")}
                    </span>
                  </span>
                ) : (
                  <span className={styles.muted}>Nothing sent yet</span>
                )}
              </Td>
              <Td>{ep.success_rate_24h === null ? <span className={styles.muted}>—</span> : `${ep.success_rate_24h}%`}</Td>
              {manage && (
                <Td className={`${styles.actions} ${styles.menuCell}`}>
                  <Menu
                    label={`Actions for ${ep.url}`}
                    items={[
                      { label: "Edit", onSelect: () => onEdit(ep) },
                      { label: "Send test event", onSelect: () => test.mutate(ep.id) },
                      { label: "View deliveries", onSelect: () => onShowDeliveries(ep) },
                      ep.is_active ? { label: "Pause", onSelect: () => setActive(ep, false) } : { label: "Resume", onSelect: () => setActive(ep, true) },
                      { label: "Delete", danger: true, onSelect: () => setDeleting(ep) },
                    ]}
                  />
                </Td>
              )}
            </tr>
          ))}
        </tbody>
      </Table>
      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Delete this endpoint?"
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>Cancel</Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              onClick={() => deleting && remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
            >
              Delete endpoint
            </Button>
          </>
        }
      >
        <p className={styles.note}>
          No more events go to <span className={styles.mono}>{deleting?.url}</span>, and its delivery log is deleted too. To stop it for a while
          instead, pause it.
        </p>
      </Dialog>
    </>
  );
}
