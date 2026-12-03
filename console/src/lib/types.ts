// Shapes of the Django API, copied from the serializers and views they come from.

export type Role = "owner" | "admin" | "editor" | "viewer";
export type Appearance = "light" | "dark" | "system";

// server/workspaces/serializers.py
export type Preferences = {
  appearance: Appearance;
  notify_needs_person: boolean;
  notify_daily_summary: boolean;
  time_zone: string;
};

/** The account. GET/PATCH /api/workspace; also inside GET /api/me. */
export type Workspace = {
  id: number;
  name: string;
  slug: string;
  /** Off: no agent or workflow checks in on silent callers. Reaches the next call, no publishing needed. */
  dead_air_enabled: boolean;
  /** Records real phone calls (never browser tests). The server's RECORDING_ENABLED can still turn it off. */
  recording_enabled: boolean;
  /** Call audits: Gemini scores the AI side of finished calls. Off by default. */
  audit_enabled: boolean;
  /** Share of calls audited automatically: 100, 50, 25 or 10. */
  audit_sample_pct: number;
  /** Weight (0–100) of each rubric area in the overall score. */
  audit_weights: Record<AuditAreaKey, number>;
  /** Extra notes for the rubric. */
  audit_instructions: string;
  /** Audit fixes that pass checks, are confident and show in 3+ calls are applied to the draft on their own. */
  audit_fix_auto_apply: boolean;
  /** Settings → AI models: {purpose: model id}; a missing purpose uses the server's .env default. */
  ai_models: Record<string, string>;
};

/** One model on the AI models page. `available` is false while the API key it needs (`key_env`) isn't set. */
export type AiModel = { id: string; provider: string; provider_label: string; key_env: string; available: boolean };

/** One job Dialtone uses a model for (GET /api/ai-models). */
export type AiModelPurpose = {
  key: string;
  label: string;
  description: string;
  group: string;
  /** The .env default. */
  default: AiModel;
  /** The workspace's choice; null = the default (also when the choice is no longer allowed). */
  selected: string | null;
  /** The model the next call or run uses. */
  effective: string;
  models: AiModel[];
};

export type AiModels = {
  pipeline: string;
  can_manage: boolean;
  keys: { env: string; provider: string; set: boolean }[];
  purposes: AiModelPurpose[];
};

export type Me = {
  id: number;
  name: string;
  email: string;
  phone: string;
  role: Role;
  /** Django superuser: may rename the install (Settings → General). */
  is_superuser: boolean;
  workspace: Workspace;
  preferences: Preferences;
};

/** The console palette for everyone on the install. Light / dark stays each user's own `Appearance`. */
export type Theme = "saffron" | "ocean" | "forest";

/** This install. GET /api/instance/ (public); PATCH by a superuser. The logo has its own endpoint
 *  (POST / DELETE /api/instance/logo); `logo_url` is null when there is none. */
export type Instance = {
  project_name: string;
  theme: Theme;
  logo_url: string | null;
};

export type InstanceUpdate = Partial<Pick<Instance, "project_name" | "theme">>;

export type TeamMember = {
  id: number;
  name: string;
  email: string;
  role: Role;
  last_login: string | null;
};

// server/knowledge/serializers.py
export type KnowledgeKind = "doc" | "faq";

export type KnowledgeListItem = {
  id: number;
  /** "faq" is edited as questions and answers; "doc" as text. */
  kind: KnowledgeKind;
  title: string;
  updated_at: string;
  current_revision: number;
  used_by: number;
  /** The agents (not archived) that quote it. */
  agents: { id: number; name: string }[];
  /** Words in the text; for a FAQ, its number of questions. */
  size: number;
  /** Who saved the current revision; null for an empty FAQ. */
  edited_by: string | null;
};

export type KnowledgeDoc = KnowledgeListItem & { body_md: string };

export type Revision = {
  number: number;
  edited_by: string | null;
  created_at: string;
  /** Present on GET /api/knowledge/:id/revisions/:n only. */
  body_md?: string;
};

// server/workflows (api.py detail + graph.py)
export type StepType = "start" | "prompt" | "collect" | "knowledge" | "transfer" | "end";

export type Step = {
  id: string;
  name: string;
  type: StepType;
  prompt?: string;
  field?: string;
  knowledge_id?: number;
  outcome?: string;
  position?: { x: number; y: number };
};

