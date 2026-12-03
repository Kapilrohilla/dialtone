# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Outbound calling, phase 1 (KAP-49)**: agents can place calls. In **Settings → Phone numbers**, owners and
  admins set up an outbound SIP trunk per number (SIP address, transport, credentials, max calls at once, caller ID
  series 1600/140), saved as a LiveKit outbound trunk, and **Send a test call** through it. **Call now** on the agent
  page rings a number with the published agent: phone, name, why you're calling and lead details go to the agent as
  the lead record, and a call dock follows it (Dialing, Ringing, Answered, then how it ended, with Hang up and Try
  again). The agent is dispatched to room `out-<attempt id>`, loads the published version by agent id, dials with
  `CreateSIPParticipant(wait_until_answered=True)`, reports busy (486/600/603), no answer (408/480/487) and failed
  calls with their SIP status, then speaks first: who it is, the company, why it's calling and the recording notice.
  Calls have a direction: **Call history** has a Direction column and an All/Inbound/Outbound filter, Live calls
  shows and filters it, and the call detail shows the number called from and how an unanswered call ended. Calls
  are only placed between 09:00 and 21:00 India time (`OUTBOUND_CALLING_START`/`OUTBOUND_CALLING_END` can narrow
  it). API: `/api/outbound-trunks`, `/api/outbound-trunks/{id}`, `/api/outbound-trunks/{id}/test-call`,
  `POST /api/calls/outbound`, `GET /api/calls/outbound/{id}`, `POST /api/calls/outbound/{id}/hang-up`; agent runtime
  `POST /api/runtime/attempts/{id}` and `GET /api/runtime/config?attempt=&agent=&room=`. `GET /api/calls` and the CSV
  export take `direction`; rows have `direction` and the CSV a Direction column at the end. See the Outbound calling
  guide. `docs/openapi.json` is regenerated (it also picks up the webhooks and knowledge endpoints).
  ([KAP-49](https://linear.app/kapil-rohilla/issue/KAP-49/outbound-calling-and-campaigns-agents-place-calls-and-work-through), [#31](https://github.com/Kapilrohilla/dialtone/pull/31))

- **Knowledge base table and several FAQs**: **Knowledge base** is now a table of documents and FAQs with their
  type, the agents that use them, size and last edit; search, filter by type and use, sort and page it, and open
  an item on its own page (`/knowledge/{id}`), with the agents that quote it and its details beside it. **New**
  makes a document or a FAQ. A workspace can have any number of FAQs; like documents, each reaches only the agents
  linked to it (**Choose agents** on its page, or attach it on the agent's page) instead of every agent. Upgrading
  links the existing workspace FAQ to every agent that isn't archived. Answering a caller question into a FAQ asks
  which one when there are several. The knowledge links under Knowledge base in the sidebar are gone. API:
  `GET /api/knowledge` lists both kinds with `kind`, `agents`, `size` and `edited_by`; `POST /api/knowledge` takes
  `kind: "faq"`; new `PUT /api/knowledge/{id}/agents`; a FAQ's entries moved from `/api/knowledge/faq` and
  `/api/knowledge/faq/import` to `/api/knowledge/{id}/faq` and `/api/knowledge/{id}/faq/import`.

- **Webhooks**: **Integrations → Webhooks** is live. Owners and admins register several endpoints, each with
  its own URL, description, events (`call.disposition`, `call.audit`), signing secret (reveal, copy, rotate) and
  an on/off switch, and can send a `webhook.test` event. A new `call.audit` event is sent whenever a call audit
  finishes (ready, skipped or error). Every delivery is logged with each attempt's HTTP status, timing and
  response, and the exact request; the **Delivery logs** tab filters by endpoint, event, status, dates and call,
  and any delivery can be resent. Endpoints show as failing after a delivery gives up, with the last error.
  Requests now also carry an `X-Delivery` header. `purge_old_call_data` deletes delivery logs with transcripts.
  New endpoints: `/api/webhooks/endpoints`, `/api/webhooks/endpoints/{id}`,
  `/api/webhooks/endpoints/{id}/rotate-secret|test`, `/api/webhooks/deliveries`, `/api/webhooks/deliveries/{id}`
  and `/api/webhooks/deliveries/{id}/resend`.

- **Caller questions and the FAQ**: every workspace has an editable **FAQ** (Knowledge base → FAQ) of questions,
  answers, categories and other ways callers ask them, with CSV import. Every agent quotes the FAQ once published,
  without linking it, and each entry shows whether callers hear it yet. After each call, Gemini finds the
  questions the caller asked that the agent couldn't answer from its script, knowledge or workflow (couldn't
  answer, guessed, partly covered). The same question in Hindi, Hinglish or English is grouped by embeddings.
  Once enough different callers ask it (default 3 in 30 days) it moves to **Caller questions → Needs review**,
  with a sidebar count. The review page shows each call with its recording at the question and the highlighted
  transcript lines, how callers phrased it, and a drafted answer. A person answers it into the FAQ, a knowledge
  document, an agent's script or a workflow step (optionally publishing), rejects it with a reason (it keeps
  collecting quietly and never resurfaces), or merges it into another question. An answered question reopens if
  callers keep asking on the version that has the answer. **Settings → Caller questions** sets the threshold,
  what is counted, the window, grouping strictness, gap types, short calls to skip and drafts; saving recounts
  the inbox. `manage.py scan_caller_questions` backfills past calls. New endpoints: `/api/knowledge/faq`,
  `/api/knowledge/faq/{id}`, `/api/knowledge/faq/import`, `/api/questions`, `/api/questions/summary`,
  `/api/questions/{id}`, `/api/questions/{id}/asks`, `/api/questions/{id}/resolve|reject|reopen|merge|draft-answer`
  and `/api/workspace/question-settings`. New optional `.env` values: `QUESTION_LLM_MODEL` (defaults to the
  audit model), `QUESTION_EMBED_MODEL` (`gemini-embedding-001`) and `QUESTION_MAX_CONCURRENT`. The daily email
  summary is not sent yet
  ([KAP-48](https://linear.app/kapil-rohilla/issue/KAP-48/caller-questions-surface-repeated-unanswered-caller-questions-and-an)).
- **AI models per job**: a new **Settings → AI models** page lets owners and admins pick the model for call
  audits and fixes, *Suggest with AI* and *Test chat*. The `.env` value stays the default; a choice reaches the
  next call or run, and an unset or invalid choice falls back to the default. Models whose API key is missing
  show disabled with the key they need; with no key at all the page lists which key unlocks which job.
  Editors and viewers see the page read-only. New endpoint `/api/ai-models` and `ai_models` on
  `/api/workspace`. Live-call models stay in `.env` for now
  ([KAP-47](https://linear.app/kapil-rohilla/issue/KAP-47/configurable-ai-models-per-purpose-settings-ai-models), [#29](https://github.com/Kapilrohilla/dialtone/pull/29)).
- **Disposition lists per agent**: a new **Dispositions** tab holds lists of call outcomes. Each disposition
  has a code, name, description, report group and up to five capture fields (e.g. a required callback time
  for `CBR`), and one is the list's fallback. Each agent has one **Disposition list** setting. The AI reads
  only that list's codes and descriptions, and `record_outcome` refuses other codes and asks for missing
  required fields. The server also stores the fallback for any code outside the list. With no answer, a
  voicemail or a dropped line, the system sets the list's Not reached or Dropped code. An agent with no list
  records no disposition ("No disposition"). On the call detail a person can **Change** the disposition, and
  every change is kept as history (AI, system, person). Call history gets a disposition filter, the CSV
  export gets four disposition columns, and a signed `call.disposition` webhook is sent on every change
  (**Settings → Call handling**). Workflow end steps may use any code from the workspace's lists, and
  publishing checks them against the agent's list. Existing workspaces get the 14 built-in codes as a
  "Driver hiring" list attached to their agents. Agents published earlier keep those codes without a
  republish. New endpoints: `/api/dispositions`, `/api/dispositions/{id}`, `/api/dispositions/{id}/duplicate`
  and `/api/calls/{room}/disposition`. Other changes: `disposition_list` on `/api/agents/{id}`,
  `disposition`, `disposition_history` and `disposition_options` on calls, and `webhook_url` on
  `/api/workspace`
  ([KAP-46](https://linear.app/kapil-rohilla/issue/KAP-46/call-disposition-capture-disposition-lists-per-agent), [#26](https://github.com/Kapilrohilla/dialtone/pull/26)).
- **Agent personality**: each agent has a **Personality** in the editor: five presets (Warm Helper, the
  default and today's behaviour, Friendly Dost, Calm Professional, Upbeat Sales, Empathetic Support) and a
  **Fine-tune** with six 1–5 traits, address style (sir/ma'am, ji, first name, none), reactions, reply
  length, thinking sounds, favourite and avoided phrases, a character description and a baseline pace.
  The worker compiles it into the tone guide and a personality layer placed after the fixed rules, which it
  can't override; a caller's mood still wins (humour dropped for frustrated, angry or wary callers) and the
  mood's TTS speed multiplies the pace on Sarvam and ElevenLabs. Snapshotted with each version, part of
  outdated detection and duplicate; audit fixes can change traits and reply length. **Try a line** shows
  sample replies from the text simulator. `personality` on `/api/agents/{id}`, `GET /api/personality-presets`
  ([KAP-41](https://linear.app/kapil-rohilla/issue/KAP-41/add-personality-in-agents), [#25](https://github.com/Kapilrohilla/dialtone/pull/25)).
- **Audit fixes**: *Suggest fixes* turns the problems call audits found into ready-to-apply changes, from one
  call (its **Audit** section) or from the last N audited calls of an agent's latest version or workflow
  revision (**Audit fixes** in the agent editor). Repeated problems are grouped and fixes ranked by how often
  they appear × the score they cost; each links to its supporting moments. Workflow fixes (new answers,
  expressions, rewritten step words) reuse `WorkflowSuggestion` with source "audit"; agent fixes (script
  sections, knowledge snippets, settings) are a new `AgentSuggestion`. Both pass the existing checks or are
  dropped. Accepting writes to the draft only; **Versions** shows the fixes each version includes and its
  audit scores against the version before. Optional workspace setting **Auto-apply audit fixes to draft**
  (off by default). `/api/calls/{room}/audit/fixes`, `/api/agents/{id}/audit-fixes`, `/api/audit-fixes/…`;
  daily cap `AUDIT_FIX_DAILY_LIMIT`
  ([KAP-37](https://linear.app/kapil-rohilla/issue/KAP-37/call-audits-suggested-fixes-turn-audit-problems-into-workflow-and), [#19](https://github.com/Kapilrohilla/dialtone/pull/19)).
- **Call audits**: Gemini scores the AI side of finished calls (naturalness, listening, empathy, pacing,
  flow, accuracy) against weights and instructions set per workspace under Settings → Calls. Scores show
  in Call history and the call slide-over; `GET`/`POST /api/calls/{room}/audit`, and an `audit_sweep`
  management command re-runs audits a restart left stuck
  ([KAP-17](https://linear.app/kapil-rohilla/issue/KAP-17/audit-call-recordings), [#16](https://github.com/Kapilrohilla/dialtone/pull/16)).
- **Custom logo and theme** under Settings → General (super admins). The logo (PNG, SVG or JPG, square,
  up to 1 MB; SVGs are sanitized) replaces the initials tile in the sidebar, shows on the sign-in and
  set-password pages and becomes the tab icon (`POST`/`DELETE /api/instance/logo`). The theme (Saffron,
  the default, Ocean or Forest) sets the console palette for everyone, in light and dark (`theme` on
  `PATCH /api/instance/`); the root layout applies it on the server, so pages load without a flash
  ([KAP-38](https://linear.app/kapil-rohilla/issue/KAP-38/settings-general-custom-logo-and-theme-saffron-ocean-forest), [#20](https://github.com/Kapilrohilla/dialtone/pull/20)).

### Changed

- The single **Disposition webhook** in **Settings → Call handling** is replaced by webhook endpoints. Upgrading
  moves each workspace's URL and secret into an endpoint subscribed to both events, so receivers keep verifying;
  `webhook_url` and `webhook_secret` are no longer in `/api/workspace`.

- The sidebar footer has **Documentation** and **Support** links (open in a new tab) and a **Log out**
  button, in place of the avatar, name, role and user menu ([KAP-40](https://linear.app/kapil-rohilla/issue/KAP-40/voice-test-call-drops-on-tab-switch-and-panel-stays-live-after-hang-up)).
- Dark mode in the default Saffron theme is warm (page `#221F1C`) instead of cool slate, matching the
  light theme's hue. Inputs get a 3:1 field edge, and the Saffron accent ink is `#8A5800` (was `#9A6200`)
  so it passes WCAG AA on its pill.

### Changed

- The text simulator buttons are now **Test chat** in both the workflow builder (was *Try it*) and the
  agent editor (was *Test call*), so "call" only means a real voice call
  ([KAP-36](https://linear.app/kapil-rohilla/issue/KAP-36/simulator-replace-retired-gemini-25-flash-default-try-it-test-call)).

### Fixed

- An agent with a male voice (Charon, Orus, Puck) no longer calls itself a "female calling executive" or
  says "bol rahi hoon": its persona line, opening, tone guide and mood notes follow the voice's gender
  (`gender` in both `voices.json` catalogues) unless the personality sets one
  ([KAP-41](https://linear.app/kapil-rohilla/issue/KAP-41/add-personality-in-agents), [#25](https://github.com/Kapilrohilla/dialtone/pull/25)).
- **Voice test** calls run in a floating dock (collapsible to a timer pill) that stays up while you move
  between console pages, instead of hanging up when you leave the agent page. The dock now ends the call
  when the agent leaves, when a reconnect fails, or when the tab comes back to find the room gone, and shows
  *Reconnecting…* in between; it no longer stays on "live" after the call ended. Closing the browser tab
  hangs up ([KAP-40](https://linear.app/kapil-rohilla/issue/KAP-40/voice-test-call-drops-on-tab-switch-and-panel-stays-live-after-hang-up)).
- The *Test chat* text simulator failed on every message because its default model,
  `gemini-2.5-flash`, has been retired by Google. `SIM_LLM_MODEL` now defaults to `gemini-3.6-flash`
  ([KAP-36](https://linear.app/kapil-rohilla/issue/KAP-36/simulator-replace-retired-gemini-25-flash-default-try-it-test-call)).
- *Suggest fixes* refused voice test calls (`web-…` rooms) with "This call didn't run on a published agent."
  A voice test talks to the agent's draft, so its fixes are now suggested against that agent's draft
  ([KAP-39](https://linear.app/kapil-rohilla/issue/KAP-39/im-receiving-issue-while-using-suggest-fixes-from-call-audit-scoring)).

## [0.1.0] - 2026-11-11

First open-source release, as **Dialtone** (previously the internal project `ai-calling`)
([KAP-18](https://linear.app/kapil-rohilla/issue/KAP-18/open-source-as-dialtone-remove-carrum-specific-code-restructure-add-a), [#14](https://github.com/Kapilrohilla/ai-calling/pull/14)).

### Added

- Install-wide **project name**, shown in the console's sidebar, sign-in page and tab titles. Defaults to
  "Dialtone"; Django superusers change it in the console under Settings → General (`GET`/`PATCH
  /api/instance/`). `DIALTONE_PROJECT_NAME` sets the starting value.
- OpenAPI schema of the server API at `/api/schema/` (drf-spectacular), committed as `docs/openapi.json`.
- `seed_demo` management command: a demo agent, workflow and knowledge for the fictional Northwind Car
  Rentals, so a fresh install has something to try. Example script and knowledge in
  `examples/car-rental-agent/`.
- `AGENT_COMPANY_NAME`, `AGENT_NAME_PRONUNCIATION` and `AGENT_CONSENT_LINE` worker settings, used when the
  published agent doesn't set its own company, pronunciation or consent line.
- Documentation site (`docs/`, Fumadocs) published to <https://kapilrohilla.github.io/dialtone/>, with a
  generated API reference.
- Community files: Apache-2.0 license, contributing guide, code of conduct, security policy, issue and
  pull request templates.
- GitHub Actions: CI (`scripts/ci-check.sh`), container images on tags
  (`ghcr.io/kapilrohilla/dialtone-agent`, `-server`, `-console`) and docs deployment to GitHub Pages.

### Changed

- Renamed the project to Dialtone. Company and persona names are no longer hard-coded: they come from the
  published agent or the worker's environment.
- Restructured the repository: the Django app moved from `dashboard/` to `server/`; the compose file, VM
  bootstrap, deploy scripts and Terraform moved to `deploy/` (`.env` stays at the repo root; `make`
  targets pass `-f deploy/docker-compose.yml --env-file .env`).
- Compose project is now `dialtone`, and the app services are `dialtone-server`, `dialtone-console`,
  `dialtone-agent` and `dialtone-agent-sim` (previously `dashboard`, `console`, `agent`, `agent-sim`).
- `make deploy` defaults to `VM=dialtone` and the `~/dialtone` checkout, and needs `GCP_PROJECT` (no
  default). The daily retention timer is now `dialtone-purge`.
- `create_member` and `seed_demo` default to the only workspace instead of a hard-coded slug.
- The README is now a short overview; the full documentation moved to the docs site.

### Removed

- Internal tooling and company-specific content that doesn't belong in an open-source project.

### Upgrading from ai-calling

Existing installs keep their data (call history, Redis, recordings) as long as Docker Compose keeps
using the old volume names:

1. Set `COMPOSE_PROJECT_NAME=ai-calling` in the VM's `.env` to keep the existing volumes. `make deploy`
   adds it for you when the old volumes exist.
2. Deploy with `REMOTE_DIR=ai-calling` (the checkout stays in `~/ai-calling`):
   `make deploy GCP_PROJECT=<project> REMOTE_DIR=ai-calling`. The deploy removes the containers with the
   old service names.
3. Once, on the VM: `sudo REMOTE_DIR=ai-calling deploy/bootstrap-server.sh` to replace the old
   `ai-calling-purge` timer with `dialtone-purge`.
4. Run the migrations (the server also runs them when it starts):
   `docker compose -f deploy/docker-compose.yml --env-file .env exec dialtone-server python manage.py migrate`.

[Unreleased]: https://github.com/Kapilrohilla/dialtone/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/Kapilrohilla/dialtone/releases/tag/v0.1.0
