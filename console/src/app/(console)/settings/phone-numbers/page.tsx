"use client";

import { useState } from "react";
import { Button, Chip, StateBlock, Table, Td, Th } from "@/components/ui";
import { TopBar } from "@/components/shell/TopBar";
import { useMe, usePhoneNumbers } from "@/lib/queries";
import { canManageTeam } from "@/lib/roles";
import type { NumberSeries, OutboundTrunk } from "@/lib/types";
import { TrunkSlideOver } from "../_components/TrunkSlideOver";
import styles from "../settings.module.css";

const SERIES_SHORT: Record<NumberSeries, string> = { regular: "Regular", "1600": "1600", "140": "140" };

type Editing = { trunk: OutboundTrunk | null; number: string };

export default function PhoneNumbersPage() {
  const numbers = usePhoneNumbers();
  const { data: me } = useMe();
  const admin = canManageTeam(me?.role);
  const [editing, setEditing] = useState<Editing | null>(null);

  return (
    <>
      <TopBar
        title="Phone numbers"
        primary={
          admin ? (
            <Button variant="primary" onClick={() => setEditing({ trunk: null, number: "" })}>
              Add outbound number
            </Button>
          ) : undefined
        }
      />
      <div className={styles.tableWrap}>
        {numbers.isError ? (
          <StateBlock state="error" title="Couldn't reach the call server." onRetry={() => numbers.refetch()} />
        ) : numbers.isPending ? (
          <StateBlock state="loading" title="Loading" />
        ) : numbers.data.length === 0 ? (
          <StateBlock
            state="empty"
            title="No numbers found on the call server."
            body={admin ? "Add an outbound number to let agents place calls." : undefined}
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>Number</Th>
                  <Th>Line</Th>
                  <Th>Answered by</Th>
                  <Th>Outbound</Th>
                  <Th>Caller ID series</Th>
                  <Th>Channels</Th>
                  {admin && <Th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {numbers.data.map((n) => {
                  const out = n.outbound ?? null;
                  return (
                    <tr key={n.number}>
                      <Td className={styles.monoText}>{n.number}</Td>
                      <Td>{n.trunk_name}</Td>
                      <Td>
                        {n.inbound === false ? (
                          <span className={styles.mutedText}>Outbound only</span>
                        ) : (
                          (n.agent_name ?? <span className={styles.mutedText}>No agent</span>)
                        )}
                      </Td>
                      <Td>{out ? <Chip tone="ok">Enabled</Chip> : <Chip tone="muted">Inbound only</Chip>}</Td>
                      <Td>{out ? SERIES_SHORT[out.number_series] : ""}</Td>
                      <Td className={styles.monoText}>{out ? `${out.active_calls} / ${out.max_channels}` : ""}</Td>
                      {admin && (
                        <Td className={styles.actionsCell}>
                          <Button size="sm" onClick={() => setEditing({ trunk: out, number: n.number })}>
                            {out ? "Edit outbound" : "Set up outbound"}
                          </Button>
                        </Td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            <p className={styles.tableNote}>
              {admin ? "Inbound numbers are set up on the call server; outbound trunks are set up here." : "Numbers are set up by your admin."}
            </p>
          </>
        )}
      </div>
      {editing && <TrunkSlideOver trunk={editing.trunk} number={editing.number} onClose={() => setEditing(null)} />}
    </>
  );
}
