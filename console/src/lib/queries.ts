"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui";
import { ApiError, apiFetch, isSignedOut } from "@/lib/api";
import { applyFavicon, applyPalette } from "@/lib/palette";
import type {
  Faq,
  FaqEntry,
  QuestionAsk,
  QuestionDetail,
  QuestionList,
  QuestionSettings,
  QuestionSettingsPayload,
  QuestionStatus,
  ResolveBody,
  ResolveResult,
  AiModels,
  Agent,
  CallFeedback,
  CallFeedbackInput,
  AgentListItem,
  AgentPersonality,
  PersonalityPreset,
  AgentTextSetting,
  AgentVersion,
  AuditFix,
  AuditFixRun,
  CallAudit,
  CallDetail,
  CallPage,
  Dashboard,
  DispositionChangeInput,
  DispositionList,
  DispositionListRow,
  DispositionListUpdate,
  Expression,
  Instance,
  InstanceUpdate,
  KnowledgeDoc,
  KnowledgeKind,
  KnowledgeListItem,
  LiveCall,
  Me,
  Preferences,
  PhoneNumber,
  Revision,
  Role,
  SimResponse,
  WebCallResponse,
  TeamMember,
  VoicesResponse,
  Graph,
  SuggestionSet,
  SuggestKind,
  SuggestScope,
  Workflow,
  WorkflowListItem,
  Workspace,
  WebhookDeliveryDetail,
  WebhookDeliveryFilters,
  WebhookDeliveryPage,
  WebhookDelivery,
  WebhookEndpoint,
  WebhookEndpointInput,
  WebhookEndpointList,
  AttemptStatus,
  CallAttempt,
  OutboundTrunk,
  OutboundTrunkInput,
  PlaceCallInput,
  TrunkTestResult,
} from "@/lib/types";

// Query keys and hooks live here, one commented section per area. Later tasks add their own sections below.

// ---- me ----

export const meKey = ["me"] as const;

export function useMe() {
  return useQuery({ queryKey: meKey, queryFn: () => apiFetch<Me>("/api/me"), staleTime: 60_000 });
}

export type MeUpdate = { name?: string; phone?: string; preferences?: Partial<Preferences> };

export function useUpdateMe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: MeUpdate) => apiFetch<Me>("/api/me", { method: "PATCH", json: body }),
    onSuccess: (me) => qc.setQueryData(meKey, me),
  });
}

/** Account-wide switches (owners and admins). The saved workspace replaces the one inside `me`. */
export function useUpdateWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      body: Partial<
        Pick<Workspace, "dead_air_enabled" | "recording_enabled" | "audit_enabled" | "audit_sample_pct" | "audit_weights" | "audit_instructions" | "audit_fix_auto_apply">
      > & { ai_models?: Record<string, string | null> },
    ) => apiFetch<Workspace>("/api/workspace", { method: "PATCH", json: body }),
    onSuccess: (workspace, body) => {
      qc.setQueryData<Me>(meKey, (me) => (me ? { ...me, workspace } : me));
      if (body.ai_models) void qc.invalidateQueries({ queryKey: aiModelsKey });
    },
  });
}

const aiModelsKey = ["ai-models"];

/** Settings → AI models: each job's .env default, the workspace's choice and the models it may pick. */
export function useAiModels() {
  return useQuery({ queryKey: aiModelsKey, queryFn: () => apiFetch<AiModels>("/api/ai-models") });
}

export function useLogout() {
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  return useMutation({
    mutationFn: () => apiFetch<void>("/api/auth/logout", { method: "POST" }),
    onSuccess: () => {
      qc.clear();
      router.replace("/sign-in");
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not sign out. Check your connection and try again.", "bad"),
  });
}

// ---- instance ----

/** What the console calls itself when the server can't say. */
export const DEFAULT_PROJECT_NAME = "Dialtone";

export const instanceKey = ["instance"] as const;

/** This install's name. Public: the sign-in and set-password screens read it too, so a failure never redirects. */
export function useInstance() {
  return useQuery({
    queryKey: instanceKey,
    queryFn: () => apiFetch<Instance>("/api/instance/", { signInRedirect: false }),
    staleTime: 5 * 60_000,
  });
}

/** The project name to show: the saved one, or "Dialtone" while loading or when the server can't be reached. */
export function useProjectName(): string {
  return useInstance().data?.project_name || DEFAULT_PROJECT_NAME;
}

/** The logo's URL, or null for none (and while loading, so the initials tile shows until it is known). */
export function useLogoUrl(): string | null {
  return useInstance().data?.logo_url ?? null;
}

/** The tab title with `from` swapped for `to`: "Agents - Old" → "Agents - New", "Old" → "New". Any other title becomes `to`. */
export function retitle(title: string, from: string, to: string): string {
  if (title === from) return to;
  const suffix = ` - ${from}`;
  return title.endsWith(suffix) ? title.slice(0, -suffix.length) + ` - ${to}` : to;
}

/** Puts a saved instance in the cache and on the open page: the sidebar, the tab title, the palette and the tab icon. */
function useRememberInstance() {
  const qc = useQueryClient();
  return (saved: Instance) => {
    const before = qc.getQueryData<Instance>(instanceKey);
    qc.setQueryData(instanceKey, saved);
    document.title = retitle(document.title, before?.project_name || DEFAULT_PROJECT_NAME, saved.project_name);
    applyPalette(saved.theme);
    if (before?.logo_url !== saved.logo_url) applyFavicon(saved.logo_url);
  };
}

/** Renames the install and / or picks its theme (superusers only). Field errors stay on the error. */
export function useUpdateInstance() {
  const remember = useRememberInstance();
  return useMutation({
    mutationFn: (body: InstanceUpdate) => apiFetch<Instance>("/api/instance/", { method: "PATCH", json: body }),
    onSuccess: remember,
  });
}

/** Uploads the logo (multipart `file`; PNG, SVG or JPG, square, up to 1 MB). The API's file errors arrive as `fields.file`. */
export function useUploadLogo() {
  const remember = useRememberInstance();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return apiFetch<Instance>("/api/instance/logo", { method: "POST", body: form });
    },
    onSuccess: remember,
  });
}

/** Removes the logo: the sidebar goes back to the initials tile and the tab to favicon.ico. */
export function useRemoveLogo() {
  const remember = useRememberInstance();
  return useMutation({
    mutationFn: () => apiFetch<Instance>("/api/instance/logo", { method: "DELETE" }),
    onSuccess: remember,
  });
}

// ---- live ----

export const liveKey = ["live"] as const;

/** Calls in progress. Pass the poll interval in ms (0 reads the cache without polling). The sidebar polls at 10000
 *  and goes quiet on the Live calls screen, which polls at 2000 on the same key. The sidebar passes
 *  `signInRedirect: false`: its background poll must never navigate away from unsaved edits (the next thing
 *  the user does still goes to sign-in). */
export function useLiveCalls(refetchMs: number, { signInRedirect = true }: { signInRedirect?: boolean } = {}) {
  return useQuery({
    queryKey: liveKey,
    // Every call: the direction filter is applied on screen, so the sidebar count and the list share one poll.
    queryFn: () => apiFetch<LiveCall[]>("/api/live", { signInRedirect }),
    refetchInterval: refetchMs || false,
  });
}

