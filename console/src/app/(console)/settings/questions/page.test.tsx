import userEvent from "@testing-library/user-event";
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { me, questionSettings } from "@/test/fixtures";
import { renderWithProviders } from "@/test/render";
import { server } from "@/test/server";
import QuestionSettingsPage from "./page";

describe("caller question settings", () => {
  it("shows the preview and saves a new threshold", async () => {
    let body: unknown;
    server.use(
      http.get("*/api/me", () => HttpResponse.json({ ...me, role: "owner" })),
      http.patch("*/api/workspace/question-settings", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ settings: { ...questionSettings, threshold: 4 }, defaults: questionSettings, preview: { needs_review: 1, calls: 312 } });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<QuestionSettingsPage />, { route: "/settings/questions" });
    expect(await screen.findByText("2 questions would wait for review.")).toBeInTheDocument();
    expect(screen.getByText("Calculated from 312 calls")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("spinbutton", { name: "Threshold" })).toHaveValue(4);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(body).toMatchObject({ threshold: 4, count: "callers", window_days: 30 }));
  });

  it("is read-only for editors", async () => {
    server.use(http.get("*/api/me", () => HttpResponse.json({ ...me, role: "editor" })));
    renderWithProviders(<QuestionSettingsPage />, { route: "/settings/questions" });
    expect(await screen.findByText("Only owners and admins can change this.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save changes" })).not.toBeInTheDocument();
  });
});
