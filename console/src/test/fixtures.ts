import type {
  WebhookDeliveryDetail,
  WebhookDeliveryPage,
  WebhookEndpointList,
  Faq,
  QuestionAsk,
  QuestionDetail,
  QuestionList,
  QuestionSettingsPayload,
  Agent,
  AgentListItem,
  AgentPersonality,
  PersonalityPreset,
  AgentVersion,
  AuditFixEvidence,
  AuditFixRun,
  CallDetail,
  CallPage,
  CallRow,
  Dashboard,
  DispositionItem,
  DispositionList,
  DispositionListRow,
  Graph,
  Instance,
  KnowledgeDoc,
  LiveCall,
  Me,
  PhoneNumber,
  Step,
  SuggestionSet,
  Voice,
  Workflow,
} from "@/lib/types";

export const NUMBER = "+918047182290";

/** GET /api/instance/. Not "Dialtone", so a test can tell the saved name from the fallback. */
export const instance: Instance = { project_name: "Northwind Voice", theme: "saffron", logo_url: null };

export const me: Me = {
  id: 1,
  name: "Kapil Rohilla",
  email: "kapil@northwind.example",
  phone: "+919810000001",
  role: "owner",
  is_superuser: false,
  workspace: {
    id: 1,
    name: "Northwind Car Rentals",
    slug: "northwind",
    dead_air_enabled: true,
    recording_enabled: false,
    audit_enabled: false,
    audit_sample_pct: 100,
    audit_weights: { naturalness: 25, listening: 20, empathy: 15, pacing: 15, flow: 15, accuracy: 10 },
    audit_instructions: "",
    audit_fix_auto_apply: false,
    ai_models: {},
  },
  preferences: { appearance: "system", notify_needs_person: true, notify_daily_summary: false, time_zone: "Asia/Kolkata" },
};

export const script = [
  {
    id: "greeting",
    title: "Greeting",
    body: "[[expr:happy]] नमस्ते! मैं Northwind Car Rentals से Maya बोल रही हूँ। [[expr:pause:1.2]] क्या मेरी बात {{lead.name}} जी से हो रही है?",
  },
  {
    id: "city-and-licence",
    title: "City and licence",
    body: "[[expr:laugh]] अरे वाह, बहुत बढ़िया! क्या आपके पास commercial yellow plate है?",
  },
  {
    id: "if-the-driver-hesitates",
    title: "If the driver hesitates",
    body: "[[expr:sad]] मैं आपकी बात समझ सकती हूँ। [[expr:whisper]] क्या मैं WhatsApp पर details भेज दूँ?",
  },
];

export const presets: PersonalityPreset[] = [
  {
    id: "warm_helper",
    name: "Warm Helper",
    summary: "Friendly, confident and respectful. The classic calling executive.",
    sample: "Achha, ji sir. Ye option aapke liye kaafi achha rahega.",
    values: {
      traits: { warmth: 4, energy: 3, formality: 2, humour: 2, directness: 3, empathy: 4 },
      address_style: "sir_maam",
      backchannels: "natural",
      disfluencies: false,
      verbosity: "normal",
      pace: 1.0,
      signature_phrases: [],
    },
  },
  {
    id: "friendly_dost",
    name: "Friendly Dost",
    summary: "Casual and cheerful, like a helpful friend. Light humour, lots of warmth.",
    sample: "Arre haan ji, bilkul! Koi tension nahi, sab ho jayega.",
    values: {
      traits: { warmth: 5, energy: 4, formality: 1, humour: 3, directness: 3, empathy: 4 },
      address_style: "ji",
      backchannels: "expressive",
      disfluencies: true,
      verbosity: "normal",
      pace: 1.05,
      signature_phrases: ["koi tension nahi", "bilkul ji"],
    },
  },
];

export const personality: AgentPersonality = {
  ...structuredClone(presets[0].values),
  preset: "warm_helper",
  self_gender: "auto",
  avoid_phrases: [],
  description: "",
  resolved_gender: "female",
};

