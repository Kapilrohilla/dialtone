"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, StateBlock, Tabs } from "@/components/ui";
import { TopBar } from "@/components/shell/TopBar";
import { ApiError } from "@/lib/api";
import { useMe, useWebhookEndpoints } from "@/lib/queries";
import type { WebhookDeliveryFilters, WebhookEndpoint } from "@/lib/types";
import { DeliveriesTab } from "./_components/DeliveriesTab";
import { DeliverySlideOver } from "./_components/DeliverySlideOver";
import { EndpointSlideOver } from "./_components/EndpointSlideOver";
import { EndpointsTab } from "./_components/EndpointsTab";
import styles from "./webhooks.module.css";

type Tab = "endpoints" | "deliveries";
const FILTER_KEYS = ["endpoint", "event", "status", "q", "from", "to"] as const;
const DEFAULT_TZ = "Asia/Kolkata";

export default function WebhooksPage() {
  // useSearchParams needs a Suspense boundary for the static build.
  return (
    <Suspense>
      <Webhooks />
    </Suspense>
  );
}

function Webhooks() {
  const router = useRouter();
  const params = useSearchParams();
  const { data: me } = useMe();
  const { data: list, isError, error, refetch } = useWebhookEndpoints();
  // "new" adds one; an id edits that endpoint (looked up in the list, so it stays current after saves).
  const [editing, setEditing] = useState<"new" | number | null>(null);

  const manage = list?.can_manage ?? false;
  const tab: Tab = manage && params.get("tab") === "deliveries" ? "deliveries" : "endpoints";
  const filters: WebhookDeliveryFilters = {
    ...Object.fromEntries(FILTER_KEYS.map((k) => [k, params.get(k) ?? ""])),
    page: Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1),
  };
  const openDelivery = Number.parseInt(params.get("delivery") ?? "", 10) || null;
  const timeZone = me?.preferences.time_zone ?? DEFAULT_TZ;

  function go(next: { tab?: Tab; filters?: WebhookDeliveryFilters; delivery?: number | null }) {
    const q = new URLSearchParams();
    const t = next.tab ?? tab;
    if (t === "deliveries") {
      q.set("tab", "deliveries");
      const f = next.filters ?? filters;
      for (const k of FILTER_KEYS) if (f[k]) q.set(k, String(f[k]));
      if (f.page && f.page > 1) q.set("page", String(f.page));
      const d = next.delivery === undefined ? openDelivery : next.delivery;
      if (d) q.set("delivery", String(d));
    }
    const s = q.toString();
    router.replace(s ? `/integrations/webhooks?${s}` : "/integrations/webhooks", { scroll: false });
  }

  const editingEndpoint: WebhookEndpoint | null = typeof editing === "number" ? (list?.endpoints.find((e) => e.id === editing) ?? null) : null;

  return (
    <>
      <TopBar
        breadcrumb={[{ label: "Integrations", href: "/integrations" }, { label: "Webhooks" }]}
        primary={
          manage ? (
            <Button variant="primary" onClick={() => setEditing("new")}>
              Add endpoint
            </Button>
          ) : undefined
        }
      />
      <div className={styles.page}>
        <p className={styles.lead}>
          Send call events to your own systems. Each event is a signed JSON POST, tried up to three times (straight away, then after 5 and 30
          seconds).
        </p>
        {isError ? (
          <StateBlock state="error" title="Could not load webhooks" body={error instanceof ApiError ? error.detail : undefined} onRetry={() => refetch()} />
        ) : !list ? (
          <StateBlock state="loading" title="Loading webhooks" />
        ) : (
          <>
            {!manage && <p className={styles.note}>Only owners and admins can change endpoints and see the delivery log.</p>}
            <Tabs<Tab>
              label="Webhooks"
              tabs={manage ? [{ id: "endpoints", label: "Endpoints" }, { id: "deliveries", label: "Delivery logs" }] : [{ id: "endpoints", label: "Endpoints" }]}
              value={tab}
              onChange={(t) => go({ tab: t, filters: {}, delivery: null })}
            >
              {tab === "endpoints" ? (
                <EndpointsTab
                  list={list}
                  onAdd={() => setEditing("new")}
                  onEdit={(ep) => setEditing(ep.id)}
                  onShowDeliveries={(ep) => go({ tab: "deliveries", filters: { endpoint: String(ep.id) }, delivery: null })}
                />
              ) : (
                <DeliveriesTab list={list} filters={filters} timeZone={timeZone} onFilters={(f) => go({ filters: f })} onOpen={(id) => go({ delivery: id })} />
              )}
            </Tabs>
          </>
        )}
      </div>
      {list && editing !== null && (editing === "new" || editingEndpoint) && (
        <EndpointSlideOver
          key={editing}
          endpoint={editingEndpoint}
          events={list.events}
          onClose={() => setEditing(null)}
          onCreated={(ep) => setEditing(ep.id)}
        />
      )}
      {tab === "deliveries" && openDelivery && <DeliverySlideOver id={openDelivery} timeZone={timeZone} onClose={() => go({ delivery: null })} />}
    </>
  );
}
