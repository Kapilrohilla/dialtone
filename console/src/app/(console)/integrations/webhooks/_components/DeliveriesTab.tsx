"use client";

import { Button, Chip, Field, Segmented, StateBlock, Table, Td, Th } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { formatPhone, formatWhen } from "@/lib/format";
import { useWebhookDeliveries } from "@/lib/queries";
import type { WebhookDeliveryFilters, WebhookDeliveryStatus, WebhookEndpointList } from "@/lib/types";
import styles from "../webhooks.module.css";
import { DeliveryStatusChip, formatMs, ResponseChip, STATUS_OPTIONS } from "./status";

type Props = {
  list: WebhookEndpointList;
  filters: WebhookDeliveryFilters;
  onFilters: (next: WebhookDeliveryFilters) => void;
  onOpen: (id: number) => void;
  timeZone: string;
};

export function DeliveriesTab({ list, filters, onFilters, onOpen, timeZone }: Props) {
  const { data: page, isError, error, refetch, isPlaceholderData } = useWebhookDeliveries(filters);
  const set = (patch: WebhookDeliveryFilters) => onFilters({ ...filters, ...patch, page: 1 });

  return (
    <div className={styles.form}>
      <div className={styles.filters}>
        <Field control="select" label="Endpoint" className={styles.select} value={filters.endpoint ?? ""} onChange={(e) => set({ endpoint: e.target.value })}>
          <option value="">All endpoints</option>
          {list.endpoints.map((ep) => (
            <option key={ep.id} value={String(ep.id)}>
              {ep.description || ep.url}
            </option>
          ))}
        </Field>
        <Field control="select" label="Event" className={styles.select} value={filters.event ?? ""} onChange={(e) => set({ event: e.target.value })}>
          <option value="">All events</option>
          {list.events.map((ev) => (
            <option key={ev.name} value={ev.name}>
              {ev.name}
            </option>
          ))}
          <option value="webhook.test">webhook.test</option>
        </Field>
        <Field label="From" type="date" className={styles.date} value={filters.from ?? ""} onChange={(e) => set({ from: e.target.value })} />
        <Field label="To" type="date" className={styles.date} value={filters.to ?? ""} onChange={(e) => set({ to: e.target.value })} />
        <Field
          label="Call ID or number"
          type="search"
          placeholder="call-… or 98765"
          className={styles.search}
          value={filters.q ?? ""}
          onChange={(e) => set({ q: e.target.value })}
        />
      </div>
      <Segmented<"" | WebhookDeliveryStatus>
        label="Delivery status"
        options={STATUS_OPTIONS}
        value={(filters.status ?? "") as "" | WebhookDeliveryStatus}
        onChange={(status) => set({ status })}
      />
      {isError ? (
        <StateBlock state="error" title="Could not load the delivery log" body={error instanceof ApiError ? error.detail : undefined} onRetry={() => refetch()} />
      ) : !page ? (
        <StateBlock state="loading" title="Loading deliveries" />
      ) : page.results.length === 0 ? (
        <StateBlock
          state="empty"
          title="No deliveries"
          body={Object.values({ ...filters, page: undefined }).some(Boolean) ? "Nothing matches these filters." : "Events show here as they're sent. Try Send test event on an endpoint."}
        />
      ) : (
        <div className={isPlaceholderData ? styles.stale : undefined}>
          <Table rowHeight={64}>
            <thead>
              <tr>
                <Th>Time</Th>
                <Th>Event</Th>
                <Th>Call</Th>
                <Th>Endpoint</Th>
                <Th>Result</Th>
                <Th>Attempts · time</Th>
              </tr>
            </thead>
            <tbody>
              {page.results.map((d) => (
                <tr key={d.id} className={styles.row}>
                  <Td className={styles.time}>
                    <button type="button" className={styles.rowButton} onClick={() => onOpen(d.id)} aria-label={`Open delivery ${d.id}: ${d.event}`}>
                      {formatWhen(d.created_at, timeZone)}
                    </button>
                  </Td>
                  <Td>
                    <Chip tone={d.event === "webhook.test" ? "blue" : "neutral"} className={styles.eventChip}>
                      {d.event}
                    </Chip>
                  </Td>
                  <Td>
                    {d.call ? (
                      <span className={styles.call}>
                        <span className={styles.code}>{d.call.room}</span>
                        {d.call.caller && <span className={styles.muted}>{formatPhone(d.call.caller)}</span>}
                      </span>
                    ) : (
                      <span className={styles.muted}>—</span>
                    )}
                  </Td>
                  <Td>
                    <span className={styles.url}>{d.endpoint.url}</span>
                  </Td>
                  <Td>
                    <span className={`${styles.chips} ${styles.result}`}>
                      <DeliveryStatusChip status={d.status} />
                      {d.attempts > 0 && <ResponseChip code={d.response_status} className={styles.code} />}
                    </span>
                  </Td>
                  <Td className={styles.time}>
                    {d.attempts}/3 · {formatMs(d.duration_ms)}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <nav aria-label="Pages" className={styles.pager}>
            <Button size="sm" disabled={page.page <= 1} onClick={() => onFilters({ ...filters, page: page.page - 1 })}>
              Previous
            </Button>
            <span aria-live="polite">
              Page {page.page} of {page.pages} · {page.count} deliveries
            </span>
            <Button size="sm" disabled={page.page >= page.pages} onClick={() => onFilters({ ...filters, page: page.page + 1 })}>
              Next
            </Button>
          </nav>
        </div>
      )}
    </div>
  );
}