export const agent: Agent = {
  id: 3,
  name: "Driver lead qualifier",
  description: "Calls new driver leads and finds out if they can start.",
  status: "published",
  phone_number: NUMBER,
  updated_at: "2026-11-05T08:30:00Z",
  updated_by_name: "Kapil",
  is_outdated: false,
  language: "Hinglish",
  persona_name: "Maya",
  voice_id: "Kore",
  settings: { mood_adaptation: true, dead_air: { enabled: true, nudge_s: 4, second_nudge_s: 9, hang_up_s: 15 } },
  script,
  custom_expressions: {},
  knowledge: [7],
  workflow: 2,
  published_version: 4,
  disposition_list: 5,
  personality,
  created_at: "2026-10-01T10:00:00Z",
};

export const agentListItem: AgentListItem = {
  id: agent.id,
  name: agent.name,
  description: agent.description,
  status: agent.status,
  phone_number: agent.phone_number,
  updated_at: agent.updated_at,
  updated_by_name: agent.updated_by_name,
  is_outdated: agent.is_outdated,
  workflow: agent.workflow,
  disposition_list: agent.disposition_list,
  calls_this_week: 42,
};

export const knowledgeDoc: KnowledgeDoc = {
  id: 7,
  kind: "doc",
  title: "Pricing and plans, Pune",
  updated_at: "2026-11-03T12:00:00Z",
  current_revision: 2,
  used_by: 1,
  agents: [{ id: 3, name: "Driver lead qualifier" }],
  size: 11,
  edited_by: "Kapil Rohilla",
  body_md: "# Plans\n\nThe weekly plan is for drivers who own no vehicle.",
};

export const workflow: Workflow = {
  id: 2,
  name: "Driver onboarding",
  updated_at: "2026-11-04T09:00:00Z",
  current_revision: 3,
  dead_air_enabled: true,
  errors: [],
  graph: {
    steps: [
      { id: "start", name: "Greeting", type: "start", prompt: "Greet the driver.", position: { x: 0, y: 0 } },
      { id: "city", name: "Ask city", type: "collect", field: "city", prompt: "Ask which city.", position: { x: 0, y: 160 } },
      { id: "done", name: "End: interested", type: "end", outcome: "INTERESTED", position: { x: 0, y: 320 } },
    ],
    paths: [
      { id: "p1", from: "start", to: "city", label: "Always" },
      { id: "p2", from: "city", to: "done", label: "Pune or Delhi" },
    ],
  },
};

export const callRow: CallRow = {
  room: "call-7f3a",
  started_at: "2026-11-05T09:02:00Z",
  caller: NUMBER,
  agent_name: "Driver lead qualifier",
  outcome: "Interested",
  outcome_code: "INTERESTED",
  mood: "happy",
  duration_s: 125,
  summary: "Has a commercial yellow plate in Pune and wants to start next week.",
  has_recording: false,
  recording_status: "none",
  disposition: { code: "INTERESTED", name: "Interested", group: "Interested", source: "ai" },
};

export const callDetail: CallDetail = {
  ...callRow,
  reason: "",
  answers: { city: "Pune", licence: "Yes" },
  step_path: ["Greeting", "Ask city"],
  transcript: [
    { speaker: "agent", text: "नमस्ते! मैं Northwind Car Rentals से Maya बोल रही हूँ।", expressions: ["happy"], at: "2026-11-05T09:02:03Z" },
    { speaker: "caller", text: "हाँ, बोलिए।", expressions: [], at: "2026-11-05T09:02:09Z" },
  ],
  recording_url: null,
  recording_status: "none",
  recording_duration_s: null,
  recording_started_at: null,
  response_gap: null,
  disposition: {
    code: "INTERESTED",
    name: "Interested",
    group: "Interested",
    source: "ai",
    reason: "Wants to start next week.",
    fields: [],
    set_at: "2026-11-05T09:04:05Z",
    set_by: null,
  },
  disposition_history: [{ code: "INTERESTED", name: "Interested", group: "Interested", source: "ai", by: null, note: "", at: "2026-11-05T09:04:05Z" }],
  disposition_options: null,
};

