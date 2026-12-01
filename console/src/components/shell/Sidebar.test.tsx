import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "@/test/render";
import { server } from "@/test/server";
import { Sidebar } from "./Sidebar";

describe("sidebar: caller questions and knowledge", () => {
  it("counts questions waiting for review", async () => {
    renderWithProviders(<Sidebar />, { route: "/" });
    expect(await screen.findByRole("link", { name: /^Caller questions\s*2$/ })).toHaveAttribute("href", "/questions");
  });

  it("hides the count when the workspace turned it off", async () => {
    server.use(http.get("*/api/questions/summary", () => HttpResponse.json({ needs_review: 5, show_count: false })));
    const view = renderWithProviders(<Sidebar />, { route: "/" });
    await waitFor(() => expect(view.queryClient.getQueryState(["questions", "summary"])?.status).toBe("success"));
    expect(screen.getByRole("link", { name: "Caller questions" })).toHaveTextContent(/^Caller questions$/);
  });

  it("opens Knowledge base with the FAQ first, then the documents", async () => {
    renderWithProviders(<Sidebar />, { route: "/knowledge/faq" });
    const group = await screen.findByRole("group", { name: "Knowledge" });
    const links = await waitFor(() => {
      const found = group.querySelectorAll("a");
      expect(found.length).toBe(2);
      return found;
    });
    expect(links[0]).toHaveTextContent("FAQ");
    expect(links[0]).toHaveAttribute("aria-current", "page");
    expect(links[1]).toHaveAttribute("href", "/knowledge?doc=7");
  });

  it("keeps Knowledge base closed elsewhere", async () => {
    renderWithProviders(<Sidebar />, { route: "/calls" });
    await screen.findByRole("link", { name: "Knowledge base" });
    expect(screen.queryByRole("group", { name: "Knowledge" })).not.toBeInTheDocument();
  });
});