type LiveAnswer = { detail: string };

function useLiveAction(action: "transfer" | "end") {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (room: string) => apiFetch<LiveAnswer>(`/api/live/${encodeURIComponent(room)}/${action}`, { method: "POST" }),
    onSuccess: (answer) => {
      toast.show(answer.detail, "ok");
      return qc.invalidateQueries({ queryKey: liveKey });
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Couldn't reach the call server.", "bad"),
  });
}

/** Hands the caller to the telecalling team. The toast carries the API's words (e.g. "Live transfer isn't set up."). */
export const useTransfer = () => useLiveAction("transfer");

/** Disconnects the caller. */
export const useEndCall = () => useLiveAction("end");

// ---- calls ----

export type CallFilters = {
  q?: string;
  /** A report group. */
  outcome?: string;
  /** A disposition code, or "none" for calls without one. */
  disposition?: string;
  agent?: string;
  /** "inbound" or "outbound". */
  direction?: string;
  mood?: string;
  city?: string;
  from?: string;
  to?: string;
  /** Audit score range, 0–100. */
  score_min?: string;
  score_max?: string;
  page?: number;
};

const FILTER_ORDER = ["q", "direction", "outcome", "disposition", "agent", "mood", "city", "from", "to", "score_min", "score_max", "page"] as const;

/** The filters as a query string (no leading "?"), empty ones left out. Shared by the list, the CSV link and the page URL. */
export function callsQuery(filters: CallFilters): string {
  const params = new URLSearchParams();
  for (const key of FILTER_ORDER) {
    const value = filters[key];
    if (value !== undefined && value !== "" && !(key === "page" && value === 1)) params.set(key, String(value));
  }
  return params.toString();
}

export const callsKey = (filters: CallFilters) => ["calls", callsQuery(filters)] as const;

/** One page of call history. The previous page stays on screen while the next loads. */
export function useCalls(filters: CallFilters, { enabled = true }: { enabled?: boolean } = {}) {
  const query = callsQuery(filters);
  return useQuery({
    queryKey: callsKey(filters),
    queryFn: () => apiFetch<CallPage>(`/api/calls${query ? `?${query}` : ""}`),
    placeholderData: keepPreviousData,
    enabled,
  });
}

const RECORDING_POLL_MS = 5_000;
const RECORDING_POLL_FOR_MS = 120_000;

/** One call. While its recording is still processing it polls every 5 s, for up to 2 minutes after opening. */
export function useCall(room: string | null) {
  const qc = useQueryClient();
  const opened = useRef(Date.now());
  const lastStatus = useRef<string | undefined>(undefined);
  const query = useQuery({
    queryKey: ["call", room],
    queryFn: () => apiFetch<CallDetail>(`/api/calls/${encodeURIComponent(room ?? "")}`),
    enabled: room !== null,
    refetchInterval: (q) =>
      q.state.data?.recording_status === "processing" && Date.now() - opened.current < RECORDING_POLL_FOR_MS ? RECORDING_POLL_MS : false,
  });
  // When processing finishes, the list rows need the new state too.
  const status = query.data?.recording_status;
  useEffect(() => {
    if (lastStatus.current === "processing" && status !== "processing") qc.invalidateQueries({ queryKey: ["calls"] });
    lastStatus.current = status;
  }, [status, qc]);
  return query;
}

const AUDIT_POLL_MS = 3_000;

export const callAuditKey = (room: string | null) => ["call-audit", room] as const;

/** A call's current audit. Polls every 3 s while it is queued or running. */
export function useCallAudit(room: string | null) {
  const qc = useQueryClient();
  const lastStatus = useRef<string | undefined>(undefined);
  const query = useQuery({
    queryKey: callAuditKey(room),
    queryFn: () => apiFetch<CallAudit>(`/api/calls/${encodeURIComponent(room ?? "")}/audit`),
    enabled: room !== null,
    refetchInterval: (q) => (q.state.data?.status === "queued" || q.state.data?.status === "running" ? AUDIT_POLL_MS : false),
  });
  // A finished audit changes the list's Score column.
  const status = query.data?.status;
  useEffect(() => {
    if ((lastStatus.current === "queued" || lastStatus.current === "running") && status !== lastStatus.current) {
      qc.invalidateQueries({ queryKey: ["calls"] });
    }
    lastStatus.current = status;
  }, [status, qc]);
  return query;
}

/** Audit a call now, or re-audit it (editors). */
export function useRunAudit(room: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: () => apiFetch<CallAudit>(`/api/calls/${encodeURIComponent(room)}/audit`, { method: "POST" }),
    onSuccess: (audit) => qc.setQueryData(callAuditKey(room), audit),
    onError: (e) => {
      toast.show(e instanceof ApiError ? e.detail : "Could not start the audit.", "bad");
      qc.invalidateQueries({ queryKey: callAuditKey(room) });
    },
  });
}

/** Marks a call for a call back; it then shows on the dashboard under "Needs a person". Marking twice is harmless. */
export function useMarkNeedsPerson() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (room: string) => apiFetch<unknown>(`/api/calls/${encodeURIComponent(room)}/needs-person`, { method: "POST", json: { needs_person: true } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: dashboardKey }),
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not mark this call.", "bad"),
  });
}

export const callFeedbackKey = (room: string | null) => ["call-feedback", room] as const;

/** Everyone's ratings of a call, yours first. */
export function useCallFeedback(room: string | null) {
  return useQuery({
    queryKey: callFeedbackKey(room),
    queryFn: () => apiFetch<CallFeedback[]>(`/api/calls/${encodeURIComponent(room ?? "")}/feedback`),
    enabled: room != null,
  });
}

/** Saves your rating of a call (replaces an earlier one). */
export function useSaveCallFeedback(room: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CallFeedbackInput) =>
      apiFetch<CallFeedback>(`/api/calls/${encodeURIComponent(room)}/feedback`, { method: "PUT", json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: callFeedbackKey(room) }),
  });
}

/** Sets a call's disposition by hand (editors). Answers with the updated call; the list rows show it too.
 *  Field errors (`code`, `fields.<key>`) stay on the error for the dialog. */
export function useChangeCallDisposition(room: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: DispositionChangeInput) =>
      apiFetch<CallDetail>(`/api/calls/${encodeURIComponent(room)}/disposition`, { method: "POST", json: body }),
    onSuccess: (call) => {
      qc.setQueryData(["call", room], call);
      return Promise.all([qc.invalidateQueries({ queryKey: ["calls"] }), qc.invalidateQueries({ queryKey: ["call", room] })]);
    },
  });
}

// ---- dashboard ----

export const dashboardKey = ["dashboard"] as const;

export function useDashboard() {
  return useQuery({ queryKey: dashboardKey, queryFn: () => apiFetch<Dashboard>("/api/dashboard") });
}

