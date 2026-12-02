import userEvent from "@testing-library/user-event";
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { faqDoc, knowledgeDoc, questionDetail } from "@/test/fixtures";
import { setParams } from "@/test/navigation";
import { renderWithProviders, router } from "@/test/render";
import { server } from "@/test/server";
import QuestionReviewPage from "./page";

const open = () => renderWithProviders(<QuestionReviewPage />, { route: "/questions/11?status=needs_review" });

describe("question review", () => {
  beforeEach(() => setParams({ id: "11" }));

  it("shows the facts and every call with its recording and highlighted lines", async () => {
    open();
    expect(await screen.findByRole("heading", { name: "Can I pay the security deposit in cash?" })).toBeInTheDocument();
    expect(screen.getByText("Northwind front desk v12")).toBeInTheDocument();
    expect(screen.getByText("Different callers").nextSibling).toHaveTextContent("11");
    expect(await screen.findByText("Caller ending 43210")).toBeInTheDocument();
    expect(screen.getByText(/Calls where it was asked \(1 of 1 shown\)/)).toBeInTheDocument();
    const audio = screen.getByLabelText("Recording of the call with caller 43210");
    expect(audio).toHaveAttribute("src", "/api/calls/call-43210/recording");
    expect(screen.getByRole("button", { name: "Jump to 1:02" })).toBeInTheDocument();
    const question = screen.getAllByText(/Can I pay the security deposit in cash at pickup\?/)[0].closest("li");
    expect(question).toHaveAttribute("data-highlight", "question");
    expect(screen.getByRole("link", { name: /Open call/ })).toHaveAttribute("href", "/calls?room=call-43210");
    expect(screen.getByText("Card nahi hai, cash chalega deposit ke liye?")).toBeInTheDocument();
    expect(screen.getByText("Needs review, 1 of 2")).toBeInTheDocument();
  });

  it("answers into the FAQ with the draft and moves to the next question", async () => {
    let body: unknown;
    server.use(
      http.post("*/api/questions/11/resolve", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...questionDetail, status: "answered", published_version: null, publish_errors: [] });
      }),
    );
    const user = userEvent.setup();
    open();
    const answer = await screen.findByRole("textbox", { name: "Answer" });
    expect(answer).toHaveValue("You can pay the [amount] security deposit in cash or UPI at pickup.");
    expect(screen.getByText("Suggested")).toBeInTheDocument();
    await user.clear(answer);
    await user.type(answer, "Yes, cash or UPI.");
    await user.click(screen.getByRole("button", { name: "Save answer" }));
    await waitFor(() => expect(body).toMatchObject({ destination: "faq", answer: "Yes, cash or UPI.", category: "Pricing and payment", publish: true, notify_again: true }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/questions/12?status=needs_review"));
  });

  it("asks which FAQ when there are several", async () => {
    let body: { target?: unknown } | undefined;
    server.use(
      http.get("*/api/knowledge", () =>
        HttpResponse.json([faqDoc, { ...faqDoc, id: 41, title: "Delivery FAQ" }, knowledgeDoc]),
      ),
      http.post("*/api/questions/11/resolve", async ({ request }) => {
        body = (await request.json()) as { target?: unknown };
        return HttpResponse.json({ ...questionDetail, status: "answered", published_version: null, publish_errors: [] });
      }),
    );
    const user = userEvent.setup();
    open();
    const pick = await screen.findByRole("combobox", { name: "FAQ" });
    expect(screen.getByRole("button", { name: "Save answer" })).toBeDisabled();
    await user.selectOptions(pick, "Delivery FAQ");
    await user.click(screen.getByRole("button", { name: "Save answer" }));
    await waitFor(() => expect(body?.target).toEqual({ faq_id: 41 }));
  });

  it("rejects with a reason", async () => {
    let body: unknown;
    server.use(
      http.post("*/api/questions/11/reject", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...questionDetail, status: "rejected", rejection: { reason: "No", rejected_by: null, rejected_at: null } });
      }),
    );
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole("button", { name: "Reject" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(screen.getByRole("textbox", { name: "Why?" }), "We don't take cash.");
    await user.click(dialog.querySelector("footer button:last-child") ?? screen.getAllByRole("button", { name: "Reject" }).at(-1)!);
    await waitFor(() => expect(body).toEqual({ reason: "We don't take cash." }));
  });

  it("asks for a draft when there is none", async () => {
    let drafted = false;
    server.use(
      http.get("*/api/questions/11", () => HttpResponse.json({ ...questionDetail, draft: null })),
      http.post("*/api/questions/11/draft-answer", () => {
        drafted = true;
        return HttpResponse.json(questionDetail);
      }),
    );
    open();
    await waitFor(() => expect(drafted).toBe(true));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Answer" })).toHaveValue(questionDetail.draft!.answer));
  });

  it("shows an answered question with Reopen", async () => {
    server.use(
      http.get("*/api/questions/11", () =>
        HttpResponse.json({
          ...questionDetail,
          status: "answered",
          resolution: { destination: "faq", answer: "Yes.", target: {}, notify_again: true, resolved_by: "Priya", resolved_at: "2026-11-30T10:00:00Z", resolved_in_version: { agent: "Desk", number: 13 } },
        }),
      ),
    );
    open();
    expect(await screen.findByText(/Live since Desk v13/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeInTheDocument();
  });

  it("shows an error when the question doesn't load", async () => {
    server.use(http.get("*/api/questions/11", () => HttpResponse.json({ detail: "Not found." }, { status: 404 })));
    open();
    expect(await screen.findByText("This question doesn't exist")).toBeInTheDocument();
  });
});
