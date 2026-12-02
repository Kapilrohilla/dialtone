import { Chip, type ChipTone } from "@/components/ui";
import type { WebhookDeliveryStatus, WebhookEndpointStatus } from "@/lib/types";

const ENDPOINT: Record<WebhookEndpointStatus, [string, ChipTone]> = {
  active: ["Active", "ok"],
  paused: ["Paused", "muted"],
  failing: ["Failing", "bad"],
};

const DELIVERY: Record<WebhookDeliveryStatus, [string, ChipTone]> = {
  pending: ["Sending", "blue"],
  retrying: ["Retrying", "amber"],
  delivered: ["Delivered", "ok"],
  failed: ["Failed", "bad"],
};

export function EndpointStatusChip({ status }: { status: WebhookEndpointStatus }) {
  const [label, tone] = ENDPOINT[status];
  return <Chip tone={tone}>{label}</Chip>;
}

export function DeliveryStatusChip({ status }: { status: WebhookDeliveryStatus }) {
  const [label, tone] = DELIVERY[status];
  return <Chip tone={tone}>{label}</Chip>;
}

/** The HTTP status of a response, or "No response" when the request never got one (timeout, refused, DNS). */
export function ResponseChip({ code, className }: { code: number | null; className?: string }) {
  if (code === null) return <Chip tone="bad" className={className}>No response</Chip>;
  return <Chip tone={code >= 200 && code < 300 ? "ok" : "bad"} className={className}>{code}</Chip>;
}

export function formatMs(ms: number | null | undefined): string {
  if (ms == null) return "—";
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export const STATUS_OPTIONS: { value: "" | WebhookDeliveryStatus; label: string }[] = [
  { value: "", label: "All" },
  { value: "delivered", label: "Delivered" },
  { value: "failed", label: "Failed" },
  { value: "retrying", label: "Retrying" },
];