/** Marks a call back request handled (or, with `handled: false`, puts it back). The row leaves the list at once. */
export function useMarkHandled() {
  const qc = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: ({ room, handled }: { room: string; handled: boolean }) =>
      apiFetch<unknown>(`/api/calls/${encodeURIComponent(room)}/needs-person`, { method: "POST", json: { handled } }),
    onMutate: async ({ room, handled }) => {
      if (!handled) return {};
      await qc.cancelQueries({ queryKey: dashboardKey });
      const previous = qc.getQueryData<Dashboard>(dashboardKey);
      if (previous) qc.setQueryData<Dashboard>(dashboardKey, { ...previous, needs_person: previous.needs_person.filter((n) => n.room !== room) });
      return { previous };
    },
    onSuccess: (_d, { room, handled }) => {
      if (handled) toast.show("Marked as handled.", "ok", { label: "Undo", onClick: () => mutation.mutate({ room, handled: false }) });
    },
    onError: (e, { handled }, ctx) => {
      if (ctx?.previous) qc.setQueryData(dashboardKey, ctx.previous);
      toast.show(e instanceof ApiError ? e.detail : handled ? "Could not mark as handled." : "Could not undo.", "bad");
    },
    onSettled: () => qc.invalidateQueries({ queryKey: dashboardKey }),
  });
  return mutation;
}

// ---- agents ----

export const agentsKey = ["agents"] as const;
export const agentKey = (id: number) => ["agent", id] as const;
export const expressionsKey = ["expressions"] as const;
export const voicesKey = ["voices"] as const;

/** Every agent in the workspace, archived ones included. Screens filter on `status`. */
export function useAgents() {
  return useQuery({ queryKey: agentsKey, queryFn: () => apiFetch<AgentListItem[]>("/api/agents") });
}

export function useAgent(id: number) {
  return useQuery({ queryKey: agentKey(id), queryFn: () => apiFetch<Agent>(`/api/agents/${id}`) });
}

/** Every agent's "older version" flag (list and each open agent), after a change to something agents use. */
function invalidateOutdatedFlags(qc: ReturnType<typeof useQueryClient>) {
  return Promise.all([qc.invalidateQueries({ queryKey: agentsKey }), qc.invalidateQueries({ queryKey: ["agent"] })]);
}

function useInvalidateAgents() {
  const qc = useQueryClient();
  return (id?: number) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: agentsKey }),
      id === undefined ? undefined : qc.invalidateQueries({ queryKey: agentKey(id) }),
      id === undefined ? undefined : qc.invalidateQueries({ queryKey: agentVersionsKey(id) }),
      qc.invalidateQueries({ queryKey: dashboardKey }),
      // A list's "Used by" follows the agents.
      qc.invalidateQueries({ queryKey: dispositionListsKey }),
    ]);
}

export function useCreateAgent() {
  const invalidate = useInvalidateAgents();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: { name: string }) => apiFetch<Agent>("/api/agents", { method: "POST", json: body }),
    onSuccess: (agent) => invalidate(agent.id),
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not create the agent.", "bad"),
  });
}

export type AgentUpdate = Partial<
  Pick<Agent, "name" | "description" | "language" | "persona_name" | "voice_id" | "script" | "custom_expressions" | "knowledge" | "workflow" | "disposition_list" | "phone_number">
> & {
  /** Deep-merged over the saved personality by the server; {preset} alone applies that preset's values. */
  personality?: Partial<Omit<AgentPersonality, "traits" | "resolved_gender">> & { traits?: Partial<AgentPersonality["traits"]> };
  /** Deep-merged over the saved settings by the server, so send only what changed. */
  settings?: { mood_adaptation?: boolean; dead_air?: Partial<Agent["settings"]["dead_air"]> } & Partial<Pick<Agent["settings"], AgentTextSetting>>;
};

/** PATCH only the fields that changed. `signInRedirect: false` leaves a signed-out error to the screen
 *  (the script editor keeps the unsaved text on the page). */
export function useUpdateAgent(id: number, { signInRedirect = true }: { signInRedirect?: boolean } = {}) {
  const qc = useQueryClient();
  const invalidate = useInvalidateAgents();
  return useMutation({
    mutationFn: (body: AgentUpdate) => apiFetch<Agent>(`/api/agents/${id}`, { method: "PATCH", json: body, signInRedirect }),
    onSuccess: (agent) => {
      qc.setQueryData(agentKey(id), agent);
      return invalidate(id);
    },
  });
}

/** Publish errors arrive as `{"errors": [...]}`; read them from `error.fields.errors`. */
export function usePublish() {
  const invalidate = useInvalidateAgents();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<{ version: number }>(`/api/agents/${id}/publish`, { method: "POST" }),
    onSuccess: (_d, id) => {
      toast.show("Published. It will answer the next call.", "ok");
      return invalidate(id);
    },
  });
}

function useAgentAction(action: "unpublish" | "archive" | "restore", done: string, failed: string) {
  const invalidate = useInvalidateAgents();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<Agent>(`/api/agents/${id}/${action}`, { method: "POST" }),
    onSuccess: (_d, id) => {
      toast.show(done, "ok");
      return invalidate(id);
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : failed, "bad"),
  });
}

export const useUnpublish = () => useAgentAction("unpublish", "Unpublished. Callers hear the built-in script.", "Could not unpublish.");
export const useArchive = () => useAgentAction("archive", "Archived.", "Could not archive.");
export const useRestore = () => useAgentAction("restore", "Restored as a draft.", "Could not restore.");

export function useDuplicate() {
  const invalidate = useInvalidateAgents();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<Agent>(`/api/agents/${id}/duplicate`, { method: "POST" }),
    onSuccess: (copy) => {
      toast.show(`Duplicated as ${copy.name}.`, "ok");
      return invalidate(copy.id);
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not duplicate.", "bad"),
  });
}

export function useExpressions() {
  return useQuery({ queryKey: expressionsKey, queryFn: () => apiFetch<Expression[]>("/api/expressions"), staleTime: 300_000 });
}

export function useVoices() {
  return useQuery({ queryKey: voicesKey, queryFn: () => apiFetch<VoicesResponse>("/api/voices"), staleTime: 300_000 });
}

export const personalityPresetsKey = ["personality-presets"] as const;

/** The personality presets; static, shipped with the server. */
export function usePersonalityPresets() {
  return useQuery({
    queryKey: personalityPresetsKey,
    queryFn: () => apiFetch<PersonalityPreset[]>("/api/personality-presets"),
    staleTime: Infinity,
  });
}

// ---- knowledge ----

export const knowledgeListKey = ["knowledge"] as const;

export function useKnowledgeList() {
  return useQuery({ queryKey: knowledgeListKey, queryFn: () => apiFetch<KnowledgeListItem[]>("/api/knowledge") });
}

export const knowledgeDocKey = (id: number) => ["knowledge", "doc", id] as const;
const revisionsKey = (id: number) => ["knowledge", "doc", id, "revisions"] as const;

export function useKnowledgeDoc(id: number | undefined) {
  return useQuery({
    queryKey: knowledgeDocKey(id ?? 0),
    queryFn: () => apiFetch<KnowledgeDoc>(`/api/knowledge/${id}`),
    enabled: id !== undefined,
  });
}