export type Path = {
  id?: string;
  from: string;
  to: string;
  label: string;
  /** Things a caller might say for this path (up to 5, 40 characters each); they help the agent pick it. */
  examples?: string[];
};
export type Graph = { steps: Step[]; paths: Path[] };

export type WorkflowListItem = {
  id: number;
  name: string;
  updated_at: string;
  current_revision: number;
  /** Off: agents using this workflow don't check in on silent callers (after they are published). */
  dead_air_enabled: boolean;
};

export type Workflow = WorkflowListItem & {
  graph: Graph;
  /** Validation errors for the saved graph, plain words. */
  errors: string[];
};

// server/voiceagents/serializers.py
export type AgentStatus = "draft" | "published" | "archived";

export type AgentSettings = {
  mood_adaptation: boolean;
  dead_air: { enabled: boolean; nudge_s: number; second_nudge_s: number; hang_up_s: number };
  /** The company the agent says it calls from. Blank or missing: unset. */
  company_name?: string;
  /** How the agent's name is spoken, e.g. "Maa-yaa". Blank or missing: unset. */
  name_pronunciation?: string;
  /** Read out at the start of the call, e.g. a recording notice. Blank or missing: unset. */
  consent_line?: string;
};

/** The optional free-text agent settings (blank = unset). */
export type AgentTextSetting = "company_name" | "name_pronunciation" | "consent_line";

export type ScriptSection = { id: string; title: string; body: string };

export type AgentListItem = {
  id: number;
  name: string;
  description: string;
  status: AgentStatus;
  phone_number: string;
  updated_at: string;
  updated_by_name: string | null;
  is_outdated: boolean;
  /** Workflow id, or null. */
  workflow: number | null;
  /** Disposition list id, or null: the agent records no disposition. Missing from older servers. */
  disposition_list?: number | null;
  calls_this_week: number;
};

export type Agent = Omit<AgentListItem, "calls_this_week"> & {
  language: string;
  persona_name: string;
  voice_id: string;
  settings: AgentSettings;
  script: ScriptSection[];
  custom_expressions: Record<string, string>;
  /** Knowledge document ids. */
  knowledge: number[];
  published_version: number | null;
  /** Disposition list id; null: the agent records no disposition. */
  disposition_list: number | null;
  personality: AgentPersonality;
  created_at: string;
};

// server/voiceagents/personality.py (KAP-41)
export type PersonalityTrait = "warmth" | "energy" | "formality" | "humour" | "directness" | "empathy";
export type SelfGender = "auto" | "female" | "male" | "neutral";
export type AddressStyle = "sir_maam" | "ji" | "first_name" | "none";
export type Backchannels = "minimal" | "natural" | "expressive";
export type Verbosity = "brief" | "normal" | "explanatory";

/** The values a preset sets. self_gender, avoid_phrases and description are the agent's own. */
export type PersonalityPresetValues = {
  traits: Record<PersonalityTrait, number>;
  address_style: AddressStyle;
  backchannels: Backchannels;
  disfluencies: boolean;
  verbosity: Verbosity;
  /** Baseline speaking speed, 0.85–1.15. */
  pace: number;
  signature_phrases: string[];
};

export type AgentPersonality = PersonalityPresetValues & {
  /** A preset id, or "custom" once a preset value was changed. */
  preset: string;
  self_gender: SelfGender;
  avoid_phrases: string[];
  description: string;
  /** Read only: the gender the agent speaks as ("auto" follows the voice). */
  resolved_gender?: "female" | "male" | "neutral";
};

/** GET /api/personality-presets */
export type PersonalityPreset = { id: string; name: string; summary: string; sample: string; values: PersonalityPresetValues };

/** Average audit scores of a version's calls: overall 0–100, areas 1–5; null when nothing was scored. */
export type AuditScores = { calls: number; overall: number | null; areas: Record<AuditAreaKey, number | null> };

/** GET /api/agents/:id/versions, newest first (server/audits/impact.py versions_payload). */
export type AgentVersion = {
  number: number;
  published_by_name: string | null;
  published_at: string;
  /** Accepted audit fixes first published in this version. */
  audit_fixes: { id: number; target: AuditFixTarget; kind: AuditFixKind; title: string; area: string; auto_applied: boolean }[];
  audit_scores: AuditScores;
  /** The version before this one; null for the first. `change` is set only when both have `min_calls` audited calls. */
  compared_to: null | {
    version: number;
    enough: boolean;
    scores: AuditScores;
    change: null | { overall: number | null; areas: Record<AuditAreaKey, number | null> };
  };
  min_calls: number;
};

