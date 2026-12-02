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

  it("links Knowledge base to its list, with no sub-links", async () => {
    renderWithProviders(<Sidebar />, { route: "/knowledge/7" });
    const link = await screen.findByRole("link", { name: "Knowledge base" });
    expect(link).toHaveAttribute("href", "/knowledge");
    expect(link).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("group", { name: "Knowledge" })).not.toBeInTheDocument();
  });
});