/** A document as the knowledge list shows it: everything but its text. */
export function toListItem({ id, kind, title, updated_at, current_revision, used_by, agents, size, edited_by }: KnowledgeDoc): KnowledgeListItem {
  return { id, kind, title, updated_at, current_revision, used_by, agents, size, edited_by };
}

/** A document the server just returned: cached, and added to the list so it can be selected before the list refetches. */
function useRememberDoc() {
  const qc = useQueryClient();
  return (doc: KnowledgeDoc) => {
    qc.setQueryData(knowledgeDocKey(doc.id), doc);
    const item = toListItem(doc);
    qc.setQueryData<KnowledgeListItem[]>(knowledgeListKey, (list) =>
      list ? (list.some((d) => d.id === doc.id) ? list.map((d) => (d.id === doc.id ? item : d)) : [...list, item]) : list,
    );
    return qc.invalidateQueries({ queryKey: knowledgeListKey, exact: true });
  };
}

/** A document (`title` required) or, with kind "faq", an empty FAQ (the server names it "FAQ", "FAQ 2"…). */
export function useCreateDoc() {
  const remember = useRememberDoc();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: { kind?: KnowledgeKind; title?: string; body_md?: string }) => apiFetch<KnowledgeDoc>("/api/knowledge", { method: "POST", json: body }),
    onSuccess: remember,
    onError: (e, body) => toast.show(e instanceof ApiError ? e.detail : `Could not create the ${body.kind === "faq" ? "FAQ" : "document"}.`, "bad"),
  });
}

/** Set which agents quote a document or FAQ. Agents hear the change once they are published again. */
export function useLinkAgents(id: number) {
  const qc = useQueryClient();
  const remember = useRememberDoc();
  const toast = useToast();
  return useMutation({
    mutationFn: (agents: number[]) => apiFetch<KnowledgeDoc>(`/api/knowledge/${id}/agents`, { method: "PUT", json: { agents } }),
    onSuccess: (doc) => {
      void invalidateOutdatedFlags(qc);
      void qc.invalidateQueries({ queryKey: ["knowledge", "faq", id] });
      return remember(doc);
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not change the agents.", "bad"),
  });
}

/** Multipart upload of one .md file (field `file`); the API's file errors (wrong type, too large, not UTF-8) are toasted. */
export function useUploadDoc() {
  const remember = useRememberDoc();
  const toast = useToast();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return apiFetch<KnowledgeDoc>("/api/knowledge/upload", { method: "POST", body: form });
    },
    onSuccess: remember,
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not upload the file.", "bad"),
  });
}

export type DocUpdate = { title?: string; body_md?: string };

/** PATCH only what changed. Saving is deliberate on this screen, so the toast says what happens next. */
/** `onSaved` runs with the saved document in the same tick the cache is updated. */
export function useSaveDoc(id: number, onSaved?: (doc: KnowledgeDoc, sent: DocUpdate) => void) {
  const qc = useQueryClient();
  const remember = useRememberDoc();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: DocUpdate) => apiFetch<KnowledgeDoc>(`/api/knowledge/${id}`, { method: "PATCH", json: body, signInRedirect: false }),
    onSuccess: (doc, sent) => {
      toast.show(doc.used_by > 0 ? "Saved. Agents using this document need republishing before callers hear the change." : "Saved.", "ok");
      onSaved?.(doc, sent);
      qc.invalidateQueries({ queryKey: revisionsKey(id) });
      void invalidateOutdatedFlags(qc);
      return remember(doc);
    },
    onError: (e) =>
      toast.show(isSignedOut(e) ? "You were signed out. Sign in again in another tab, then save." : e instanceof ApiError ? e.detail : "Could not save.", "bad"),
  });
}

/** DELETE a document. It leaves every agent that linked it (published ones keep quoting it until they are
 *  published again); the server refuses while a workflow step answers from it, and that reason is toasted. */
