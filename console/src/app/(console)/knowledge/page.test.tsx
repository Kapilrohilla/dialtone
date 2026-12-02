import userEvent from "@testing-library/user-event";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { toListItem } from "@/lib/queries";
import type { KnowledgeDoc } from "@/lib/types";
import { faqDoc, knowledgeDoc, me } from "@/test/fixtures";
import { router, renderWithProviders } from "@/test/render";
import { server } from "@/test/server";
import KnowledgePage from "./page";

const refunds: KnowledgeDoc = { ...knowledgeDoc, id: 8, title: "Refund policy", used_by: 0, agents: [], size: 4, updated_at: "2026-11-01T10:00:00Z", edited_by: null };

/** A small stateful knowledge API: the list, creating (a document or a FAQ) and deleting. */
function serve(initial: KnowledgeDoc[] = [knowledgeDoc, refunds, faqDoc]) {
  const docs = [...initial];
  const created: unknown[] = [];
  server.use(
    http.get("*/api/knowledge", () => HttpResponse.json(docs.map(toListItem))),
    http.post("*/api/knowledge", async ({ request }) => {
      const body = (await request.json()) as { kind?: "doc" | "faq"; title?: string };
      created.push(body);
      const doc: KnowledgeDoc = { ...knowledgeDoc, id: 99, kind: body.kind ?? "doc", title: body.title ?? "FAQ 2", agents: [], used_by: 0 };
      docs.push(doc);
      return HttpResponse.json(doc, { status: 201 });
    }),
    http.delete("*/api/knowledge/:id", ({ params }) => {
      docs.splice(docs.findIndex((d) => d.id === Number(params.id)), 1);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return { docs, created };
}

const rowTitles = () =>
  within(screen.getByRole("table", { name: "Knowledge" }))
    .getAllByRole("row")
    .slice(1)
    .map((r) => within(r).getAllByRole("cell")[0].textContent);

describe("Knowledge base list", () => {
  it("lists documents and FAQs with their type, agents, size and last edit", async () => {
    serve();
    renderWithProviders(<KnowledgePage />, { route: "/knowledge" });
    const table = await screen.findByRole("table", { name: "Knowledge" });
    expect(rowTitles()).toEqual(["Billing FAQ", "Pricing and plans, Pune", "Refund policy"]); // newest edit first
    const faqRow = within(table).getByRole("link", { name: "Billing FAQ" }).closest("tr")!;
    expect(within(faqRow).getByText("FAQ")).toBeInTheDocument();
    expect(within(faqRow).getByText("2 questions")).toBeInTheDocument();
    expect(within(faqRow).getByText("Driver lead qualifier")).toBeInTheDocument();
    expect(within(faqRow).getByText(/Priya Sharma/)).toBeInTheDocument();
    const refundRow = within(table).getByRole("link", { name: "Refund policy" }).closest("tr")!;
    expect(within(refundRow).getByText("Document")).toBeInTheDocument();
    expect(within(refundRow).getByText("Not used")).toBeInTheDocument();
    expect(within(refundRow).getByText("4 words")).toBeInTheDocument();
    expect(screen.getByText("3 items")).toBeInTheDocument();
  });

  it("opens an item from its row", async () => {
    serve();
    renderWithProviders(<KnowledgePage />, { route: "/knowledge" });
    const link = await screen.findByRole("link", { name: "Refund policy" });
    expect(link).toHaveAttribute("href", "/knowledge/8");
    await userEvent.setup().click(link.closest("tr")!.querySelectorAll("td")[3]);
    expect(router.push).toHaveBeenCalledWith("/knowledge/8");
  });

  it("filters by type, use and title, and sorts by title", async () => {
    serve();
    renderWithProviders(<KnowledgePage />, { route: "/knowledge" });
    const user = userEvent.setup();
    await screen.findByRole("table", { name: "Knowledge" });
    await user.click(screen.getByRole("radio", { name: "FAQs" }));
    expect(rowTitles()).toEqual(["Billing FAQ"]);
    await user.click(screen.getByRole("radio", { name: "All" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Used by" }), "unused");
    expect(rowTitles()).toEqual(["Refund policy"]);
    await user.selectOptions(screen.getByRole("combobox", { name: "Used by" }), "all");
    await user.type(screen.getByRole("searchbox", { name: "Search by title" }), "pune");
    expect(rowTitles()).toEqual(["Pricing and plans, Pune"]);
    await user.clear(screen.getByRole("searchbox", { name: "Search by title" }));
    await user.type(screen.getByRole("searchbox", { name: "Search by title" }), "zzz");
    expect(screen.getByText("Nothing matches")).toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox", { name: "Search by title" }));
    await user.click(screen.getByRole("button", { name: "Title" }));
    expect(rowTitles()).toEqual(["Billing FAQ", "Pricing and plans, Pune", "Refund policy"]);
    await user.click(screen.getByRole("button", { name: "Title" }));
    expect(rowTitles()).toEqual(["Refund policy", "Pricing and plans, Pune", "Billing FAQ"]);
  });

  it("starts on FAQs from ?type=faq and sends old ?doc= links to the item page", async () => {
    serve();
    const first = renderWithProviders(<KnowledgePage />, { route: "/knowledge?type=faq" });
    await screen.findByRole("table", { name: "Knowledge" });
    expect(rowTitles()).toEqual(["Billing FAQ"]);
    first.unmount();
    renderWithProviders(<KnowledgePage />, { route: "/knowledge?doc=8" });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/knowledge/8"));
  });

  it("pages after 20 items", async () => {
    serve(Array.from({ length: 23 }, (_, i) => ({ ...refunds, id: 100 + i, title: `Doc ${String(i).padStart(2, "0")}` })));
    renderWithProviders(<KnowledgePage />, { route: "/knowledge" });
    await screen.findByRole("table", { name: "Knowledge" });
    expect(rowTitles()).toHaveLength(20);
    expect(screen.getByText("1–20 of 23")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Next page" }));
    expect(rowTitles()).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  });

  it("New makes a document or a FAQ and opens it", async () => {
    const { created } = serve();
    renderWithProviders(<KnowledgePage />, { route: "/knowledge" });
    const user = userEvent.setup();
    await screen.findByRole("table", { name: "Knowledge" });
    await user.click(screen.getByRole("button", { name: "New" }));
    await user.click(screen.getByRole("menuitem", { name: /^FAQ/ }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/knowledge/99"));
    expect(created).toEqual([{ kind: "faq" }]);
    await user.click(screen.getByRole("button", { name: "New" }));
    await user.click(screen.getByRole("menuitem", { name: /^Document/ }));
    await waitFor(() => expect(created).toHaveLength(2));
    expect(created[1]).toEqual({ title: "Untitled document", body_md: "" });
  });

  it("uploads a Markdown file and opens it", async () => {
    serve();
    server.use(http.post("*/api/knowledge/upload", () => HttpResponse.json({ ...knowledgeDoc, id: 55, title: "Fares" }, { status: 201 })));
    renderWithProviders(<KnowledgePage />, { route: "/knowledge" });
    await screen.findByRole("table", { name: "Knowledge" });
    await userEvent.setup().upload(screen.getByLabelText("Markdown file"), new File(["# Fares"], "Fares.md", { type: "text/markdown" }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/knowledge/55"));
  });

  it("deletes from the row menu after confirming", async () => {
    serve();
    renderWithProviders(<KnowledgePage />, { route: "/knowledge" });
    const user = userEvent.setup();
    await screen.findByRole("table", { name: "Knowledge" });
    await user.click(screen.getByRole("button", { name: "More actions for Billing FAQ" }));
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete Billing FAQ?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete FAQ" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Billing FAQ" })).not.toBeInTheDocument());
  });

  it("shows the empty state with New and Upload", async () => {
    serve([]);
    renderWithProviders(<KnowledgePage />, { route: "/knowledge" });
    expect(await screen.findByText("No knowledge yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload .md" })).toBeInTheDocument();
  });

  it("viewers can open items but not change them", async () => {
    serve();
    server.use(http.get("*/api/me", () => HttpResponse.json({ ...me, role: "viewer" })));
    renderWithProviders(<KnowledgePage />, { route: "/knowledge" });
    const user = userEvent.setup();
    await screen.findByRole("table", { name: "Knowledge" });
    expect(screen.queryByRole("button", { name: "New" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upload .md" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More actions for Refund policy" }));
    expect(screen.getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Open"]);
  });
});
