"use client";

import { Cloud, Hash, ListChecks, MessageCircle, Phone, Sheet, Users, Webhook, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Chip, Table, Td, Th } from "@/components/ui";
import { TopBar } from "@/components/shell/TopBar";
import { useWebhookEndpoints } from "@/lib/queries";
import { RequestDialog } from "./_components/RequestDialog";
import styles from "./integrations.module.css";

const COMING_SOON: { name: string; does: string; Icon: LucideIcon }[] = [
  { name: "Google Sheets", does: "Add each call as a row", Icon: Sheet },
  { name: "WhatsApp Business", does: "Send details after a call", Icon: MessageCircle },
  { name: "Salesforce", does: "Update the lead with the outcome", Icon: Cloud },
  { name: "HubSpot", does: "Sync contacts and outcomes", Icon: Users },
  { name: "LeadSquared", does: "Update leads", Icon: ListChecks },
  { name: "Slack", does: "Alert a channel when a call needs a person", Icon: Hash },
  { name: "Your own phone number (SIP)", does: "Bring your existing number", Icon: Phone },
];

export default function IntegrationsPage() {
  const [asking, setAsking] = useState(false);
  const router = useRouter();
  const { data } = useWebhookEndpoints();
  const endpoints = data?.endpoints ?? [];
  const failing = endpoints.filter((e) => e.status === "failing").length;
  return (
    <>
      <TopBar
        title="Integrations"
        primary={
          <Button variant="primary" onClick={() => setAsking(true)}>
            Request an integration
          </Button>
        }
      />
      <div className={styles.page}>
        <p className={styles.lead}>Connect your agents to the tools your team already uses.</p>
        <Table rowHeight={72}>
          <thead>
            <tr>
              <Th>Integration</Th>
              <Th>What it does</Th>
              <Th>Status</Th>
              <Th>
                <span className="sr-only">Actions</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <Td>
                <span className={styles.name}>
                  <Webhook size={20} strokeWidth={1.75} aria-hidden="true" />
                  Webhooks
                </span>
              </Td>
              <Td>Send call events to your own systems</Td>
              <Td>
                {!data ? null : endpoints.length === 0 ? (
                  <Chip tone="muted">Not set up</Chip>
                ) : failing ? (
                  <Chip tone="bad">{failing === 1 ? "1 endpoint failing" : `${failing} endpoints failing`}</Chip>
                ) : (
                  <Chip tone="ok">Connected · {endpoints.length === 1 ? "1 endpoint" : `${endpoints.length} endpoints`}</Chip>
                )}
              </Td>
              <Td className={styles.action}>
                <Button size="sm" onClick={() => router.push("/integrations/webhooks")}>
                  {endpoints.length === 0 && data?.can_manage ? "Set up" : "Manage"}
                </Button>
              </Td>
            </tr>
            {COMING_SOON.map(({ name, does, Icon }) => (
              <tr key={name}>
                <Td>
                  <span className={styles.name}>
                    <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                    {name}
                  </span>
                </Td>
                <Td>{does}</Td>
                <Td>
                  <Chip tone="muted">Coming soon</Chip>
                </Td>
                <Td />
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      <RequestDialog open={asking} onClose={() => setAsking(false)} />
    </>
  );
}