export function useDeleteDoc() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<void>(`/api/knowledge/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => {
      qc.setQueryData<KnowledgeListItem[]>(knowledgeListKey, (list) => list?.filter((d) => d.id !== id));
      qc.removeQueries({ queryKey: knowledgeDocKey(id) });
      toast.show("Deleted.", "ok");
      void invalidateOutdatedFlags(qc);
      return qc.invalidateQueries({ queryKey: knowledgeListKey, exact: true });
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not delete the document.", "bad"),
  });
}

/** Newest first. */
export function useRevisions(id: number | undefined) {
  return useQuery({
    queryKey: revisionsKey(id ?? 0),
    queryFn: async () => (await apiFetch<Revision[]>(`/api/knowledge/${id}/revisions`)).sort((a, b) => b.number - a.number),
    enabled: id !== undefined,
  });
}

export function useRevision(id: number | undefined, n: number | null) {
  return useQuery({
    queryKey: [...revisionsKey(id ?? 0), n],
    queryFn: () => apiFetch<Revision>(`/api/knowledge/${id}/revisions/${n}`),
    enabled: id !== undefined && n !== null,
  });
}

// ---- workflows ----

export const workflowsKey = ["workflows"] as const;

export function useWorkflows() {
  return useQuery({ queryKey: workflowsKey, queryFn: () => apiFetch<WorkflowListItem[]>("/api/workflows") });
}

export const workflowKey = (id: number) => ["workflow", id] as const;

export function useWorkflow(id: number, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: workflowKey(id), queryFn: () => apiFetch<Workflow>(`/api/workflows/${id}`), enabled });
}

/** The graph a new workflow starts with: one start step. */
export const NEW_WORKFLOW_GRAPH: Graph = {
  steps: [{ id: "start", type: "start", name: "Greeting", prompt: "", position: { x: 0, y: 0 } }],
  paths: [],
};

/** POST creates an empty workflow, then its first revision is saved with the start step. */
export function useCreateWorkflow() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: async (body: { name: string }) => {
      const created = await apiFetch<Workflow>("/api/workflows", { method: "POST", json: body });
      try {
        return await apiFetch<Workflow>(`/api/workflows/${created.id}`, { method: "PATCH", json: { graph: NEW_WORKFLOW_GRAPH } });
      } catch {
        // The workflow exists without its start step: open it anyway (Add step works there) rather than hide it.
        toast.show("Created, but the start step could not be added. Add a step to begin.", "bad");
        return created;
      }
    },
    onSuccess: (wf) => {
      qc.setQueryData(workflowKey(wf.id), wf);
      return qc.invalidateQueries({ queryKey: workflowsKey });
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not create the workflow.", "bad"),
  });
}

export type WorkflowUpdate = {
  name?: string;
  graph?: Graph;
  dead_air_enabled?: boolean;
  /** "Suggest with AI" items accepted into this graph; they are marked accepted with the save. */
  accepted_suggestions?: number[];
};

/** PATCH the name or the whole graph. A saved graph is toasted with what happens next; `errors` in the answer
 *  are the server's checks of the saved graph. Signed out keeps the draft on the page. `onSaved` runs with the
 *  saved workflow in the same tick the cache is updated. */
export function useSaveWorkflow(id: number, onSaved?: (wf: Workflow, sent: WorkflowUpdate) => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: WorkflowUpdate) =>
      apiFetch<Workflow>(`/api/workflows/${id}`, { method: "PATCH", json: body, signInRedirect: false }),
    onSuccess: async (wf, sent) => {
      onSaved?.(wf, sent);
      qc.setQueryData(workflowKey(id), wf);
      // Saved graphs re-check the draft suggestions (accepted, out of date).
      if (sent.graph) qc.invalidateQueries({ queryKey: suggestionsKey(id) });
      qc.invalidateQueries({ queryKey: workflowsKey });
      // A rename changes nothing callers hear; the graph and the dead-air switch are published with agents.
      if (!sent.graph && sent.dead_air_enabled === undefined) return;
      // Agents using it are now outdated; read the fresh list below to word the toast.
      await invalidateOutdatedFlags(qc);
      const agents = await qc
        .ensureQueryData({ queryKey: agentsKey, queryFn: () => apiFetch<AgentListItem[]>("/api/agents") })
        .catch(() => undefined);
      const used = agents?.some((a) => a.workflow === id && a.status !== "archived");
      toast.show(used ? "Saved. Agents using this workflow need republishing before callers hear the change." : "Saved.", "ok");
    },
    onError: (e) =>
      toast.show(isSignedOut(e) ? "You were signed out. Sign in again in another tab, then save." : e instanceof ApiError ? e.detail : "Could not save.", "bad"),
  });
}

// ---- suggest with AI ----

export const suggestionsKey = (workflowId: number) => ["workflow", workflowId, "suggestions"] as const;

/** Checked again every 1.5 s while a run is going. */
export const SUGGEST_POLL_MS = 1500;

/** The workflow's open "Suggest with AI" draft, or null when there is none. Polls while the run is going. */
export function useCurrentSuggestions(workflowId: number) {
  return useQuery({
    queryKey: suggestionsKey(workflowId),
    queryFn: async () => (await apiFetch<SuggestionSet | undefined>(`/api/workflows/${workflowId}/suggestions/current`)) ?? null,
    refetchInterval: (q) => (q.state.data?.status === "running" ? SUGGEST_POLL_MS : false),
  });
}

export type StartSuggestions = { scope: SuggestScope; step_id?: string; kinds: SuggestKind[] };

/** Starts a run. A 429 ("Daily limit reached") comes back as the ApiError; the caller shows it in the panel. */
export function useStartSuggestions(workflowId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StartSuggestions) =>
      apiFetch<SuggestionSet>(`/api/workflows/${workflowId}/suggestions`, { method: "POST", json: body }),
    onSuccess: (set) => qc.setQueryData(suggestionsKey(workflowId), set),
  });
}

export type SuggestionPatch = { id: number; edited_payload?: unknown; status?: "pending" | "dismissed" };

/** Saves an edit to the draft, or dismisses / restores an item. Field errors come back as the ApiError's fields. */
export function usePatchSuggestion(workflowId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: SuggestionPatch) =>
      apiFetch<SuggestionSet>(`/api/workflows/${workflowId}/suggestions/${id}`, { method: "PATCH", json: body }),
    onSuccess: (set) => qc.setQueryData(suggestionsKey(workflowId), set),
  });
}

/** "Discard all" / "Discard draft": dismisses every pending item and closes the draft. */
export function useCloseSuggestions(workflowId: number) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (setId: number) => apiFetch<void>(`/api/workflows/${workflowId}/suggestions/${setId}/close`, { method: "POST" }),
    onSuccess: () => qc.setQueryData(suggestionsKey(workflowId), null),
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not discard the suggestions.", "bad"),
  });
}

// ---- audit fixes ----

export const callFixesKey = (room: string) => ["audit-fixes", "call", room] as const;
export const agentFixesKey = (agentId: number) => ["audit-fixes", "agent", agentId] as const;
export const agentVersionsKey = (agentId: number) => ["agent-versions", agentId] as const;

/** Checked again every 2 s while fixes are being made. */
export const AUDIT_FIX_POLL_MS = 2000;

/** A run, or null when there is none (204). Polls while it is running; when it finishes having applied fixes on
 *  its own, the drafts they changed are read again. */
function useFixRun(key: readonly unknown[], path: string, enabled: boolean) {
  const qc = useQueryClient();
  const lastStatus = useRef<string | undefined>(undefined);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => (await apiFetch<AuditFixRun | undefined>(path)) ?? null,
    enabled,
    refetchInterval: (q) => (q.state.data?.status === "running" ? AUDIT_FIX_POLL_MS : false),
  });
  const run = query.data;
  useEffect(() => {
    if (lastStatus.current === "running" && run && run.status !== "running" && run.auto_applied > 0) void invalidateFixTargets(qc, run);
    lastStatus.current = run?.status;
  }, [run, qc]);
  return query;
}

/** What accepting a fix may change: the agent (and every agent's "older version" flag), its versions, the workflow,
 *  and the knowledge list (a knowledge fix adds a document). */
function invalidateFixTargets(qc: ReturnType<typeof useQueryClient>, run: AuditFixRun) {
  return Promise.all([
    invalidateOutdatedFlags(qc),
    qc.invalidateQueries({ queryKey: agentVersionsKey(run.agent.id) }),
    run.workflow ? qc.invalidateQueries({ queryKey: workflowKey(run.workflow.id), exact: true }) : undefined,
    run.workflow ? qc.invalidateQueries({ queryKey: suggestionsKey(run.workflow.id) }) : undefined,
    qc.invalidateQueries({ queryKey: workflowsKey }),
    qc.invalidateQueries({ queryKey: knowledgeListKey, exact: true }),
  ]);
}

/** The call's latest "Suggest fixes" run, or null. */
export const useCallFixes = (room: string, { enabled = true }: { enabled?: boolean } = {}) =>
  useFixRun(callFixesKey(room), `/api/calls/${encodeURIComponent(room)}/audit/fixes`, enabled);

/** The agent's latest run over its recent calls, or null. */
export const useAgentFixes = (agentId: number) => useFixRun(agentFixesKey(agentId), `/api/agents/${agentId}/audit-fixes`, true);

/** "Suggest fixes" for one call. 409 (not ready, nothing to fix, older version) and 429 come back as the ApiError. */
export function useSuggestCallFixes(room: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<AuditFixRun>(`/api/calls/${encodeURIComponent(room)}/audit/fixes`, { method: "POST" }),
    onSuccess: (run) => qc.setQueryData(callFixesKey(room), run),
  });
}

export type StartAgentFixes = { by?: "version" | "workflow_revision"; limit?: number };

/** "Suggest fixes from recent calls". Errors come back as the ApiError. */
export function useSuggestAgentFixes(agentId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: StartAgentFixes) => apiFetch<AuditFixRun>(`/api/agents/${agentId}/audit-fixes`, { method: "POST", json: body }),
    onSuccess: (run) => qc.setQueryData(agentFixesKey(agentId), run),
  });
}

export type AuditFixPatch = { fix: AuditFix; edited_payload?: object | null; status?: "pending" | "dismissed" };

const fixPath = (run: AuditFixRun, fix: AuditFix) => `/api/audit-fixes/${run.id}/${fix.target}/${fix.id}`;

/** Saves an edit (null puts the AI's version back) or dismisses / restores a fix. Field errors come back as the
 *  ApiError's fields. `key` is the cached run's query key. */
export function usePatchAuditFix(run: AuditFixRun, key: readonly unknown[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ fix, ...body }: AuditFixPatch) => apiFetch<AuditFixRun>(fixPath(run, fix), { method: "PATCH", json: body }),
    onSuccess: (next) => qc.setQueryData(key, next),
  });
}

/** Accepts a fix into the draft (a new workflow revision, or the agent), then reads again what it changed. */
export function useAcceptAuditFix(run: AuditFixRun, key: readonly unknown[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fix: AuditFix) => apiFetch<AuditFixRun>(`${fixPath(run, fix)}/accept`, { method: "POST" }),
    onSuccess: async (next) => {
      qc.setQueryData(key, next);
      await invalidateFixTargets(qc, next);
    },
  });
}

/** Published versions, newest first, with the audit fixes each brought and its scores against the one before. */
export function useAgentVersions(agentId: number) {
  return useQuery({ queryKey: agentVersionsKey(agentId), queryFn: () => apiFetch<AgentVersion[]>(`/api/agents/${agentId}/versions`) });
}

// ---- sim ----

export type SimMessage = { role: "caller" | "agent"; text: string };
export type SimRequest = { messages: SimMessage[]; state: Record<string, unknown> | null };

/** One turn of the text simulator ("Test chat", for an agent's draft or a workflow). Nothing is saved. */
export function useSimulate(kind: "agent" | "workflow", id: number) {
  const path = `/api/${kind === "agent" ? "agents" : "workflows"}/${id}/simulate`;
  return useMutation({ mutationFn: (body: SimRequest) => apiFetch<SimResponse>(path, { method: "POST", json: body }) });
}

/** A LiveKit token for a voice test of the agent's draft in the browser (no phone call). */
export function useWebCall() {
  return useMutation({
    mutationFn: (agentId: number) => apiFetch<WebCallResponse>(`/api/agents/${agentId}/web-call`, { method: "POST" }),
  });
}

// ---- team ----

export const teamKey = ["team"] as const;

export function useTeam() {
  return useQuery({ queryKey: teamKey, queryFn: () => apiFetch<TeamMember[]>("/api/team") });
}

export type Invite = { email: string; name: string; role: Role };

/** Adds a member and returns their one-time set-password link as a path. Field errors (e.g. email) stay on the error for the dialog. */
export function useInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Invite) => apiFetch<{ set_password_url: string }>("/api/team", { method: "POST", json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: teamKey }),
  });
}

/** Changes a member's role. The toast carries the API's words (e.g. "Only an owner can do that."). */
export function useSetRole() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, role }: { id: number; role: Role }) => apiFetch<TeamMember>(`/api/team/${id}`, { method: "PATCH", json: { role } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: teamKey }),
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not change the role.", "bad"),
  });
}

// ---- numbers ----

export const phoneNumbersKey = ["phone-numbers"] as const;
export const outboundTrunksKey = ["outbound-trunks"] as const;

export function usePhoneNumbers() {
  return useQuery({ queryKey: phoneNumbersKey, queryFn: () => apiFetch<PhoneNumber[]>("/api/phone-numbers") });
}

// ---- outbound calls (KAP-49) ----

/** The workspace's outbound numbers (any member may read; owners and admins change them). */
export function useOutboundTrunks({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: outboundTrunksKey, queryFn: () => apiFetch<OutboundTrunk[]>("/api/outbound-trunks"), enabled });
}

function useTrunkInvalidate() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: outboundTrunksKey }), qc.invalidateQueries({ queryKey: phoneNumbersKey })]);
}

/** Adds (no id) or changes an outbound trunk. Field errors stay on the error for the slide-over. */
export function useSaveTrunk() {
  const invalidate = useTrunkInvalidate();
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<OutboundTrunkInput> & { id?: number }) =>
      apiFetch<OutboundTrunk>(id ? `/api/outbound-trunks/${id}` : "/api/outbound-trunks", { method: id ? "PATCH" : "POST", json: body }),
    onSuccess: invalidate,
  });
}

export function useDeleteTrunk() {
  const invalidate = useTrunkInvalidate();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<unknown>(`/api/outbound-trunks/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.show("Outbound calling turned off for this number.", "ok");
      return invalidate();
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not remove the trunk.", "bad"),
  });
}