// GET /api/expressions
export type Expression = { name: string; hint: string; builtin: boolean };

// GET /api/voices
export type Voice = { id: string; name: string; gender?: "female" | "male"; description: string; sample: string | null };
export type VoicesResponse = { pipeline: string; voices: Voice[] };

// server/calls/serializers.py and api.py
export type OutcomeGroup = "Interested" | "Call back" | "Not interested" | "Dropped" | "Not reached";

// server/dispositions (KAP-46): the outcomes the AI picks from at the end of a call.
export type DispositionFieldType = "text" | "datetime" | "number";

/** Something captured with a disposition, e.g. the call back time. */
export type DispositionField = { key: string; label: string; type: DispositionFieldType; required: boolean };

export type DispositionItem = { code: string; name: string; description: string; group: OutcomeGroup; fields: DispositionField[] };

/** GET /api/dispositions, ordered by name. */
export type DispositionListRow = {
  id: number;
  name: string;
  /** In the order the AI reads them. */
  items: DispositionItem[];
  /** The code used when the AI can't pick one. */
  fallback_code: string;
  used_by: { id: number; name: string }[];
  updated_at: string;
};

export type DispositionList = DispositionListRow & {
  /** Unanswered calls get this code: the first "Not reached" item, else the fallback. */
  not_reached_code: string;
  /** Calls cut off early get this code: the first "Dropped" item other than the fallback, else the fallback. */
  dropped_code: string;
  updated_by: string | null;
};

export type DispositionListUpdate = Partial<Pick<DispositionList, "name" | "items" | "fallback_code">>;

/** Who set a disposition: the AI at the end of the call, the system (not reached, dropped), or a person. */
export type DispositionSource = "ai" | "system" | "user";

export type CallDisposition = { code: string; name: string; group: OutcomeGroup; source: DispositionSource };

export type CallDispositionDetail = CallDisposition & {
  reason: string;
  fields: { key: string; label: string; type: string; value: string }[];
  set_at: string;
  set_by: string | null;
};

export type DispositionChange = { code: string; name: string; group: OutcomeGroup; source: DispositionSource; by: string | null; note: string; at: string };

/** POST /api/calls/:room/disposition */
export type DispositionChangeInput = { code: string; note: string; fields: Record<string, string> };

export type CallRow = {
  room: string;
  /** Missing from older servers: then inbound. */
  direction?: CallDirection;
  started_at: string | null;
  caller: string;
  agent_name: string | null;
  /** Display group, "" when the call has no report yet. */
  outcome: OutcomeGroup | "";
  outcome_code: string;
  mood: string;
  duration_s: number | null;
  summary: string;
  /** A finished recording can be played. */
  has_recording: boolean;
  /** Missing from older servers; then has_recording decides. */
  recording_status?: RecordingStatus;
  /** The current audit's overall score (0–100); null when the call isn't scored. Missing from older servers. */
  audit_score?: number | null;
  /** null: no disposition (the agent had no list). Missing from older servers. */
  disposition?: CallDisposition | null;
};

/** "processing" covers starting and still recording. */
export type RecordingStatus = "none" | "processing" | "complete" | "failed" | "purged";

export type TranscriptTurn = { speaker: string; text: string; expressions: string[]; at: string };

export type CallDetail = CallRow & {
  reason: string;
  /** The personality preset of the version that served the call ("Friendly Dost", "Custom"); null before
   *  personalities. Missing from older servers. */
  agent_personality?: string | null;
  answers: Record<string, unknown>;
  step_path: string[];
  transcript: TranscriptTurn[];
  /** Set only when the recording is complete and its file exists. */
  recording_url: string | null;
  recording_status: RecordingStatus;
  recording_duration_s: number | null;
  /** When the recording began: transcript times minus this are offsets into the audio. */
  recording_started_at: string | null;
  /** Caller stops speaking -> agent reply heard (agent/response_gap.py); null for calls before it was measured. */
  response_gap: ResponseGap | null;
  disposition?: CallDispositionDetail | null;
  /** Every change, oldest first. */
  disposition_history?: DispositionChange[];
  /** The call's agent's list; null when it had none (the disposition can't be changed). */
  disposition_options?: { list_name: string; items: DispositionItem[] } | null;
  /** How an outbound call's dial went; null for inbound calls. Missing from older servers. */
  attempt?: { id: number; status: AttemptStatus; sip_status_code: number | null; sip_status: string; error: string; from_number: string } | null;
};