/** The 14 codes the console used to ship, as the "Driver hiring" list. */
export const dispositionItems: DispositionItem[] = [
  { code: "INTERESTED", name: "Interested", description: "Driver wants to join and meets the basic rules. Say why in the reason.", group: "Interested", fields: [] },
  {
    code: "CBR",
    name: "Call back requested",
    description: "Driver asked to be called at another time. Capture the time they gave.",
    group: "Call back",
    fields: [{ key: "callback_time", label: "Callback time", type: "datetime", required: true }],
  },
  { code: "NI", name: "Not interested", description: "Driver clearly says no. Note the main reason.", group: "Not interested", fields: [] },
  { code: "NE", name: "Not eligible", description: "Driver fails an eligibility rule. Name the exact rule.", group: "Not interested", fields: [] },
  { code: "ISUDO", name: "Missing documents", description: "", group: "Not interested", fields: [] },
  { code: "ISUID", name: "Uber ID blocked", description: "", group: "Not interested", fields: [] },
  { code: "HND", name: "Not a driver", description: "", group: "Not interested", fields: [] },
  { code: "WRGN", name: "Wrong number", description: "The person is not the lead we called.", group: "Not interested", fields: [] },
  { code: "OWNVA", name: "Has own vehicle", description: "", group: "Not interested", fields: [] },
  { code: "ABULR", name: "Abusive", description: "", group: "Not interested", fields: [] },
  { code: "LANGUAGE_BARRIER", name: "No shared language", description: "", group: "Not interested", fields: [] },
  { code: "CDRP", name: "Call cut off", description: "", group: "Dropped", fields: [] },
  { code: "UNRESOLVED", name: "No clear outcome", description: "Use when the outcome is unclear. Don't guess.", group: "Dropped", fields: [] },
  { code: "NOT_CONNECTED", name: "Not reached", description: "No real conversation: voicemail, silence or no answer.", group: "Not reached", fields: [] },
];

export const dispositionList: DispositionList = {
  id: 5,
  name: "Driver hiring",
  items: dispositionItems,
  fallback_code: "UNRESOLVED",
  used_by: [{ id: agent.id, name: agent.name }],
  updated_at: "2026-11-05T08:00:00Z",
  not_reached_code: "NOT_CONNECTED",
  dropped_code: "CDRP",
  updated_by: "Kapil",
};

export const dispositionListRow: DispositionListRow = {
  id: dispositionList.id,
  name: dispositionList.name,
  items: dispositionList.items,
  fallback_code: dispositionList.fallback_code,
  used_by: dispositionList.used_by,
  updated_at: dispositionList.updated_at,
};

export const callPage: CallPage = { results: [callRow], count: 1, page: 1, pages: 1 };

export const liveCall: LiveCall = {
  room: "call-9b21",
  caller: NUMBER,
  city: "Pune",
  started_at: "2026-11-05T09:58:00Z",
  step_path: ["Greeting", "Ask city"],
  captured: { city: "Pune" },
  current_step: "Ask city",
  mood: "neutral",
  transcript_tail: callDetail.transcript,
};

export const dashboard: Dashboard = {
  calls_today: 18,
  connected_pct: 72,
  interested: 5,
  avg_duration_s: 134,
  needs_person: [{ room: "call-1c0d", caller: NUMBER, reason: "Asked to talk to a person.", at: "2026-11-05T07:40:00Z" }],
  outcomes_week: [
    { outcome: "Interested", count: 21 },
    { outcome: "Call back", count: 9 },
    { outcome: "Not interested", count: 30 },
    { outcome: "Dropped", count: 4 },
    { outcome: "Not reached", count: 12 },
  ],
  live_agent: { id: agent.id, name: agent.name, phone_number: NUMBER },
};

export const phoneNumbers: PhoneNumber[] = [{ number: NUMBER, trunk_name: "Northwind inbound", agent_name: agent.name }];

export const voices: Voice[] = [
  { id: "Kore", name: "Kore", gender: "female", description: "Female, firm", sample: "/voices/kore.wav" },
  { id: "priya", name: "Priya", gender: "female", description: "Female, Hindi", sample: null },
];

const step = (id: string, type: Step["type"], name: string, x: number, y: number, extra: Partial<Step> = {}): Step => ({
  id,
  type,
  name,
  position: { x, y },
  ...extra,
});