/** Rings a number through the trunk, with no agent, to check the carrier accepts our calls. */
export function useTestTrunk() {
  const invalidate = useTrunkInvalidate();
  return useMutation({
    mutationFn: ({ id, phone }: { id: number; phone: string }) =>
      apiFetch<TrunkTestResult>(`/api/outbound-trunks/${id}/test-call`, { method: "POST", json: { phone } }),
    onSuccess: invalidate,
  });
}

/** Has the published agent call a number. Errors (validation, not published, outside hours) stay on the error. */
export function usePlaceCall() {
  return useMutation({ mutationFn: (body: PlaceCallInput) => apiFetch<CallAttempt>("/api/calls/outbound", { method: "POST", json: body }) });
}

const ATTEMPT_POLL_MS = 1_500;
const FINAL_ATTEMPT: AttemptStatus[] = ["completed", "busy", "no_answer", "failed", "canceled"];
export const isFinalAttempt = (status: AttemptStatus) => FINAL_ATTEMPT.includes(status);

/** A placed call, polled until it ends. */
export function useCallAttempt(id: number | null) {
  return useQuery({
    queryKey: ["call-attempt", id],
    queryFn: () => apiFetch<CallAttempt>(`/api/calls/outbound/${id}`, { signInRedirect: false }),
    enabled: id !== null,
    refetchInterval: (q) => (q.state.data && isFinalAttempt(q.state.data.status) ? false : ATTEMPT_POLL_MS),
  });
}

export function useHangUp() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<CallAttempt>(`/api/calls/outbound/${id}/hang-up`, { method: "POST" }),
    onSuccess: (attempt) => qc.setQueryData(["call-attempt", attempt.id], attempt),
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Couldn't reach the call server.", "bad"),
  });
}

// ---- integrations ----

/** Tells us which tool a workspace wants next. Any member may ask. */
export function useRequestIntegration() {
  return useMutation({ mutationFn: (body: { tool: string; note: string }) => apiFetch<unknown>("/api/integrations/requests", { method: "POST", json: body }) });
}

// ---- webhooks (Integrations → Webhooks) ----

export const webhookEndpointsKey = ["webhooks", "endpoints"] as const;
export const webhookDeliveriesKey = ["webhooks", "deliveries"] as const;

/** The registry; any member may read it (the secrets only for owners and admins). */
export function useWebhookEndpoints() {
  return useQuery({ queryKey: webhookEndpointsKey, queryFn: () => apiFetch<WebhookEndpointList>("/api/webhooks/endpoints") });
}

/** An endpoint the server just returned replaces the cached one (or joins the list). */
function useRememberEndpoint() {
  const qc = useQueryClient();
  return (ep: WebhookEndpoint) => {
    qc.setQueryData<WebhookEndpointList>(webhookEndpointsKey, (list) => {
      if (!list) return list;
      const known = list.endpoints.some((e) => e.id === ep.id);
      return { ...list, endpoints: known ? list.endpoints.map((e) => (e.id === ep.id ? ep : e)) : [...list.endpoints, ep] };
    });
  };
}

