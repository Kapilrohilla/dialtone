import userEvent from "@testing-library/user-event";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import type { CallAttempt, OutboundTrunk } from "@/lib/types";
import { agent, NUMBER } from "@/test/fixtures";
import { setParams } from "@/test/navigation";
import { renderWithProviders } from "@/test/render";
import { server } from "@/test/server";
import AgentEditorPage from "./page";

const trunk: OutboundTrunk = {
  id: 4, phone_number: NUMBER, name: "Twilio", address: "example.pstn.twilio.com", transport: "auto", auth_username: "",
  has_password: false, max_channels: 5, number_series: "regular", active_calls: 0, last_test: null, updated_at: "2026-12-03T09:00:00Z",
};

const attempt = (patch: Partial<CallAttempt> = {}): CallAttempt => ({
  id: 12, room: "out-12", phone: "+919820145567", name: "Ramesh Kumar", from_number: NUMBER, agent_id: agent.id,
  status: "queued", progress: null, sip_status_code: null, sip_status: "", error: "", created_at: "2026-12-03T09:00:00Z",
  dialed_at: null, answered_at: null, ended_at: null, call_room: "out-12", ...patch,
});

function open(agentPatch = {}) {
  setParams({ id: String(agent.id) });
  server.use(
    http.get(`*/api/agents/${agent.id}`, () => HttpResponse.json({ ...agent, ...agentPatch })),
    http.get("*/api/outbound-trunks", () => HttpResponse.json([trunk])),
  );
  renderWithProviders(<AgentEditorPage />, { route: `/agents/${agent.id}` });
}

describe("Call now (KAP-49)", () => {
  it("places a call with the lead and follows it in the dock until busy, then tries again", async () => {
    const user = userEvent.setup();
    const bodies: unknown[] = [];
    let polled = attempt({ status: "dialing", progress: "ringing" });
    server.use(
      http.post("*/api/calls/outbound", async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(attempt(), { status: 201 });
      }),
      http.get("*/api/calls/outbound/12", () => HttpResponse.json(polled)),
    );
    open();
    await user.click(await screen.findByRole("button", { name: "Call now" }));
    const dialog = await screen.findByRole("dialog", { name: "Call a number" });
    await user.type(within(dialog).getByLabelText("Phone number"), "98201 45567");
    await user.type(within(dialog).getByLabelText("Name (optional)"), "Ramesh Kumar");
    await user.type(within(dialog).getByLabelText("Why you're calling (optional)"), "aapke renewal");
    await user.click(within(dialog).getByRole("button", { name: "Add field" }));
    await user.type(within(dialog).getByLabelText("Field"), "city");
    await user.type(within(dialog).getByLabelText("Value of city"), "Pune");
    expect(await within(dialog).findByLabelText("Call from")).toHaveValue("4");
    await user.click(within(dialog).getByRole("button", { name: "Call now" }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      phone: "98201 45567", name: "Ramesh Kumar", lead: { city: "Pune", purpose: "aapke renewal" }, trunk_id: 4, agent_id: agent.id,
    });
    const dock = await screen.findByRole("region", { name: "Outbound call" });
    expect(within(dock).getByText("Dialing")).toHaveAttribute("aria-current", "step");
    await waitFor(() => expect(within(dock).getByText("Ringing")).toHaveAttribute("aria-current", "step"));
    expect(within(dock).getByRole("button", { name: "Hang up" })).toBeInTheDocument();

    polled = attempt({ status: "busy", sip_status_code: 486, sip_status: "Busy Here", ended_at: "2026-12-03T09:00:20Z" });
    expect(await within(dock).findByText("(SIP 486)", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(within(dock).getByText(/Busy/)).toBeInTheDocument();
    await user.click(within(dock).getByRole("button", { name: "Try again" }));
    const again = await screen.findByRole("dialog", { name: "Call a number" });
    expect(within(again).getByLabelText("Phone number")).toHaveValue("+919820145567");
  });

  it("explains why it can't call: the agent isn't published, or the server refuses", async () => {
    const user = userEvent.setup();
    open({ status: "draft" });
    await user.click(await screen.findByRole("button", { name: "Call now" }));
    const dialog = await screen.findByRole("dialog", { name: "Call a number" });
    expect(within(dialog).getByText("Publish this agent first: calls run the published version.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Call now" })).toBeDisabled();
  });

  it("shows the server's reason, such as outside calling hours", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/api/calls/outbound", () =>
        HttpResponse.json({ code: "outside_hours", detail: "Calls can only be placed between 09:00 and 21:00 India time." }, { status: 409 })),
    );
    open();
    await user.click(await screen.findByRole("button", { name: "Call now" }));
    const dialog = await screen.findByRole("dialog", { name: "Call a number" });
    await user.type(within(dialog).getByLabelText("Phone number"), "9820145567");
    await within(dialog).findByLabelText("Call from");
    await user.click(within(dialog).getByRole("button", { name: "Call now" }));
    expect(await within(dialog).findByText("Calls can only be placed between 09:00 and 21:00 India time.")).toBeInTheDocument();
  });
});