/** The seeded "Driver onboarding" graph (the server's demo seed command). Paths carry no ids. */
export const onboardingGraph = (): Graph => ({
  steps: [
    step("greeting", "start", "Greeting", 290, 0, { prompt: "नमस्ते, मैं Northwind से बोल रही हूँ। क्या अभी दो मिनट बात कर सकते हैं?" }),
    step("ask_city", "prompt", "Ask city", 290, 180, { prompt: "आप अभी किस शहर में रहते हैं?" }),
    step("ask_licence", "collect", "Ask licence and experience", 145, 360, {
      field: "licence",
      prompt: "क्या आपके पास अपने नाम का चार-पहिया ड्राइविंग लाइसेंस है, और आपने पहले गाड़ी चलाई है?",
    }),
    step("explain_plan", "prompt", "Explain the plan", 0, 540, {
      prompt: "[[expr:excited]]{{lead.city}} में हमारे plan के बारे में बताऊँ?[[expr:pause:1]]",
    }),
    step("end_interested", "end", "End: interested", -290, 720, { outcome: "INTERESTED", prompt: "बहुत अच्छा, मैं आपकी details हमारी team को भेज रही हूँ।" }),
    step("schedule_callback", "end", "Schedule a call back", 0, 720, { outcome: "CBR", prompt: "ठीक है, आप बताइए कब फ़ोन करूँ?" }),
    step("transfer", "transfer", "Transfer to a telecaller", 290, 720, { prompt: "मैं आपकी बात हमारी team के एक साथी से करवाती हूँ।" }),
    step("end_city", "end", "End: not in your city", 435, 360, { outcome: "NE", prompt: "अभी हम सिर्फ़ कुछ शहरों में हैं, समय देने के लिए धन्यवाद।" }),
    step("end_no_licence", "end", "End: not eligible", 290, 540, { outcome: "NE", prompt: "बिना लाइसेंस के हम आगे नहीं बढ़ पाएँगे, धन्यवाद।" }),
  ],
  paths: [
    { from: "greeting", to: "ask_city", label: "Next" },
    { from: "ask_city", to: "ask_licence", label: "Pune or Delhi" },
    { from: "ask_city", to: "end_city", label: "Other city" },
    { from: "ask_licence", to: "explain_plan", label: "Has licence" },
    { from: "ask_licence", to: "end_no_licence", label: "No licence" },
    { from: "explain_plan", to: "end_interested", label: "Interested" },
    { from: "explain_plan", to: "schedule_callback", label: "Busy" },
    { from: "explain_plan", to: "transfer", label: "Upset" },
  ],
});

// "Suggest with AI" draft for onboardingGraph (server/workflows/suggestions_api.py serialize_set).
export const suggestionSet = (over: Partial<SuggestionSet> = {}): SuggestionSet => ({
  id: 7,
  status: "ready",
  scope: "workflow",
  kinds: ["answers", "expressions"],
  step_ids: ["greeting", "ask_city", "ask_licence", "explain_plan"],
  total_steps: 4,
  failed_step_ids: [],
  error: "",
  base_revision: 3,
  created_by: { id: 1, name: "Kapil Rohilla" },
  created_at: new Date().toISOString(),
  finished_at: new Date().toISOString(),
  items: [
    {
      id: 101,
      kind: "answer",
      step_id: "ask_licence",
      payload: {
        label: "Not sure which licence",
        examples: ["पता नहीं", "शायद yellow है", "not sure ji"],
        reason: "callers often don't know their licence type.",
        target: {
          new_step: {
            name: "Explain licence types",
            type: "prompt",
            prompt: "[[expr:pause:0.6]] कोई बात नहीं जी।",
            then: { step_id: "ask_licence", label: "Explained licence types" },
          },
        },
      },
      edited: false,
      status: "pending",
      invalid_reason: "",
      stale: false,
    },
    {
      id: 102,
      kind: "answer",
      step_id: "ask_licence",
      payload: {
        label: "Licence applied, not received",
        examples: ["apply किया है"],
        reason: "many drivers are waiting for their licence.",
        target: { step_id: "schedule_callback" },
      },
      edited: false,
      status: "pending",
      invalid_reason: "",
      stale: false,
    },
    {
      id: 103,
      kind: "expression",
      step_id: "end_no_licence",
      payload: {
        before: "बिना लाइसेंस के हम आगे नहीं बढ़ पाएँगे, धन्यवाद।",
        after: "[[expr:sad]] बिना लाइसेंस के हम आगे नहीं बढ़ पाएँगे, धन्यवाद।",
        reason: "a softer tone when turning a driver away.",
      },
      edited: false,
      status: "pending",
      invalid_reason: "",
      stale: false,
    },
  ],
  ...over,
});

