import userEvent from "@testing-library/user-event";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { toListItem, type DocUpdate } from "@/lib/queries";
import type { KnowledgeDoc, Revision } from "@/lib/types";
import { knowledgeDoc, me } from "@/test/fixtures";
import { setParams } from "@/test/navigation";
import { router, renderWithProviders } from "@/test/render";
import { server } from "@/test/server";
import KnowledgeItemPage from "./page";

const second: KnowledgeDoc = { ...knowledgeDoc, id: 8, title: "Refund policy", used_by: 0, agents: [], current_revision: 1, body_md: "Refunds take five days." };
const revisions: Revision[] = [
  { number: 1, edited_by: "Asha Rao", created_at: "2026-11-01T10:00:00Z" },
  { number: 2, edited_by: "Kapil Rohilla", created_at: "2026-11-03T12:00:00Z" },
];
const oldBody = "The weekly plan was cheaper.";

/** A small stateful knowledge API. */
function serve(initial: KnowledgeDoc[] = [knowledgeDoc, second]) {
  const docs = [...initial];
  const patches: DocUpdate[] = [];
  server.use(
    http.get("*/api/knowledge", () => HttpResponse.json(docs.map(toListItem))),
    http.post("*/api/knowledge", async ({ request }) => {
      const body = (await request.json()) as { title: string; body_md: string };
      const doc = { ...knowledgeDoc, id: 99, current_revision: 1, used_by: 0, ...body };
      docs.push(doc);
      return HttpResponse.json(doc, { status: 201 });
    }),
    http.get("*/api/knowledge/:id", ({ params }) => {
      const doc = docs.find((d) => d.id === Number(params.id));
      return doc ? HttpResponse.json(doc) : HttpResponse.json({ detail: "Not found." }, { status: 404 });
    }),
    http.patch("*/api/knowledge/:id", async ({ params, request }) => {
      const body = (await request.json()) as DocUpdate;
      patches.push(body);
      const i = docs.findIndex((d) => d.id === Number(params.id));
      docs[i] = { ...docs[i], ...body };
      return HttpResponse.json(docs[i]);
    }),
    http.get("*/api/knowledge/:id/revisions", () => HttpResponse.json(revisions)),
    http.get("*/api/knowledge/:id/revisions/:n", ({ params }) =>
      HttpResponse.json({ ...revisions[Number(params.n) - 1], body_md: Number(params.n) === 1 ? oldBody : knowledgeDoc.body_md }),
    ),
  );
  return { docs, patches };
}

/** Opens the document page for `id`. */
function show(id = 7) {
  setParams({ id: String(id) });
  return renderWithProviders(<KnowledgeItemPage />, { route: `/knowledge/${id}` });
}

async function typeAtEnd(box: HTMLElement, text: string) {
  const user = userEvent.setup();
  await user.click(box);
  await user.keyboard(text);
  return user;
}