/** Field errors (`url`, `events`) stay on the error for the form to show. */
export function useCreateWebhookEndpoint() {
  const remember = useRememberEndpoint();
  return useMutation({
    mutationFn: (body: WebhookEndpointInput) => apiFetch<WebhookEndpoint>("/api/webhooks/endpoints", { method: "POST", json: body }),
    onSuccess: remember,
  });
}

export function useUpdateWebhookEndpoint() {
  const remember = useRememberEndpoint();
  return useMutation({
    mutationFn: ({ id, ...body }: WebhookEndpointInput & { id: number }) =>
      apiFetch<WebhookEndpoint>(`/api/webhooks/endpoints/${id}`, { method: "PATCH", json: body }),
    onSuccess: remember,
  });
}

export function useDeleteWebhookEndpoint() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<void>(`/api/webhooks/endpoints/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => {
      qc.setQueryData<WebhookEndpointList>(webhookEndpointsKey, (list) => (list ? { ...list, endpoints: list.endpoints.filter((e) => e.id !== id) } : list));
      void qc.invalidateQueries({ queryKey: webhookDeliveriesKey });
      toast.show("Endpoint deleted.", "ok");
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not delete the endpoint.", "bad"),
  });
}

export function useRotateWebhookSecret() {
  const remember = useRememberEndpoint();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<WebhookEndpoint>(`/api/webhooks/endpoints/${id}/rotate-secret`, { method: "POST" }),
    onSuccess: (ep) => {
      remember(ep);
      toast.show("New signing secret made. Update your receiver; the old one stops working now.", "ok");
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not rotate the secret.", "bad"),
  });
}

/** Refresh the log and the registry a moment after sending, when the first attempt has usually finished. */
function useRefreshAfterSend() {
  const qc = useQueryClient();
  return () => {
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: webhookDeliveriesKey });
      void qc.invalidateQueries({ queryKey: webhookEndpointsKey });
    };
    refresh();
    setTimeout(refresh, 2500);
  };
}

export function useSendWebhookTest() {
  const refresh = useRefreshAfterSend();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<WebhookDelivery>(`/api/webhooks/endpoints/${id}/test`, { method: "POST" }),
    onSuccess: () => {
      toast.show("Test event sent. See it in Delivery logs.", "ok");
      refresh();
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not send the test event.", "bad"),
  });
}

export function useResendWebhookDelivery() {
  const refresh = useRefreshAfterSend();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<WebhookDelivery>(`/api/webhooks/deliveries/${id}/resend`, { method: "POST" }),
    onSuccess: () => {
      toast.show("Sent again as a new delivery.", "ok");
      refresh();
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not resend.", "bad"),
  });
}

function deliveryQuery(f: WebhookDeliveryFilters): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== "" && !(k === "page" && v === 1)) q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** The delivery log (owners and admins), newest first, 25 a page. Polls while something is still being sent. */
export function useWebhookDeliveries(f: WebhookDeliveryFilters, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: [...webhookDeliveriesKey, f],
    queryFn: () => apiFetch<WebhookDeliveryPage>(`/api/webhooks/deliveries${deliveryQuery(f)}`),
    placeholderData: keepPreviousData,
    enabled,
    refetchInterval: (q) => (q.state.data?.results.some((d) => d.status === "pending" || d.status === "retrying") ? 5000 : false),
  });
}

export function useWebhookDelivery(id: number | null) {
  return useQuery({
    queryKey: [...webhookDeliveriesKey, "detail", id],
    queryFn: () => apiFetch<WebhookDeliveryDetail>(`/api/webhooks/deliveries/${id}`),
    enabled: id !== null,
    refetchInterval: (q) => (q.state.data && (q.state.data.status === "pending" || q.state.data.status === "retrying") ? 5000 : false),
  });
}

// ---- password ----

/** Field errors arrive on current_password and new_password. */
export function useChangePassword() {
  return useMutation({ mutationFn: (body: { current_password: string; new_password: string }) => apiFetch<void>("/api/me/password", { method: "POST", json: body }) });
}

// ---- dispositions ----

export const dispositionListsKey = ["dispositions"] as const;
export const dispositionListKey = (id: number) => ["dispositions", id] as const;

/** Every disposition list in the workspace, by name. */
export function useDispositionLists() {
  return useQuery({ queryKey: dispositionListsKey, queryFn: () => apiFetch<DispositionListRow[]>("/api/dispositions") });
}

export function useDispositionList(id: number) {
  return useQuery({ queryKey: dispositionListKey(id), queryFn: () => apiFetch<DispositionList>(`/api/dispositions/${id}`) });
}

/** What "New list" starts with: one fallback disposition, so the list is valid from the start. */
export const NEW_DISPOSITION_LIST: DispositionListUpdate = {
  name: "New list",
  items: [{ code: "UNRESOLVED", name: "No clear outcome", description: "Use when the outcome is unclear. Don't guess.", group: "Dropped", fields: [] }],
  fallback_code: "UNRESOLVED",
};

/** A list the server just returned: cached, and the lists refetched. */
function useRememberDispositionList() {
  const qc = useQueryClient();
  return (list: DispositionList) => {
    qc.setQueryData(dispositionListKey(list.id), list);
    return qc.invalidateQueries({ queryKey: dispositionListsKey, exact: true });
  };
}

export function useCreateDispositionList() {
  const remember = useRememberDispositionList();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: DispositionListUpdate) =>
      apiFetch<DispositionList>("/api/dispositions", { method: "POST", json: body }),
    onSuccess: remember,
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not create the list.", "bad"),
  });
}

/** PATCH the name, the whole items array and / or the fallback. Agents using the list become outdated.
 *  Errors (DRF fields: `name`, `items`, `fallback_code`) stay on the error for the screen to show. */
export function useSaveDispositionList(id: number) {
  const qc = useQueryClient();
  const remember = useRememberDispositionList();
  const toast = useToast();
  return useMutation({
    mutationFn: (body: DispositionListUpdate) =>
      apiFetch<DispositionList>(`/api/dispositions/${id}`, { method: "PATCH", json: body, signInRedirect: false }),
    onSuccess: (list) => {
      toast.show(list.used_by.length > 0 ? "Saved. Agents using this list need republishing before calls use the change." : "Saved.", "ok");
      void invalidateOutdatedFlags(qc);
      return remember(list);
    },
  });
}

/** DELETE a list. The server refuses (409) while an agent uses it; that reason is toasted. */
export function useDeleteDispositionList() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<void>(`/api/dispositions/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => {
      qc.setQueryData<DispositionListRow[]>(dispositionListsKey, (lists) => lists?.filter((l) => l.id !== id));
      qc.removeQueries({ queryKey: dispositionListKey(id) });
      toast.show("Deleted.", "ok");
      return qc.invalidateQueries({ queryKey: dispositionListsKey, exact: true });
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not delete the list.", "bad"),
  });
}