// "Suggest fixes" from call audits (server/audits/fixes_api.py serialize_run).
const moment = (over: Partial<AuditFixEvidence> = {}): AuditFixEvidence => ({
  call: "call-7f3a",
  audit_id: 1,
  line: 0,
  at: "2026-11-05T09:02:03Z",
  at_s: 3,
  area: "naturalness",
  step_id: "city",
  step_name: "Ask city",
  quote: "आप किस शहर से हैं?",
  note: "Asked again after the caller answered",
  event: "",
  ...over,
});

const fixBase = {
  edited: false,
  status: "pending" as const,
  invalid_reason: "",
  auto_applied: false,
  applied_revision: null,
  area: "listening",
  area_label: "Listening",
  rank_score: 1,
  confidence: 0.9,
};

export const auditFixRun = (over: Partial<AuditFixRun> = {}): AuditFixRun => ({
  id: 41,
  status: "ready",
  scope: "call",
  error: "",
  call: "call-7f3a",
  agent: { id: agent.id, name: agent.name },
  agent_version: 4,
  workflow: { id: workflow.id, name: workflow.name },
  calls: 1,
  dropped: 0,
  auto_applied: 0,
  created_by: { id: 1, name: "Kapil Rohilla" },
  created_at: "2026-11-05T09:10:00Z",
  finished_at: "2026-11-05T09:10:20Z",
  items: [
    {
      ...fixBase,
      id: 501,
      target: "workflow",
      kind: "answer",
      step_id: "city",
      step_name: "Ask city",
      title: "Handle callers who already said their city",
      calls: 3,
      pool: 5,
      score_cost: 6,
      payload: {
        label: "Already said the city",
        examples: ["बताया तो था", "I told you"],
        reason: "Callers often say the city in the greeting.",
        target: { step_id: "done" },
      },
      evidence: [moment(), moment({ call: "call-1c0d", at_s: 64, quote: "", note: "Caller repeated Pune" })],
    },
    {
      ...fixBase,
      id: 77,
      target: "agent",
      kind: "script",
      step_id: "",
      step_name: "",
      title: "Shorter greeting",
      area: "naturalness",
      area_label: "Sounds human",
      calls: 2,
      pool: 5,
      score_cost: 3.5,
      payload: {
        section_id: "greeting",
        title: "Greeting",
        before: "नमस्ते! मैं Northwind Car Rentals से Maya बोल रही हूँ।",
        after: "नमस्ते! Maya बोल रही हूँ, Northwind से।",
        reason: "The opening is too long.",
      },
      evidence: [moment({ note: "Opening is too long", area: "naturalness" })],
    },
  ],
  ...over,
});

export const agentVersions: AgentVersion[] = [
  {
    number: 5,
    published_by_name: "Kapil",
    published_at: "2026-11-05T08:00:00Z",
    audit_fixes: [{ id: 77, target: "agent", kind: "script", title: "Shorter greeting", area: "naturalness", auto_applied: false }],
    audit_scores: { calls: 12, overall: 78.5, areas: { naturalness: 4.1, listening: 3.9, empathy: 4, pacing: 3.5, flow: 4, accuracy: 4.6 } },
    compared_to: {
      version: 4,
      enough: true,
      scores: { calls: 15, overall: 72.3, areas: { naturalness: 3.6, listening: 4, empathy: 4, pacing: 3.5, flow: 3.8, accuracy: 4.6 } },
      change: { overall: 6.2, areas: { naturalness: 0.5, listening: -0.1, empathy: 0, pacing: 0, flow: 0.2, accuracy: 0 } },
    },
    min_calls: 10,
  },
  {
    number: 4,
    published_by_name: "Kapil",
    published_at: "2026-11-01T08:00:00Z",
    audit_fixes: [],
    audit_scores: { calls: 15, overall: 72.3, areas: { naturalness: 3.6, listening: 4, empathy: 4, pacing: 3.5, flow: 3.8, accuracy: 4.6 } },
    compared_to: {
      version: 3,
      enough: false,
      scores: { calls: 2, overall: 70, areas: { naturalness: 3, listening: 4, empathy: 4, pacing: 3, flow: 4, accuracy: 4 } },
      change: null,
    },
    min_calls: 10,
  },
];