describe("Knowledge document page", () => {
  it("shows the document with the agents that quote it", async () => {
    serve();
    show();
    expect(await screen.findByRole("textbox", { name: "Document title" })).toHaveValue("Pricing and plans, Pune");
    expect(await screen.findByText(/The weekly plan is for drivers/)).toBeInTheDocument();
    const side = screen.getByRole("complementary", { name: "About this item" });
    expect(within(side).getByRole("link", { name: "Driver lead qualifier" })).toHaveAttribute("href", "/agents/3");
    expect(within(side).getByText("v2")).toBeInTheDocument();
    expect(within(side).getByText(/Kapil Rohilla/)).toBeInTheDocument();
    expect(screen.getByText("The agent only quotes what is written here.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Knowledge base" })).toHaveAttribute("href", "/knowledge");
  });

  it("says when the document is gone", async () => {
    serve();
    show(404);
    expect(await screen.findByText("This document was deleted or never existed")).toBeInTheDocument();
  });

  it("chooses the agents that quote it", async () => {
    serve();
    let sent: unknown;
    server.use(
      http.put("*/api/knowledge/7/agents", async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ ...knowledgeDoc, agents: [], used_by: 0 });
      }),
    );
    show();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Choose agents" }));
    const dialog = await screen.findByRole("dialog", { name: "Agents that use Pricing and plans, Pune" });
    const box = await within(dialog).findByRole("checkbox", { name: /Driver lead qualifier/ });
    expect(box).toBeChecked();
    await user.click(box);
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent).toEqual({ agents: [] }));
  });

  it("save sends title and markdown and shows the republish hint", async () => {
    const { patches } = serve();
    show();
    const user = userEvent.setup();
    const title = await screen.findByRole("textbox", { name: "Document title" });
    await user.type(title, " v2");
    await screen.findByText(/The weekly plan is for drivers/);
    await user.click(screen.getByRole("radio", { name: "Markdown" }));
    await user.type(screen.getByRole("textbox", { name: "Document Markdown" }), " Nothing else.");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText("Saved. Agents using this document need republishing before callers hear the change."),
    ).toBeInTheDocument();
    expect(patches).toEqual([{ title: "Pricing and plans, Pune v2", body_md: `${knowledgeDoc.body_md} Nothing else.` }]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).toBeDisabled());
  });

  it("saves only the changed field, plainly when no agent uses the document, with Ctrl+S", async () => {
    const { patches } = serve();
    show(8);
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "Document title" }), "!");
    await user.keyboard("{Control>}s{/Control}");
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(patches).toEqual([{ title: "Refund policy!" }]);
  });

  it("warns before leaving only while there are unsaved changes", async () => {
    serve();
    show();
    const user = userEvent.setup();
    await screen.findByDisplayValue("Pricing and plans, Pune");
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    await user.type(screen.getByRole("textbox", { name: "Document title" }), "x");
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    await user.click(screen.getByRole("link", { name: "Knowledge base" }));
    const ask = await screen.findByRole("dialog", { name: "Discard unsaved changes to Pricing and plans, Punex?" });
    await user.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect(router.push).not.toHaveBeenCalled();
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it("markdown mode edits the same text", async () => {
    const { patches } = serve();
    show();
    const user = userEvent.setup();
    await screen.findByText(/The weekly plan is for drivers/);
    await user.click(screen.getByRole("radio", { name: "Markdown" }));
    const raw = screen.getByRole("textbox", { name: "Document Markdown" });
    expect(raw).toHaveValue(knowledgeDoc.body_md);
    await user.type(raw, " Extra.");
    await user.click(screen.getByRole("radio", { name: "Rich text" }));
    expect(await screen.findByText(/Extra\./)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/^Saved/);
    expect(patches).toEqual([{ body_md: `${knowledgeDoc.body_md} Extra.` }]);
  });

  it("rich text edits are saved as markdown", async () => {
    const { patches } = serve();
    show();
    const box = await screen.findByRole("textbox", { name: "Document text" });
    await screen.findByText(/The weekly plan is for drivers/);
    const user = await typeAtEnd(box, " Typed.");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/^Saved/);
    expect(patches[0].body_md).toContain("Typed.");
  });

  it("restores an old version as an unsaved change", async () => {
    const { patches } = serve();
    show();
    const user = userEvent.setup();
    await screen.findByText(/The weekly plan is for drivers/);
    await user.click(screen.getByRole("button", { name: "Version history" }));
    const panel = await screen.findByRole("dialog", { name: "Version history" });
    const buttons = await within(panel).findAllByRole("button", { name: /^Version \d/ });
    expect(buttons.map((b) => b.textContent)).toEqual([expect.stringContaining("Version 2"), expect.stringContaining("Version 1")]);
    expect(within(panel).getByRole("button", { name: "Restore this version" })).toBeDisabled();
    await user.click(buttons[1]);
    expect(await within(panel).findByText(oldBody)).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "Restore this version" }));
    expect(screen.queryByRole("dialog", { name: "Version history" })).not.toBeInTheDocument();
    expect(await screen.findByText(oldBody)).toBeInTheDocument();
    expect(patches).toEqual([]);
    const saveButton = screen.getByRole("button", { name: "Save" });
    expect(saveButton).toBeEnabled();
    await user.click(saveButton);
    await screen.findByText(/^Saved/);
    expect(patches).toEqual([{ body_md: oldBody }]);
  });

  it("viewers can read but not edit", async () => {
    serve();
    server.use(http.get("*/api/me", () => HttpResponse.json({ ...me, role: "viewer" })));
    show();
    expect(await screen.findByRole("textbox", { name: "Document title" })).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /More actions/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Choose agents" })).not.toBeInTheDocument();
  });

  const theirs = { ...knowledgeDoc, current_revision: 3, body_md: "A teammate rewrote this." };

  it("silently loads a newer saved version into an untouched draft", async () => {
    const { docs, patches } = serve();
    const { queryClient } = show();
    await screen.findByText(/The weekly plan is for drivers/);
    docs[0] = theirs;
    await queryClient.invalidateQueries({ queryKey: ["knowledge", "doc", 7] });
    expect(await screen.findByText("A teammate rewrote this.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.queryByText(/Someone saved a newer version/)).not.toBeInTheDocument();
    expect(patches).toEqual([]);
  });

  it("tells the person about a newer saved version when they have edits, and saves only what they edited", async () => {
    const { docs, patches } = serve();
    const { queryClient } = show();
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "Document title" }), "!");
    docs[0] = theirs;
    await queryClient.invalidateQueries({ queryKey: ["knowledge", "doc", 7] });
    expect(await screen.findByText(/Someone saved a newer version of this document\. Saving will replace their changes\./)).toBeInTheDocument();
    expect(screen.getByDisplayValue("Pricing and plans, Pune!")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/^Saved/);
    expect(patches).toEqual([{ title: "Pricing and plans, Pune!" }]);
    await waitFor(() => expect(screen.queryByText(/Someone saved a newer version/)).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("loads their version after confirming, dropping the edits", async () => {
    const { docs } = serve();
    const { queryClient } = show();
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "Document title" }), "!");
    docs[0] = theirs;
    await queryClient.invalidateQueries({ queryKey: ["knowledge", "doc", 7] });
    await user.click(await screen.findByRole("button", { name: "Load their version" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Discard" }));
    expect(await screen.findByDisplayValue("Pricing and plans, Pune")).toBeInTheDocument();
    expect(await screen.findByText("A teammate rewrote this.")).toBeInTheDocument();
    expect(screen.queryByText(/Someone saved a newer version/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("restoring a version over unsaved edits asks first", async () => {
    serve();
    show();
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "Document title" }), "!");
    await user.click(screen.getByRole("button", { name: "Version history" }));
    const panel = await screen.findByRole("dialog", { name: "Version history" });
    await user.click((await within(panel).findAllByRole("button", { name: /^Version \d/ }))[1]);
    await within(panel).findByText(oldBody);
    await user.click(within(panel).getByRole("button", { name: "Restore this version" }));
    const ask = await screen.findByRole("dialog", { name: "Discard unsaved changes to Pricing and plans, Pune!?" });
    await user.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect(screen.getByRole("textbox", { name: "Document text" })).not.toHaveTextContent(oldBody);
    expect(screen.getByRole("dialog", { name: "Version history" })).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog", { name: "Version history" })).getByRole("button", { name: "Restore this version" }));
    await user.click(within(await screen.findByRole("dialog", { name: /Discard unsaved/ })).getByRole("button", { name: "Discard" }));
    expect(await screen.findByText(oldBody)).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Version history" })).not.toBeInTheDocument();
  });

  /** DELETE removes the document from the fake API, or answers 409 with `refusal`. */
  function serveDelete(docs: KnowledgeDoc[], refusal?: string) {
    const deleted: number[] = [];
    server.use(
      http.delete("*/api/knowledge/:id", ({ params }) => {
        if (refusal) return HttpResponse.json({ detail: refusal }, { status: 409 });
        const id = Number(params.id);
        deleted.push(id);
        docs.splice(docs.findIndex((d) => d.id === id), 1);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    return deleted;
  }

  async function deleteFromMenu(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole("button", { name: /^More actions for/ }));
    await user.click(screen.getByRole("menuitem", { name: "Delete document" }));
  }

  it("deletes a document after confirming and goes back to the list", async () => {
    const { docs } = serve();
    const deleted = serveDelete(docs);
    show();
    const user = userEvent.setup();
    await screen.findByText(/The weekly plan is for drivers/);
    await deleteFromMenu(user);
    const dialog = await screen.findByRole("dialog", { name: "Delete Pricing and plans, Pune?" });
    expect(within(dialog).getByText(/Used by 1 agent\. Agents stop quoting it once they are published again/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete document" }));
    expect(await screen.findByText("Deleted.")).toBeInTheDocument();
    expect(deleted).toEqual([7]);
    expect(router.replace).toHaveBeenLastCalledWith("/knowledge");
  });

  it("keeps the document when the person backs out", async () => {
    const { docs } = serve();
    const deleted = serveDelete(docs);
    show(8);
    const user = userEvent.setup();
    await screen.findByText("Refunds take five days.");
    await deleteFromMenu(user);
    const dialog = await screen.findByRole("dialog", { name: "Delete Refund policy?" });
    expect(within(dialog).getByText("No agent uses it.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(deleted).toEqual([]);
    expect(screen.getByRole("textbox", { name: "Document title" })).toHaveValue("Refund policy");
  });

  it("says why when a workflow step still answers from the document", async () => {
    const { docs } = serve();
    const why = 'The "Pricing answers" step of the workflow "Driver onboarding" uses this document. Pick another one there first.';
    serveDelete(docs, why);
    show();
    const user = userEvent.setup();
    await screen.findByText(/The weekly plan is for drivers/);
    await deleteFromMenu(user);
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete document" }));
    expect(await screen.findByText(why)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("textbox", { name: "Document title" })).toHaveValue("Pricing and plans, Pune");
  });

  it("warns that unsaved edits go too", async () => {
    const { docs } = serve([second]);
    serveDelete(docs);
    show(8);
    const user = userEvent.setup();
    await user.type(await screen.findByRole("textbox", { name: "Document title" }), "!");
    await deleteFromMenu(user);
    const dialog = await screen.findByRole("dialog", { name: "Delete Refund policy?" });
    expect(within(dialog).getByText(/Your unsaved edits are lost too\./)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Delete document" }));
    await waitFor(() => expect(router.replace).toHaveBeenLastCalledWith("/knowledge"));
  });
});