export type GapStats = { avg_ms?: number; p50_ms?: number; p95_ms?: number; max_ms?: number };

/** `system`: until the agent's audio starts. `perceived`: until it is audible (adds silence at the start of
 * the line, such as a pause cue). Replies the caller didn't wait for (the agent cut in) aren't measured. */
export type ResponseGap = {
  n: number;
  system: GapStats;
  perceived: GapStats;
  slow_replies: number;
  slow_threshold_ms: number;
  agent_cut_ins: number;
  replies: { at_s: number; system_ms: number; perceived_ms: number }[];
};

// dashboard/calls/feedback.py: a person's own rating of a call (usually after a voice test).
export type CallFeedback = {
  id: number;
  author: string | null;
  mine: boolean;
  ratings: Partial<Record<AuditAreaKey, number>>;
  overall: number | null;
  remarks: string;
  updated_at: string;
};

export type CallFeedbackInput = {
  ratings: Partial<Record<AuditAreaKey, number>>;
  overall: number | null;
  remarks: string;
};

// dashboard/audits/api.py
export type AuditAreaKey = "naturalness" | "listening" | "empathy" | "pacing" | "flow" | "accuracy";

/** One quoted line (or call signal) behind a score. `at` is the transcript line's time; null for signals. */
export type AuditEvidence = {
  line: number | null;
  at: string | null;
  at_s: number | null;
  step_id: string;
  step_name: string;
  speaker: string;
  /** Blank after 90 days (quotes_purged). */
  quote: string;
  /** Set when the evidence is a call signal rather than words: dead_air, interruption, latency, mood, call_end. */
  event: string;
  kind: "good" | "problem";
  note: string;
};

export type AuditArea = {
  key: AuditAreaKey;
  label: string;
  weight: number;
  /** 1–5; null when the model gave no evidence for it. */
  score: number | null;
  summary: string;
  evidence: AuditEvidence[];
};

export type AuditMoment = Omit<AuditEvidence, "event"> & { area: AuditAreaKey | "" };

export type CallAudit =
  | { status: "none"; enabled: boolean }
  | {
      id: number;
      status: "queued" | "running" | "ready" | "skipped" | "error";
      enabled: boolean;
      error: string;
      skipped_reason: string;
      skipped_label: string;
      overall_score: number | null;
      summary: string;
      areas: AuditArea[];
      moments: AuditMoment[];
      rubric_version: string;
      model: string;
      used_audio: boolean;
      quotes_purged: boolean;
      automatic: boolean;
      created_at: string;
      finished_at: string | null;
    };

export type CallPage = { results: CallRow[]; count: number; page: number; pages: number };

export type LiveCall = {
  room: string;
  /** Missing from older servers: then inbound. */
  direction?: CallDirection;
  caller: string;
  city: string;
  started_at: string | null;
  step_path: string[];
  captured: Record<string, string>;
  current_step: string;
  mood: string;
  transcript_tail: TranscriptTurn[];
};

export type Dashboard = {
  calls_today: number;
  connected_pct: number | null;
  interested: number;
  avg_duration_s: number | null;
  needs_person: { room: string; caller: string; reason: string; at: string | null }[];
  outcomes_week: { outcome: OutcomeGroup; count: number }[];
  live_agent: { id: number; name: string; phone_number: string } | null;
};

export type PhoneNumber = {
  number: string;
  trunk_name: string;
  agent_name: string | null;
  /** Answers calls (on an inbound trunk). Missing from older servers: then true. */
  inbound?: boolean;
  /** The number's outbound trunk; null: it can't place calls. Missing from older servers. */
  outbound?: OutboundTrunk | null;
};

// server/outbound (KAP-49)
export type TrunkTransport = "auto" | "udp" | "tcp" | "tls";
/** Indian caller ID series: 140 for promotional calls, 1600 for transactional/service calls. */
export type NumberSeries = "regular" | "1600" | "140";

