import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import userEvent from "@testing-library/user-event";
import { within } from "@testing-library/react";
import type { OutboundTrunk } from "@/lib/types";
import { NUMBER, me } from "@/test/fixtures";
import { renderWithProviders } from "@/test/render";
import { server } from "@/test/server";
import PhoneNumbersPage from "./page";

describe("phone numbers", () => {
  it("lists numbers with their agent and the empty state", async () => {
    server.use(
      http.get("*/api/me", () => HttpResponse.json({ ...me, role: "viewer" })),
      http.get("*/api/phone-numbers", () =>
        HttpResponse.json([
          { number: NUMBER, trunk_name: "Northwind inbound", agent_name: "Driver lead qualifier" },
          { number: "+918047182291", trunk_name: "Spare line", agent_name: null },
        ]),
      ),
    );
    const first = renderWithProviders(<PhoneNumbersPage />, { route: "/settings/phone-numbers" });
    expect(await screen.findByText(NUMBER)).toBeInTheDocument();
    expect(screen.getByText("Northwind inbound")).toBeInTheDocument();
    expect(screen.getByText("Driver lead qualifier")).toBeInTheDocument();
    expect(screen.getByText("No agent")).toBeInTheDocument();
    expect(screen.getByText("Numbers are set up by your admin.")).toBeInTheDocument();
    first.unmount();

    server.use(http.get("*/api/phone-numbers", () => HttpResponse.json([])));
    renderWithProviders(<PhoneNumbersPage />, { route: "/settings/phone-numbers" });
    expect(await screen.findByText("No numbers found on the call server.")).toBeInTheDocument();
  });

  it("says when the call server can't be reached", async () => {
    server.use(http.get("*/api/phone-numbers", () => HttpResponse.json({ detail: "boom" }, { status: 502 })));
    renderWithProviders(<PhoneNumbersPage />, { route: "/settings/phone-numbers" });
    expect(await screen.findByText("Couldn't reach the call server.")).toBeInTheDocument();
  });

  it("an admin sets up outbound calling on a number and sends a test call (KAP-49)", async () => {
    const user = userEvent.setup();
    const saved: OutboundTrunk = {
      id: 4, phone_number: NUMBER, name: "", address: "example.pstn.twilio.com", transport: "tls", auth_username: "dt",
      has_password: true, max_channels: 10, number_series: "1600", active_calls: 0, last_test: null, updated_at: "2026-12-03T09:00:00Z",
    };
    const bodies: unknown[] = [];
    let numbers = [{ number: NUMBER, trunk_name: "Northwind inbound", agent_name: "Driver lead qualifier", inbound: true, outbound: null as OutboundTrunk | null }];
    server.use(
      http.get("*/api/phone-numbers", () => HttpResponse.json(numbers)),
      http.post("*/api/outbound-trunks", async ({ request }) => {
        bodies.push(await request.json());
        numbers = [{ ...numbers[0], outbound: saved }];
        return HttpResponse.json(saved, { status: 201 });
      }),
      http.post("*/api/outbound-trunks/4/test-call", () =>
        HttpResponse.json({
          ok: false, sip_status_code: 486, detail: "Busy Here",
          trunk: { ...saved, last_test: { at: "2026-12-03T09:01:00Z", ok: false, detail: "SIP 486: Busy Here" } },
        }),
      ),
    );
    renderWithProviders(<PhoneNumbersPage />, { route: "/settings/phone-numbers" });
    expect(await screen.findByText("Inbound only")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Set up outbound" }));
    const panel = await screen.findByRole("dialog", { name: "Set up outbound calling" });
    expect(within(panel).getByLabelText("Phone number")).toHaveValue(NUMBER);
    await user.click(within(panel).getByRole("button", { name: "Save" }));
    expect(within(panel).getByText("Enter your carrier's SIP address.")).toBeInTheDocument();
    await user.type(within(panel).getByLabelText("SIP address"), "example.pstn.twilio.com");
    await user.click(within(panel).getByRole("radio", { name: "TLS" }));
    await user.type(within(panel).getByLabelText("Username"), "dt");
    await user.type(within(panel).getByLabelText("Password"), "s3cret");
    await user.clear(within(panel).getByLabelText("Max calls at once"));
    await user.type(within(panel).getByLabelText("Max calls at once"), "10");
    await user.selectOptions(within(panel).getByLabelText("Caller ID series"), "1600");
    await user.click(within(panel).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      phone_number: NUMBER, name: "", address: "example.pstn.twilio.com", transport: "tls", auth_username: "dt",
      auth_password: "s3cret", max_channels: 10, number_series: "1600",
    });
    expect(await screen.findByText("Enabled")).toBeInTheDocument();

    const edit = await screen.findByRole("dialog", { name: `Outbound trunk for ${NUMBER}` });
    await user.type(within(edit).getByLabelText("Number to ring"), "9820145567");
    await user.click(within(edit).getByRole("button", { name: "Send test call" }));
    expect(await within(edit).findByText("Test call failed. SIP 486: Busy Here")).toBeInTheDocument();
  });

  it("viewers see outbound status without the admin actions", async () => {
    server.use(
      http.get("*/api/me", () => HttpResponse.json({ ...me, role: "viewer" })),
      http.get("*/api/phone-numbers", () => HttpResponse.json([{ number: NUMBER, trunk_name: "", agent_name: null, inbound: false, outbound: {
        id: 4, phone_number: NUMBER, name: "", address: "x", transport: "auto", auth_username: "", has_password: false, max_channels: 5,
        number_series: "140", active_calls: 2, last_test: null, updated_at: "2026-12-03T09:00:00Z" } }])),
    );
    renderWithProviders(<PhoneNumbersPage />, { route: "/settings/phone-numbers" });
    expect(await screen.findByText("Enabled")).toBeInTheDocument();
    expect(screen.getByText("Outbound only")).toBeInTheDocument();
    expect(screen.getByText("2 / 5")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /outbound/ })).not.toBeInTheDocument();
  });
});