// ---- FAQ and caller questions (KAP-48) ----

/** A FAQ as the knowledge list and GET /api/knowledge/40 return it; its questions are `faq`. */
export const faqDoc: KnowledgeDoc = {
  id: 40,
  kind: "faq",
  title: "Billing FAQ",
  updated_at: "2026-11-30T10:00:00Z",
  current_revision: 3,
  used_by: 1,
  agents: [{ id: 3, name: "Driver lead qualifier" }],
  size: 2,
  edited_by: "Priya Sharma",
  body_md: "### Pricing and payment",
};

export const faq: Faq = {
  document_id: 40,
  title: "Billing FAQ",
  revision: 3,
  has_published_agent: true,
  unpublished: 1,
  categories: ["Pricing and payment"],
  entries: [
    {
      id: 1,
      category: "Pricing and payment",
      question: "Can I pay the security deposit in cash?",
      alternates: ["Cash chalega deposit ke liye?"],
      answer: "Yes. You can pay the 5,000 rupee security deposit in cash or via UPI at pickup.",
      source_group: { id: 11, callers: 11 },
      published: false,
      created_by: "Priya Sharma",
      updated_at: "2026-11-30T10:00:00Z",
    },
    {
      id: 2,
      category: "",
      question: "Is fuel included in the rental price?",
      alternates: [],
      answer: "Cars are handed over with a full tank and must be returned full.",
      source_group: null,
      published: true,
      created_by: "Priya Sharma",
      updated_at: "2026-11-20T10:00:00Z",
    },
  ],
};

export const questionSettings: QuestionSettingsPayload["settings"] = {
  threshold: 3,
  count: "callers",
  window_days: 30,
  strictness: "balanced",
  gaps: ["not_covered", "guessed", "partial"],
  min_call_s: 30,
  draft_answers: true,
  notify_sidebar: true,
  notify_email: false,
};

export const questionList: QuestionList = {
  counts: { needs_review: 2, collecting: 4, answered: 2, rejected: 1 },
  settings: questionSettings,
  month: { unanswered_asks: 42, answered: 3, answered_live: 11 },
  results: [
    {
      id: 11,
      title: "Can I pay the security deposit in cash?",
      category: "Pricing and payment",
      status: "needs_review",
      callers: 11,
      asks: 14,
      gap: "not_covered",
      first_asked_at: "2026-11-03T10:00:00Z",
      last_asked_at: "2026-11-30T06:12:00Z",
      reopened: false,
      agents: [{ id: 3, name: "Northwind front desk" }],
    },
    {
      id: 12,
      title: "Can I drive the car to Goa or another state?",
      category: "",
      status: "needs_review",
      callers: 8,
      asks: 8,
      gap: "guessed",
      first_asked_at: "2026-11-05T10:00:00Z",
      last_asked_at: "2026-11-29T06:12:00Z",
      reopened: false,
      agents: [],
    },
  ],
};

export const questionDetail: QuestionDetail = {
  ...questionList.results[0],
  total_asks: 14,
  total_callers: 11,
  calls: 13,
  version: { agent: "Northwind front desk", number: 12 },
  phrasings: [
    { text: "Can I pay the security deposit in cash at pickup?", count: 5 },
    { text: "Card nahi hai, cash chalega deposit ke liye?", count: 3 },
  ],
  threshold: 3,
  count: "callers",
  draft_answers: true,
  draft: { answer: "You can pay the [amount] security deposit in cash or UPI at pickup.", destination: "faq", note: "Not in the script or knowledge." },
  resolution: null,
  rejection: null,
  merged_into: null,
};