export type OutboundTrunk = {
  id: number;
  phone_number: string;
  name: string;
  address: string;
  transport: TrunkTransport;
  auth_username: string;
  /** The password is never sent back; this says whether one is saved. */
  has_password: boolean;
  max_channels: number;
  number_series: NumberSeries;
  /** Calls placed through it now. */
  active_calls: number;
  last_test: { at: string; ok: boolean | null; detail: string } | null;
  updated_at: string;
};

/** POST/PATCH /api/outbound-trunks. A blank password on edit keeps the saved one. */
export type OutboundTrunkInput = {
  phone_number: string;
  name: string;
  address: string;
  transport: TrunkTransport;
  auth_username: string;
  auth_password: string;
  max_channels: number;
  number_series: NumberSeries;
};

export type TrunkTestResult = { ok: boolean; sip_status_code: number | null; detail: string; trunk: OutboundTrunk };

export type CallDirection = "inbound" | "outbound";
export type AttemptStatus = "queued" | "dialing" | "answered" | "completed" | "busy" | "no_answer" | "failed" | "canceled";

/** One call the agent placed (POST /api/calls/outbound, GET /api/calls/outbound/:id). */
export type CallAttempt = {
  id: number;
  room: string;
  phone: string;
  name: string;
  from_number: string;
  agent_id: number;
  status: AttemptStatus;
  /** While dialing, the carrier's progress when known: "dialing" or "ringing". */
  progress: string | null;
  sip_status_code: number | null;
  sip_status: string;
  error: string;
  created_at: string;
  dialed_at: string | null;
  answered_at: string | null;
  ended_at: string | null;
  /** The Call history row for this call. */
  call_room: string | null;
};

export type PlaceCallInput = { phone: string; name?: string; lead?: Record<string, string>; trunk_id?: number; agent_id?: number };

// agent/simulate.py Simulation.response
/** A browser voice test of an agent's draft: where to connect and a LiveKit token for a fresh room. */
export type WebCallResponse = { url: string; token: string; room: string };

export type SimResponse = {
  reply: string;
  state: Record<string, unknown>;
  step: { id: string; name: string } | null;
  outcome: Record<string, unknown> | null;
  ended: boolean;
};

// server/workflows (suggestions_api.py): "Suggest with AI" drafts
export type SuggestKind = "answers" | "expressions";
export type SuggestScope = "step" | "workflow";

/** A new step an answer leads to: one that says something and moves on, or one that ends the call. */
export type SuggestedNewStep =
  | { name: string; type: "prompt"; prompt: string; then: { step_id: string; label: string } }
  | { name: string; type: "end"; prompt: string; outcome: string };

export type AnswerPayload = {
  label: string;
  examples: string[];
  reason: string;
  target: { step_id: string } | { new_step: SuggestedNewStep };
};

export type ExpressionPayload = { before: string; after: string; reason: string };

type SuggestionBase = {
  id: number;
  step_id: string;
  /** The author's edit when there is one, else what the AI suggested. */
  edited: boolean;
  status: "pending" | "accepted" | "dismissed";
  /** Why it can't be accepted against the saved workflow; empty when it can. */
  invalid_reason: string;
  /** Its step changed after the suggestions were made. */
  stale: boolean;
};

export type AnswerSuggestion = SuggestionBase & { kind: "answer"; payload: AnswerPayload };
export type ExpressionSuggestion = SuggestionBase & { kind: "expression"; payload: ExpressionPayload };
export type Suggestion = AnswerSuggestion | ExpressionSuggestion;

export type SuggestionSet = {
  id: number;
  status: "running" | "ready" | "empty" | "error" | "closed";
  scope: SuggestScope;
  kinds: SuggestKind[];
  step_ids: string[];
  /** How many steps could have been looked at ("Looked at 20 of N steps"). */
  total_steps: number;
  failed_step_ids: string[];
  error: string;
  base_revision: number;
  created_by: { id: number; name: string | null } | null;
  created_at: string;
  finished_at: string | null;
  items: Suggestion[];
};

// server/audits/fixes_api.py: "Suggest fixes" from call audits
export type AuditFixTarget = "workflow" | "agent";
export type AuditFixKind = "answer" | "expression" | "prompt" | "script" | "knowledge" | "settings";

