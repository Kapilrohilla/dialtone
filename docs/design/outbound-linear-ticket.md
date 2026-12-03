**Title:** Outbound calling and campaigns: agents place calls and work through contact lists

**Labels:** Feature · **Project:** Dialtone · **Priority:** High

## Why

Dialtone only answers calls today. Most Indian voice-AI buyers want outbound too: renewals, EMI and payment
reminders, lead qualification, feedback calls. The agent already takes a lead record as dispatch metadata
and has dispositions, recording, webhooks and transfer, so the missing pieces are placing a call, a dialer
that decides who to call and when, and console pages for campaigns.

## Scope

### Phase 1: one outbound call
- Outbound SIP trunk per phone number (`lk sip outbound create`), stored in **Settings → Phone numbers**,
  with a test call.
- The agent places the call itself: the server dispatches it to room `out-<attempt_id>` with
  `{agent_id, phone, lead, attempt_id}`; the entrypoint calls `create_sip_participant(..., wait_until_answered=True)`
  and reports SIP failures (busy 486, no answer 408/480, failed 5xx).
- Load the agent config by `agent_id` on outbound calls (today `load_config(called)` uses the dialled number).
- Outbound greeting: the agent speaks first, names itself and the company and says why it is calling.
- `Call.direction` (inbound/outbound) and an optional link to the attempt; direction filter in Call history
  and Live calls.
- **Call now** on the agent page and `POST /api/calls/outbound`.

### Phase 2: campaigns
- Models: `Campaign`, `CampaignContact`, `CallAttempt`, `DoNotCall`.
- New-campaign wizard: Basics → Contacts (CSV upload, column mapping, validation) → Schedule (calling days
  and hours in IST, pacing) → Retries → Review.
- Dialer: its own process (`manage.py run_dialer`, a compose service). Every few seconds it takes running
  campaigns inside their window and claims contacts with `FOR UPDATE SKIP LOCKED` up to the campaign and
  trunk channel limits. It also clears stuck attempts and completes finished campaigns.
- Retries by result (no answer, busy, failed).
- Campaign pages: list, overview (running/paused/scheduled/outside hours/completed/auto-paused), Contacts,
  Calls, Settings, pause and stop.

### Phase 3: production-ready
- Voicemail detection (a `voicemail_detected` tool) and opt-out (a `do_not_call` tool writing to the
  workspace's Do-not-call list).
- Retries by disposition, scheduled callbacks from `callback_at`, handoff to a person.
- Do-not-call list page and NCPR scrubbing through the SIP provider for promotional campaigns.
- Analytics tab (funnel, answer rate by hour, attempts to connect, cost per answered call), budget limits.
- Webhook events: `call.attempt`, `campaign.started|paused|completed`, `contact.opted_out`, `callback.due`.

## Compliance (India)
- Calls only between 09:00 and 21:00 IST, enforced by the calling window.
- Promotional calls: 140-series number and NCPR scrub; transactional/service: 1600-series where required.
  Confirm both with the SIP provider.
- Identity and recording-consent line on every call; opt-out honoured at once.

## Designs
Stitch project "Dialtone AI Agent Console": all three phases with their states (empty, loading, errors,
paused, etc.). Prompts and the state list: `docs/design/outbound-stitch-prompts.md`.

## Open questions
- Which SIP provider carries outbound (Exotel, Plivo, Twilio, Tata)? This sets caller ID, number series,
  DND handling and the channel cap.
- Promotional, transactional, or both at launch?

## Done when
- Phase 1: a call placed from **Call now** rings a real phone through the outbound trunk, runs the
  published agent with the lead record, records, sets a disposition and shows as Outbound in Call history;
  busy, no-answer and failed calls are reported.
- Phase 2: a 100-contact CSV campaign runs within its window at the set pacing, retries per the rules,
  survives a dialer restart and can be paused, resumed and stopped.
- Phase 3: voicemail, opt-out, callbacks, Do-not-call/NCPR, analytics and the new webhook events work end
  to end.