export const questionAsk: QuestionAsk = {
  id: 101,
  room: "call-43210",
  caller_ending: "43210",
  started_at: "2026-11-30T06:10:00Z",
  disposition: "No booking",
  disposition_group: "Not interested",
  agent: "Northwind front desk",
  version: 12,
  text: "Can I pay the security deposit in cash at pickup?",
  agent_reply: "We require a credit card on file for all rental reservations.",
  gap: "not_covered",
  at_s: 64,
  recording_url: "/api/calls/call-43210/recording",
  recording_at_s: 62.5,
  recording_duration_s: 198,
  lines: [
    { speaker: "agent", text: "Welcome to Northwind Car Rentals. How can I help you today?", at_s: 58, highlight: null },
    { speaker: "caller", text: "Can I pay the security deposit in cash at pickup?", at_s: 64, highlight: "question" },
    { speaker: "agent", text: "We require a credit card on file for all rental reservations.", at_s: 72, highlight: "reply" },
  ],
};

// ---- webhooks ----

export const webhookEndpoints: WebhookEndpointList = {
  can_manage: true,
  events: [
    { name: "call.disposition", description: "When a call's outcome is set or changed" },
    { name: "call.audit", description: "When the AI finishes scoring a call" },
  ],
  endpoints: [
    {
      id: 1,
      url: "https://crm.example.com/hooks/dialtone",
      description: "CRM sync",
      events: ["call.disposition", "call.audit"],
      is_active: true,
      status: "active",
      consecutive_failures: 0,
      last_error: "",
      secret: "a".repeat(64),
      last_delivery: { id: 11, at: "2026-11-05T04:30:00Z", status: "delivered", response_status: 200 },
      sent_24h: 40,
      success_rate_24h: 97.5,
      created_at: "2026-11-01T04:30:00Z",
      created_by: "Asha Rao",
    },
    {
      id: 2,
      url: "https://billing.example.com/hooks",
      description: "",
      events: ["call.disposition"],
      is_active: true,
      status: "failing",
      consecutive_failures: 5,
      last_error: "HTTP 502 Bad Gateway",
      secret: "b".repeat(64),
      last_delivery: { id: 12, at: "2026-11-05T04:20:00Z", status: "failed", response_status: 502 },
      sent_24h: 5,
      success_rate_24h: 0,
      created_at: "2026-11-02T04:30:00Z",
      created_by: "Asha Rao",
    },
  ],
};

export const webhookDeliveryPage: WebhookDeliveryPage = {
  count: 2,
  page: 1,
  pages: 1,
  results: [
    {
      id: 12,
      event: "call.disposition",
      status: "failed",
      endpoint: { id: 2, url: "https://billing.example.com/hooks" },
      call: { room: "call-7f2a", caller: "+919876543210" },
      response_status: 502,
      attempts: 3,
      duration_ms: 3600,
      created_at: "2026-11-05T04:19:00Z",
      finished_at: "2026-11-05T04:20:00Z",
      resend_of: null,
    },
    {
      id: 11,
      event: "call.audit",
      status: "delivered",
      endpoint: { id: 1, url: "https://crm.example.com/hooks/dialtone" },
      call: { room: "call-1b9c", caller: "+919812345678" },
      response_status: 200,
      attempts: 1,
      duration_ms: 142,
      created_at: "2026-11-05T04:30:00Z",
      finished_at: "2026-11-05T04:30:00Z",
      resend_of: null,
    },
  ],
};

export const webhookDeliveryDetail: WebhookDeliveryDetail = {
  ...webhookDeliveryPage.results[0],
  attempt_log: [
    { n: 1, at: "2026-11-05T04:19:00Z", status_code: 502, duration_ms: 1200, error: "HTTP 502 Bad Gateway", response: "bad gateway" },
    { n: 2, at: "2026-11-05T04:19:05Z", status_code: 502, duration_ms: 1200, error: "HTTP 502 Bad Gateway", response: "bad gateway" },
    { n: 3, at: "2026-11-05T04:19:35Z", status_code: null, duration_ms: 1200, error: "Timed out", response: "" },
  ],
  request: {
    headers: { "Content-Type": "application/json", "User-Agent": "dialtone-webhooks", "X-Event": "call.disposition", "X-Delivery": "12", "X-Signature": "sha256=…" },
    body: { event: "call.disposition", call: { room: "call-7f2a" }, disposition: { code: "CBR" } },
  },
};