/** A call moment behind a fix. `at_s` is seconds into the call. */
export type AuditFixEvidence = {
  call: string;
  audit_id: number;
  line: number | null;
  at: string | null;
  at_s: number | null;
  area: string;
  step_id: string;
  step_name: string;
  /** Blank once the call's quotes were removed. */
  quote: string;
  note: string;
  event: string;
};

export type ScriptFixPayload = { section_id: string; title: string; before: string; after: string; reason: string };
export type KnowledgeFixPayload = { title: string; body: string; reason: string };
/** Keys: language, persona_name, name_pronunciation, consent_line, mood_adaptation. */
export type SettingsFixPayload = { changes: Record<string, string | boolean>; before: Record<string, string | boolean>; reason: string };

type AuditFixBase = {
  id: number;
  step_id: string;
  step_name: string;
  /** The payload is the author's edit. */
  edited: boolean;
  status: "pending" | "accepted" | "dismissed";
  /** Why it can't be accepted against the current draft; empty when it can. */
  invalid_reason: string;
  auto_applied: boolean;
  /** The workflow revision an accepted workflow fix made. */
  applied_revision: number | null;
  title: string;
  area: string;
  area_label: string;
  /** Calls (out of `pool`) that had this problem. */
  calls: number;
  pool: number;
  /** About how many overall points the problem cost. */
  score_cost: number;
  rank_score: number;
  confidence: number;
  evidence: AuditFixEvidence[];
};

export type AuditFix = AuditFixBase &
  (
    | { target: "workflow"; kind: "answer"; payload: AnswerPayload }
    | { target: "workflow"; kind: "expression" | "prompt"; payload: ExpressionPayload }
    | { target: "agent"; kind: "script"; payload: ScriptFixPayload }
    | { target: "agent"; kind: "knowledge"; payload: KnowledgeFixPayload }
    | { target: "agent"; kind: "settings"; payload: SettingsFixPayload }
  );

export type AuditFixRun = {
  id: number;
  status: "running" | "ready" | "empty" | "error";
  scope: "call" | "batch";
  error: string;
  /** The call's room for a one-call run. */
  call: string | null;
  agent: { id: number; name: string };
  agent_version: number | null;
  workflow: { id: number; name: string } | null;
  /** Audited calls looked at. */
  calls: number;
  /** Suggestions left out because they failed checks. */
  dropped: number;
  auto_applied: number;
  created_by: { id: number; name: string | null } | null;
  created_at: string;
  finished_at: string | null;
  /** Ranked best first. */
  items: AuditFix[];
};

// ---- FAQ and caller questions (KAP-48) ----

export type FaqEntry = {
  id: number;
  category: string;
  question: string;
  /** Other ways callers ask it. */
  alternates: string[];
  answer: string;
  /** The caller-question group it answered; null when added by hand. */
  source_group: { id: number; callers: number } | null;
  /** Callers hear it: the published agent quotes this entry's text. */
  published: boolean;
  created_by: string | null;
  updated_at: string;
};

export type Faq = {
  document_id: number;
  title: string;
  revision: number;
  /** The published agent quotes this FAQ, so publishing it brings callers the unpublished entries. */
  has_published_agent: boolean;
  unpublished: number;
  categories: string[];
  entries: FaqEntry[];
};

export type QuestionStatus = "needs_review" | "collecting" | "answered" | "rejected";
export type QuestionGap = "not_covered" | "guessed" | "partial";
export type QuestionDestination = "faq" | "document" | "script" | "workflow";

export type QuestionSettings = {
  threshold: number;
  count: "callers" | "asks";
  window_days: number;
  strictness: "strict" | "balanced" | "loose";
  gaps: QuestionGap[];
  min_call_s: number;
  draft_answers: boolean;
  notify_sidebar: boolean;
  notify_email: boolean;
};

export type QuestionRow = {
  id: number;
  title: string;
  category: string;
  status: QuestionStatus | "merged";
  callers: number;
  asks: number;
  gap: QuestionGap | "";
  first_asked_at: string | null;
  last_asked_at: string | null;
  reopened: boolean;
  agents: { id: number; name: string }[];
};

export type QuestionList = {
  counts: Record<QuestionStatus, number>;
  settings: QuestionSettings;
  month: { unanswered_asks: number; answered: number; answered_live: number };
  results: QuestionRow[];
};

