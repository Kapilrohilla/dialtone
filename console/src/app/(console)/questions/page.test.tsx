import userEvent from "@testing-library/user-event";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { questionList } from "@/test/fixtures";
import { renderWithProviders, router } from "@/test/render";
import { server } from "@/test/server";
import QuestionsPage from "./page";

describe("caller questions inbox", () => {
  it("lists questions that need review with callers, asks, gap and the threshold", async () => {
    renderWithProviders(<QuestionsPage />, { route: "/questions" });
    const table = await screen.findByRole("table", { name: "Caller questions" });
    const row = within(table).getByRole("link", { name: "Can I pay the security deposit in cash?" }).closest("tr")!;
    expect(within(row).getByText("11")).toBeInTheDocument();
    expect(within(row).getByText("14 asks")).toBeInTheDocument();
    expect(within(row).getByText("Couldn't answer")).toBeInTheDocument();
    expect(within(row).getByText("Pricing and payment")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Threshold: 3 callers/ })).toHaveAttribute("href", "/settings/questions");
    expect(screen.getByRole("tab", { name: /Needs review\s*2/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/42 unanswered asks in .*, 11 answered and live/)).toBeInTheDocument();
    expect(screen.getByText(/4 more below the threshold/)).toBeInTheDocument();
  });

  it("switches tabs and sends the filters", async () => {
    const seen: string[] = [];
    server.use(
      http.get("*/api/questions", ({ request }) => {
        seen.push(new URL(request.url).search);
        return HttpResponse.json(questionList);
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<QuestionsPage />, { route: "/questions" });
    await screen.findByRole("table");
    await user.click(screen.getByRole("tab", { name: /Collecting/ }));
    expect(router.replace).toHaveBeenCalledWith("/questions?status=collecting");
    await user.selectOptions(screen.getByRole("combobox", { name: "Gap" }), "guessed");
    await waitFor(() => expect(seen.at(-1)).toBe("?status=collecting&gap=guessed&sort=callers"));
  });

  it("shows an empty state", async () => {
    server.use(http.get("*/api/questions", () => HttpResponse.json({ ...questionList, results: [], counts: { ...questionList.counts, collecting: 0 } })));
    renderWithProviders(<QuestionsPage />, { route: "/questions" });
    expect(await screen.findByText("Nothing to review")).toBeInTheDocument();
  });

  it("shows an error with a retry", async () => {
    server.use(http.get("*/api/questions", () => HttpResponse.json({ detail: "Boom." }, { status: 500 })));
    renderWithProviders(<QuestionsPage />, { route: "/questions" });
    expect(await screen.findByText("Could not load caller questions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try again|Retry/ })).toBeInTheDocument();
  });
});
