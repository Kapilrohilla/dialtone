import userEvent from "@testing-library/user-event";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import type { WebhookEndpoint } from "@/lib/types";
import { webhookEndpoints } from "@/test/fixtures";
import { renderWithProviders, router } from "@/test/render";
import { server } from "@/test/server";
import WebhooksPage from "./page";

describe("webhooks", () => {
  it("lists endpoints with events, status, last delivery and success rate", async () => {
    renderWithProviders(<WebhooksPage />, { route: "/integrations/webhooks" });
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("https://crm.example.com/hooks/dialtone")).toBeInTheDocument();
    expect(within(rows[0]).getByText("CRM sync")).toBeInTheDocument();
    expect(within(rows[0]).getByText("call.audit")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Active")).toBeInTheDocument();
    expect(within(rows[0]).getByText("97.5%")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Failing")).toBeInTheDocument();
    expect(within(rows[1]).getByText("5 failures in a row, last error: HTTP 502 Bad Gateway")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Delivery logs" })).toBeInTheDocument();
  });

  it("adds an endpoint and then shows its signing secret", async () => {
    let body: unknown;
    const created: WebhookEndpoint = { ...webhookEndpoints.endpoints[0], id: 9, url: "https://new.example.com/h", description: "", events: ["call.audit"], secret: "c".repeat(64), last_delivery: null, sent_24h: 0, success_rate_24h: null };
    server.use(
      http.post("*/api/webhooks/endpoints", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksPage />, { route: "/integrations/webhooks" });
    await user.click(await screen.findByRole("button", { name: "Add endpoint" }));
    const panel = screen.getByRole("dialog", { name: "Add endpoint" });
    await user.type(within(panel).getByLabelText("Endpoint URL"), "https://new.example.com/h");
    await user.click(within(panel).getByRole("checkbox", { name: /call\.disposition/ }));
    await user.click(within(panel).getByRole("button", { name: "Save endpoint" }));
    expect(await screen.findByText("Endpoint added. Copy its signing secret into your receiver.")).toBeInTheDocument();
    expect(body).toEqual({ url: "https://new.example.com/h", description: "", events: ["call.audit"], is_active: true });
    const edit = screen.getByRole("dialog", { name: "Edit endpoint" });
    expect(within(edit).getByLabelText("Signing secret")).toHaveTextContent("cccccc");
    await user.click(within(edit).getByRole("button", { name: "Reveal" }));
    expect(within(edit).getByLabelText("Signing secret")).toHaveTextContent("c".repeat(64));
  });

  it("refuses to save without an event", async () => {
    const user = userEvent.setup();
    renderWithProviders(<WebhooksPage />, { route: "/integrations/webhooks" });
    await user.click(await screen.findByRole("button", { name: "Add endpoint" }));
    const panel = screen.getByRole("dialog", { name: "Add endpoint" });
    await user.type(within(panel).getByLabelText("Endpoint URL"), "https://x.example.com");
    await user.click(within(panel).getByRole("checkbox", { name: /call\.disposition/ }));
    await user.click(within(panel).getByRole("checkbox", { name: /call\.audit/ }));
    await user.click(within(panel).getByRole("button", { name: "Save endpoint" }));
    expect(within(panel).getByText("Choose at least one event.")).toBeInTheDocument();
  });

  it("pauses an endpoint from its menu", async () => {
    let patch: unknown;
    server.use(
      http.patch("*/api/webhooks/endpoints/:id", async ({ request }) => {
        patch = await request.json();
        return HttpResponse.json({ ...webhookEndpoints.endpoints[0], is_active: false, status: "paused" });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksPage />, { route: "/integrations/webhooks" });
    await user.click(await screen.findByRole("button", { name: "Actions for https://crm.example.com/hooks/dialtone" }));
    await user.click(screen.getByRole("menuitem", { name: "Pause" }));
    expect(await screen.findByText("Endpoint paused. No events are sent to it.")).toBeInTheDocument();
    expect(patch).toEqual({ is_active: false });
    expect(screen.getByText("Paused")).toBeInTheDocument();
  });

  it("sends a test event", async () => {
    let tested = false;
    server.use(
      http.post("*/api/webhooks/endpoints/1/test", () => {
        tested = true;
        return HttpResponse.json({}, { status: 202 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksPage />, { route: "/integrations/webhooks" });
    await user.click(await screen.findByRole("button", { name: "Actions for https://crm.example.com/hooks/dialtone" }));
    await user.click(screen.getByRole("menuitem", { name: "Send test event" }));
    expect(await screen.findByText("Test event sent. See it in Delivery logs.")).toBeInTheDocument();
    expect(tested).toBe(true);
  });

  it("is read-only for editors, without the delivery log", async () => {
    server.use(http.get("*/api/webhooks/endpoints", () => HttpResponse.json({ ...webhookEndpoints, can_manage: false })));
    renderWithProviders(<WebhooksPage />, { route: "/integrations/webhooks?tab=deliveries" });
    expect(await screen.findByText("Only owners and admins can change endpoints and see the delivery log.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add endpoint" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Delivery logs" })).not.toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument(); // endpoints, not deliveries
    expect(screen.queryByRole("button", { name: /Actions for/ })).not.toBeInTheDocument();
  });

  it("shows the delivery log and filters by status", async () => {
    const queries: string[] = [];
    server.use(
      http.get("*/api/webhooks/deliveries", ({ request }) => {
        queries.push(new URL(request.url).search);
        return undefined;
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksPage />, { route: "/integrations/webhooks?tab=deliveries" });
    const table = await screen.findByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("call-7f2a")).toBeInTheDocument();
    expect(within(rows[0]).getByText("+91 98 7654 3210")).toBeInTheDocument();
    expect(within(rows[0]).getByText("Failed")).toBeInTheDocument();
    expect(within(rows[0]).getByText("502")).toBeInTheDocument();
    expect(queries[0]).toBe("");
    await user.click(screen.getByRole("radio", { name: "Failed" }));
    expect(router.replace).toHaveBeenLastCalledWith("/integrations/webhooks?tab=deliveries&status=failed", { scroll: false });
  });

  it("opens a delivery with its attempts, request and response, and resends it", async () => {
    let resent = false;
    server.use(
      http.post("*/api/webhooks/deliveries/12/resend", () => {
        resent = true;
        return HttpResponse.json({}, { status: 202 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksPage />, { route: "/integrations/webhooks?tab=deliveries&delivery=12" });
    const panel = await screen.findByRole("dialog");
    expect(await within(panel).findByText("Attempt 3")).toBeInTheDocument();
    expect(within(panel).getByText("+5s")).toBeInTheDocument();
    expect(within(panel).getByText("+35s")).toBeInTheDocument();
    expect(within(panel).getAllByText("No response").length).toBeGreaterThan(0);
    expect(within(panel).getByText("dialtone-webhooks")).toBeInTheDocument();
    expect(within(panel).getByLabelText("Request body")).toHaveTextContent('"code": "CBR"');
    expect(within(panel).getByRole("link", { name: "call-7f2a" })).toHaveAttribute("href", "/calls?room=call-7f2a");
    await user.click(within(panel).getByRole("button", { name: "Resend" }));
    expect(await screen.findByText("Sent again as a new delivery.")).toBeInTheDocument();
    await waitFor(() => expect(resent).toBe(true));
  });

  it("deletes an endpoint after confirming", async () => {
    let deleted = false;
    server.use(
      http.delete("*/api/webhooks/endpoints/2", () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksPage />, { route: "/integrations/webhooks" });
    await user.click(await screen.findByRole("button", { name: "Actions for https://billing.example.com/hooks" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Delete endpoint" }));
    expect(await screen.findByText("Endpoint deleted.")).toBeInTheDocument();
    expect(deleted).toBe(true);
    expect(screen.queryByText("https://billing.example.com/hooks")).not.toBeInTheDocument();
  });
});