export type QuestionDetail = QuestionRow & {
  total_asks: number;
  total_callers: number;
  calls: number;
  version: { agent: string; number: number } | null;
  phrasings: { text: string; count: number }[];
  threshold: number;
  count: "callers" | "asks";
  draft_answers: boolean;
  draft: { answer: string; destination: QuestionDestination | ""; note: string } | null;
  resolution: {
    destination: QuestionDestination | "";
    answer: string;
    target: Record<string, unknown>;
    notify_again: boolean;
    resolved_by: string | null;
    resolved_at: string | null;
    resolved_in_version: { agent: string; number: number } | null;
  } | null;
  rejection: { reason: string; rejected_by: string | null; rejected_at: string | null } | null;
  merged_into: number | null;
};

export type QuestionAskLine = { speaker: "agent" | "caller"; text: string; at_s: number | null; highlight: "question" | "reply" | null };

export type QuestionAsk = {
  id: number;
  room: string;
  caller_ending: string;
  started_at: string | null;
  disposition: string;
  disposition_group: string;
  agent: string | null;
  version: number | null;
  text: string;
  agent_reply: string;
  gap: QuestionGap;
  at_s: number | null;
  recording_url: string | null;
  recording_at_s: number | null;
  recording_duration_s: number | null;
  lines: QuestionAskLine[];
};

export type ResolveBody = {
  destination: QuestionDestination;
  answer: string;
  question?: string;
  category?: string;
  target?: { document_id?: number; faq_id?: number; agent_id?: number; workflow_id?: number; step_id?: string };
  publish?: boolean;
  notify_again?: boolean;
};

export type ResolveResult = QuestionDetail & {
  published_version: { agent_id: number; agent: string; number: number } | null;
  publish_errors: string[];
};

export type QuestionSettingsPayload = {
  settings: QuestionSettings;
  defaults: QuestionSettings;
  preview: { needs_review: number; calls: number };
};

// server/webhooks/api.py (Integrations → Webhooks)

export type WebhookEventName = "call.disposition" | "call.audit";
export type WebhookEndpointStatus = "active" | "paused" | "failing";
export type WebhookDeliveryStatus = "pending" | "retrying" | "delivered" | "failed";

/** One registered endpoint. `secret` is "" for people who aren't owners or admins. */
export type WebhookEndpoint = {
  id: number;
  url: string;
  description: string;
  events: WebhookEventName[];
  is_active: boolean;
  status: WebhookEndpointStatus;
  /** Deliveries in a row that gave up after every retry. */
  consecutive_failures: number;
  last_error: string;
  secret: string;
  last_delivery: { id: number; at: string; status: WebhookDeliveryStatus; response_status: number | null } | null;
  /** Finished deliveries in the last 24 hours, and the share delivered (null with none). */
  sent_24h: number;
  success_rate_24h: number | null;
  created_at: string;
  created_by: string | null;
};

/** GET /api/webhooks/endpoints */
export type WebhookEndpointList = {
  endpoints: WebhookEndpoint[];
  events: { name: WebhookEventName; description: string }[];
  can_manage: boolean;
};

export type WebhookEndpointInput = { url?: string; description?: string; events?: WebhookEventName[]; is_active?: boolean };

/** One row of the delivery log. `event` may also be "webhook.test". */
export type WebhookDelivery = {
  id: number;
  event: string;
  status: WebhookDeliveryStatus;
  endpoint: { id: number; url: string };
  call: { room: string; caller: string | null } | null;
  response_status: number | null;
  attempts: number;
  duration_ms: number | null;
  created_at: string;
  finished_at: string | null;
  resend_of: number | null;
};

export type WebhookAttempt = {
  n: number;
  at: string;
  status_code: number | null;
  duration_ms: number;
  error: string;
  response: string;
};

export type WebhookDeliveryDetail = WebhookDelivery & {
  attempt_log: WebhookAttempt[];
  request: { headers: Record<string, string>; body: unknown };
};

export type WebhookDeliveryPage = { results: WebhookDelivery[]; count: number; page: number; pages: number };

export type WebhookDeliveryFilters = { endpoint?: string; event?: string; status?: string; q?: string; from?: string; to?: string; page?: number };
