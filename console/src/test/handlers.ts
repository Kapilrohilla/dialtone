import { BUILTIN_EXPRESSIONS, BUILTIN_HINTS } from "@/lib/tokens";
import { http, HttpResponse } from "msw";
import { agent, agentListItem, callDetail, callPage, dashboard, dispositionList, dispositionListRow, faq, instance, knowledgeDoc, liveCall, me, phoneNumbers, presets, questionAsk, questionDetail, questionList, questionSettings, voices, workflow } from "@/test/fixtures";

// Default happy-path responses. Tests override with server.use(...).
export const handlers = [
  http.get("*/api/auth/csrf", () => HttpResponse.json({ detail: "ok" })),
  http.get("*/api/me", () => HttpResponse.json(me)),
  http.get("*/api/instance/", () => HttpResponse.json(instance)),
  http.get("*/api/dashboard", () => HttpResponse.json(dashboard)),
  http.get("*/api/calls", () => HttpResponse.json(callPage)),
  http.get("*/api/live", () => HttpResponse.json([liveCall])),
  http.get("*/api/calls/:room", () => HttpResponse.json(callDetail)),
  http.get("*/api/calls/:room/feedback", () => HttpResponse.json([])),
  http.get("*/api/calls/:room/audit", () => HttpResponse.json({ status: "none", enabled: false })),
  http.get("*/api/calls/:room/audit/fixes", () => new HttpResponse(null, { status: 204 })),
  http.get("*/api/agents", () => HttpResponse.json([agentListItem])),
  http.get("*/api/agents/:id", () => HttpResponse.json(agent)),
  http.get("*/api/agents/:id/audit-fixes", () => new HttpResponse(null, { status: 204 })),
  http.get("*/api/agents/:id/versions", () => HttpResponse.json([])),
  http.get("*/api/knowledge", () => HttpResponse.json([knowledgeDoc])),
  http.get("*/api/knowledge/faq", () => HttpResponse.json(faq)),
  http.get("*/api/knowledge/:id", () => HttpResponse.json(knowledgeDoc)),
  http.get("*/api/questions", () => HttpResponse.json(questionList)),
  http.get("*/api/questions/summary", () => HttpResponse.json({ needs_review: 2, show_count: true })),
  http.get("*/api/questions/agents", () => HttpResponse.json([{ id: 3, name: "Northwind front desk" }])),
  http.get("*/api/questions/:id", () => HttpResponse.json(questionDetail)),
  http.get("*/api/questions/:id/asks", () => HttpResponse.json({ total: 1, results: [questionAsk] })),
  http.get("*/api/workspace/question-settings", () =>
    HttpResponse.json({ settings: questionSettings, defaults: questionSettings, preview: { needs_review: 2, calls: 312 } }),
  ),
  http.post("*/api/workspace/question-settings/preview", () => HttpResponse.json({ needs_review: 2, calls: 312 })),
  http.get("*/api/workflows", () => HttpResponse.json([workflow])),
  http.get("*/api/workflows/:id", () => HttpResponse.json(workflow)),
  http.get("*/api/workflows/:id/suggestions/current", () => new HttpResponse(null, { status: 204 })),
  http.get("*/api/voices", () => HttpResponse.json({ pipeline: "gemini-live", voices })),
  http.get("*/api/personality-presets", () => HttpResponse.json(presets)),
  http.get("*/api/expressions", () => HttpResponse.json(BUILTIN_EXPRESSIONS.map((name) => ({ name, hint: BUILTIN_HINTS[name], builtin: true })))),
  http.get("*/api/phone-numbers", () => HttpResponse.json(phoneNumbers)),
  http.get("*/api/dispositions", () => HttpResponse.json([dispositionListRow])),
  http.get("*/api/dispositions/:id", () => HttpResponse.json(dispositionList)),
];