export function useDuplicateDispositionList() {
  const remember = useRememberDispositionList();
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<DispositionList>(`/api/dispositions/${id}/duplicate`, { method: "POST" }),
    onSuccess: (copy) => {
      toast.show(`Duplicated as ${copy.name}.`, "ok");
      return remember(copy);
    },
    onError: (e) => toast.show(e instanceof ApiError ? e.detail : "Could not duplicate the list.", "bad"),
  });
}

// ---- FAQs (KAP-48) ----

export const faqsKey = ["knowledge", "faq"] as const;
export const faqKey = (id: number) => [...faqsKey, id] as const;

export function useFaq(id: number | undefined) {
  return useQuery({ queryKey: faqKey(id ?? 0), queryFn: () => apiFetch<Faq>(`/api/knowledge/${id}/faq`), enabled: id !== undefined });
}

export type FaqWrite = Pick<FaqEntry, "question" | "answer" | "category" | "alternates">;

/** After an entry changes: the FAQs, the list (a FAQ's size and edit time) and the outdated flags. */
function useFaqDone(message: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return () => {
    toast.show(message, "ok");
    void invalidateOutdatedFlags(qc);
    void qc.invalidateQueries({ queryKey: knowledgeListKey, exact: true });
    return qc.invalidateQueries({ queryKey: faqsKey });
  };
}

function failToast(toast: ReturnType<typeof useToast>, fallback: string) {
  return (e: unknown) => toast.show(e instanceof ApiError ? e.detail : fallback, "bad");
}

export function useCreateFaqEntry(faqId: number) {
  const done = useFaqDone("Added. Publish an agent that uses this FAQ so callers hear it.");
  const toast = useToast();
  return useMutation({
    mutationFn: (body: FaqWrite) => apiFetch<FaqEntry>(`/api/knowledge/${faqId}/faq`, { method: "POST", json: body }),
    onSuccess: done,
    onError: failToast(toast, "Could not add the question."),
  });
}

export function useUpdateFaqEntry() {
  const done = useFaqDone("Saved. Publish an agent that uses this FAQ so callers hear the change.");
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, ...body }: Partial<FaqWrite> & { id: number }) => apiFetch<FaqEntry>(`/api/knowledge/faq/${id}`, { method: "PATCH", json: body }),
    onSuccess: done,
    onError: failToast(toast, "Could not save."),
  });
}

export function useDeleteFaqEntry() {
  const done = useFaqDone("Deleted. Agents stop quoting it once they are published again.");
  const toast = useToast();
  return useMutation({
    mutationFn: (id: number) => apiFetch<void>(`/api/knowledge/faq/${id}`, { method: "DELETE" }),
    onSuccess: done,
    onError: failToast(toast, "Could not delete."),
  });
}

export function useImportFaq(faqId: number) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append("file", file);
      return apiFetch<Faq & { added: number }>(`/api/knowledge/${faqId}/faq/import`, { method: "POST", body: form });
    },
    onSuccess: (faq) => {
      toast.show(`Added ${faq.added} question${faq.added === 1 ? "" : "s"}.`, "ok");
      qc.setQueryData(faqKey(faqId), faq);
      void qc.invalidateQueries({ queryKey: knowledgeListKey, exact: true });
      return invalidateOutdatedFlags(qc);
    },
    onError: failToast(toast, "Could not import the file."),
  });
}

// ---- caller questions (KAP-48) ----

export type QuestionFilters = { status: QuestionStatus; agent?: string; gap?: string; sort?: string; q?: string };

export function questionsQuery(f: QuestionFilters): string {
  const p = new URLSearchParams();
  for (const k of ["status", "agent", "gap", "sort", "q"] as const) {
    const v = f[k];
    if (v) p.set(k, v);
  }
  return p.toString();
}

export const questionsKey = ["questions"] as const;
export const questionKey = (id: number) => ["questions", "detail", id] as const;
export const questionSummaryKey = ["questions", "summary"] as const;
export const questionSettingsKey = ["question-settings"] as const;

export function useQuestions(f: QuestionFilters) {
  const qs = questionsQuery(f);
  return useQuery({
    queryKey: [...questionsKey, "list", qs],
    queryFn: () => apiFetch<QuestionList>(`/api/questions?${qs}`),
    placeholderData: keepPreviousData,
  });
}

export function useQuestionAgents() {
  return useQuery({ queryKey: [...questionsKey, "agents"], queryFn: () => apiFetch<{ id: number; name: string }[]>("/api/questions/agents") });
}

export function useQuestionSummary({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: questionSummaryKey,
    queryFn: () => apiFetch<{ needs_review: number; show_count: boolean }>("/api/questions/summary", { signInRedirect: false }),
    refetchInterval: 60_000,
    enabled,
  });
}

export function useQuestion(id: number) {
  return useQuery({ queryKey: questionKey(id), queryFn: () => apiFetch<QuestionDetail>(`/api/questions/${id}`) });
}

export function useQuestionAsks(id: number) {
  return useQuery({
    queryKey: [...questionKey(id), "asks"],
    queryFn: () => apiFetch<{ total: number; results: QuestionAsk[] }>(`/api/questions/${id}/asks`),
  });
}

function useQuestionAction<B, R extends QuestionDetail = QuestionDetail>(id: number, action: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: B) => apiFetch<R>(`/api/questions/${id}/${action}`, { method: "POST", json: body ?? {} }),
    onSuccess: (detail) => {
      qc.setQueryData(questionKey(detail.id), detail);
      return Promise.all([
        qc.invalidateQueries({ queryKey: questionsKey }),
        qc.invalidateQueries({ queryKey: faqsKey }),
        qc.invalidateQueries({ queryKey: knowledgeListKey, exact: true }),
        invalidateOutdatedFlags(qc),
      ]);
    },
  });
}

export const useResolveQuestion = (id: number) => useQuestionAction<ResolveBody, ResolveResult>(id, "resolve");
export const useRejectQuestion = (id: number) => useQuestionAction<{ reason: string }>(id, "reject");
export const useReopenQuestion = (id: number) => useQuestionAction<Record<string, never>>(id, "reopen");
export const useMergeQuestion = (id: number) => useQuestionAction<{ into: number }>(id, "merge");
export const useDraftAnswer = (id: number) => useQuestionAction<Record<string, never>>(id, "draft-answer");

export function useQuestionSettings() {
  return useQuery({ queryKey: questionSettingsKey, queryFn: () => apiFetch<QuestionSettingsPayload>("/api/workspace/question-settings") });
}

export function useSaveQuestionSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Partial<QuestionSettings>) =>
      apiFetch<QuestionSettingsPayload>("/api/workspace/question-settings", { method: "PATCH", json: body }),
    onSuccess: (data) => {
      qc.setQueryData(questionSettingsKey, data);
      return qc.invalidateQueries({ queryKey: questionsKey });
    },
  });
}

export function useQuestionSettingsPreview(body: QuestionSettings | null) {
  return useQuery({
    queryKey: [...questionSettingsKey, "preview", body],
    queryFn: () => apiFetch<{ needs_review: number; calls: number }>("/api/workspace/question-settings/preview", { method: "POST", json: body }),
    enabled: body !== null,
    placeholderData: keepPreviousData,
  });
}
