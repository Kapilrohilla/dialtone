import userEvent from "@testing-library/user-event";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { agentListItem, faq } from "@/test/fixtures";
import { renderWithProviders } from "@/test/render";
import { server } from "@/test/server";
import FaqPage from "./page";

describe("FAQ", () => {
  it("groups entries by category with their source and publish state", async () => {
    server.use(http.get("*/api/agents", () => HttpResponse.json([{ ...agentListItem, status: "published" }])));
    renderWithProviders(<FaqPage />, { route: "/knowledge/faq" });
    const pricing = await screen.findByRole("region", { name: "Pricing and payment" });
    expect(within(pricing).getByText("Can I pay the security deposit in cash?")).toBeInTheDocument();
    expect(within(pricing).getByText("From caller questions, 11 callers")).toBeInTheDocument();
    expect(within(pricing).getByText("Not published")).toBeInTheDocument();
    const general = screen.getByRole("region", { name: "General" });
    expect(within(general).getByText("Added by Priya Sharma")).toBeInTheDocument();
    expect(screen.getByText("1 unpublished")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Publish ${agentListItem.name}` })).toBeInTheDocument();
  });

  it("filters by search", async () => {
    const user = userEvent.setup();
    renderWithProviders(<FaqPage />, { route: "/knowledge/faq" });
    await screen.findByText("Is fuel included in the rental price?");
    await user.type(screen.getByRole("searchbox", { name: "Search FAQ" }), "fuel");
    expect(screen.queryByText("Can I pay the security deposit in cash?")).not.toBeInTheDocument();
    expect(screen.getByText("Is fuel included in the rental price?")).toBeInTheDocument();
  });

  it("adds a question", async () => {
    let body: unknown;
    server.use(
      http.post("*/api/knowledge/faq", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(faq.entries[1], { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<FaqPage />, { route: "/knowledge/faq" });
    await user.click(await screen.findByRole("button", { name: "Add question" }));
    await user.type(screen.getByRole("textbox", { name: "Question" }), "Do you deliver?");
    await user.type(screen.getByRole("textbox", { name: "Answer" }), "Yes, in Pune.");
    await user.type(screen.getByRole("textbox", { name: "Other ways callers ask it" }), "Ghar pe denge?");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(body).toEqual({ question: "Do you deliver?", answer: "Yes, in Pune.", category: "", alternates: ["Ghar pe denge?"] }));
  });

  it("edits and deletes a question", async () => {
    let patched: unknown;
    let deleted = false;
    server.use(
      http.patch("*/api/knowledge/faq/2", async ({ request }) => {
        patched = await request.json();
        return HttpResponse.json(faq.entries[1]);
      }),
      http.delete("*/api/knowledge/faq/2", () => {
        deleted = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<FaqPage />, { route: "/knowledge/faq" });
    await user.click(await screen.findByRole("button", { name: "Edit Is fuel included in the rental price?" }));
    const answer = screen.getByRole("textbox", { name: "Answer" });
    await user.clear(answer);
    await user.type(answer, "Full to full.");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(patched).toMatchObject({ answer: "Full to full." }));
    await user.click(await screen.findByRole("button", { name: "Edit Is fuel included in the rental price?" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Delete for good" }));
    await waitFor(() => expect(deleted).toBe(true));
  });

  it("shows empty and error states", async () => {
    server.use(http.get("*/api/knowledge/faq", () => HttpResponse.json({ ...faq, entries: [], unpublished: 0 })));
    const first = renderWithProviders(<FaqPage />, { route: "/knowledge/faq" });
    expect(await screen.findByText("No questions yet")).toBeInTheDocument();
    first.unmount();
    server.use(http.get("*/api/knowledge/faq", () => HttpResponse.json({ detail: "Boom." }, { status: 500 })));
    renderWithProviders(<FaqPage />, { route: "/knowledge/faq" });
    expect(await screen.findByText("Could not load the FAQ")).toBeInTheDocument();
  });
});
