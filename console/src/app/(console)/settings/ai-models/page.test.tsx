import userEvent from "@testing-library/user-event";
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import type { AiModels } from "@/lib/types";
import { me } from "@/test/fixtures";
import { renderWithProviders } from "@/test/render";
import { server } from "@/test/server";
import AiModelsSettingsPage from "./page";

const google = (id: string, available = true) => ({ id, provider: "google", provider_label: "Google", key_env: "GOOGLE_API_KEY", available });

function models(canManage: boolean, keySet = true, auditSelected: string | null = null): AiModels {
  const purpose = (key: string, label: string, def: string, selected: string | null = null) => ({
    key,
    label,
    description: `${label} description`,
    group: "analysis",
    default: google(def, keySet),
    selected,
    effective: selected ?? def,
    models: [google("gemini-3.6-flash", keySet), google("gemini-3.6-pro", keySet)],
  });
  return {
    pipeline: "gemini-live",
    can_manage: canManage,
    keys: [{ env: "GOOGLE_API_KEY", provider: "google", set: keySet }],
    purposes: [
      purpose("audit", "Call audits and fixes", "gemini-3.6-flash", auditSelected),
      purpose("suggest", "Suggest with AI", "gemini-3.6-flash"),
      purpose("sim", "Test chat", "gemini-3.6-flash"),
    ],
  };
}

function serve(canManage: boolean, keySet = true) {
  let audit: string | null = null;
  const patches: unknown[] = [];
  server.use(
    http.get("*/api/ai-models", () => HttpResponse.json(models(canManage, keySet, audit))),
    http.patch("*/api/workspace", async ({ request }) => {
      const body = (await request.json()) as { ai_models: Record<string, string | null> };
      patches.push(body);
      audit = body.ai_models.audit ?? null;
      return HttpResponse.json({ ...me.workspace, ai_models: audit ? { audit } : {} });
    }),
  );
  return { patches };
}

describe("AI models settings", () => {
  it("lets an admin switch the audit model", async () => {
    const { patches } = serve(true);
    const user = userEvent.setup();
    renderWithProviders(<AiModelsSettingsPage />, { route: "/settings/ai-models" });
    const select = await screen.findByRole("combobox", { name: "Call audits and fixes" });
    expect(select).toHaveValue("");
    expect(screen.getByText("Pipeline: gemini-live")).toBeInTheDocument();
    await user.selectOptions(select, "gemini-3.6-pro");
    expect(await screen.findByText("Call audits and fixes: gemini-3.6-pro from the next run.")).toBeInTheDocument();
    expect(patches).toEqual([{ ai_models: { audit: "gemini-3.6-pro" } }]);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Call audits and fixes" })).toHaveValue("gemini-3.6-pro"));
  });

  it("is read-only for editors and viewers", async () => {
    serve(false);
    renderWithProviders(<AiModelsSettingsPage />, { route: "/settings/ai-models" });
    expect(await screen.findByText("Only owners and admins can change this.")).toBeInTheDocument();
    for (const name of ["Call audits and fixes", "Suggest with AI", "Test chat"]) {
      expect(screen.getByRole("combobox", { name })).toBeDisabled();
    }
  });

  it("explains which key to add when no provider key is set", async () => {
    serve(true, false);
    renderWithProviders(<AiModelsSettingsPage />, { route: "/settings/ai-models" });
    expect(await screen.findByRole("heading", { name: "No AI provider keys set" })).toBeInTheDocument();
    expect(screen.getByText("GOOGLE_API_KEY")).toBeInTheDocument();
    expect(screen.getByText("Call audits and fixes, Suggest with AI, Test chat")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("shows models whose key is missing as disabled, with the key they need", async () => {
    server.use(
      http.get("*/api/ai-models", () => {
        const data = models(true);
        data.purposes[0].models.push({ ...google("gemini-x", false), key_env: "OTHER_API_KEY" });
        return HttpResponse.json(data);
      }),
    );
    renderWithProviders(<AiModelsSettingsPage />, { route: "/settings/ai-models" });
    const option = await screen.findByRole("option", { name: "gemini-x (needs OTHER_API_KEY)" });
    expect(option).toBeDisabled();
  });
});
