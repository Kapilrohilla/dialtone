# Outbound calling & campaigns — Stitch prompts

One Stitch project, "Dialtone — Outbound". Paste the **Design system** block first (or prepend it to each
prompt), then one prompt per screen. All screens are desktop web, 1440 wide.

## Design system (prepend to every prompt)

> Desktop web app "Dialtone", a self-hosted console for AI phone agents. Calm, dense, editorial admin UI, not
> flashy. Warm off-white page #FBF9F5, white panels #FFFFFF with 1px borders #E4DFD6, 8px radius, no heavy
> shadows. Left sidebar 240px on #F3F0EA with logo "Dialtone" and nav: Dashboard, Agents, Workflows, Knowledge
> base, Caller questions, Dispositions, **Campaigns** (new, between Dispositions and Live calls), Live calls,
> Call history, Integrations, Settings; user menu in the footer. Top bar with breadcrumbs. Text ink #1E1A16,
> secondary #4A443D, muted #6E675F. Primary button saffron fill #F2B544 with dark ink #2A1F0B. Status pills:
> amber #8A5800 on #FBEFD6, blue #2F6DB5 on #E6EEF8, green #2E7D4F on #E5F3EA, red #B4412F on #F9E4E0. Font
> Hanken Grotesk, 15px body, h1 24px medium; JetBrains Mono for phone numbers, IDs and durations. Lucide icons.
> Indian context: phone numbers like +91 98XXX XXXXX, names like Ramesh Kumar, Priya Sharma, cities Pune,
> Jaipur, Lucknow; times in IST.

## Phase 1 — one outbound call

**1. Agent page — "Call now" dialog.**
> Agent detail page for "Northwind Rentals — Renewals" (tabs: Overview, Script, Workflow, Knowledge, Settings,
> Versions) dimmed behind a centered 480px dialog "Call a number". Fields: Phone number (+91 prefix, mono),
> Name (optional), "Lead details" key–value rows (city: Pune, plan: Monthly, renewal_date: 12 Dec) with "Add
> field", Call from (select: +91 80 4718 2200 · Exotel), Version (Published v7). Note: "The agent will say it's
> calling from Northwind and that the call is recorded." Buttons: Cancel, primary "Call now" with phone icon.

**2. Agent page — outbound call in progress dock.**
> Same agent page, with a floating call dock bottom-right (360px panel): "Calling +91 98201 45567 · Ramesh
> Kumar", state stepper Dialing → Ringing (active, pulsing) → Answered, elapsed 00:14 mono, buttons "Open live
> call" and red "Hang up". Show a second variant of the dock below it: "No answer · SIP 480" with "Try again".

**3. Settings → Phone numbers with outbound.**
> Settings page, left settings subnav (General, Team, Phone numbers [active], Calls, AI models, Caller
> questions, Do not call). Table of numbers: Number (mono), Provider, Inbound agent, Outbound (pill "Enabled"
> / "Inbound only"), Caller ID series (1600xx / 140xx / regular), Channels (e.g. 10), status. A right slide-over
> "Outbound trunk for +91 80 4718 2200": SIP address, transport (UDP/TCP/TLS segmented), username, password,
> max concurrent channels, number series select, "Send test call" button, Save.

**4. Call history with direction.**
> Call history table with a new Direction column (icons: arrow-down-left "Inbound", arrow-up-right "Outbound"),
> filter chips at top: All / Inbound / Outbound, Campaign filter dropdown. Columns: Time, Direction, Number,
> Agent, Campaign (e.g. "Dec renewals"), Duration, Disposition pill, Mood. 12 rows of realistic data.

## Phase 2 — campaigns

**5. Campaigns list.**
> Campaigns page, h1 "Campaigns", primary "New campaign". Summary strip: Running 2, Scheduled 1, Calls today
> 1,284, Answer rate 41%. Table: Name, Agent, Status pill (Running green, Paused amber, Scheduled blue,
> Completed grey, Draft outline), Progress bar with "3,120 / 5,000 contacts", Answered %, Calling window
> ("Mon–Sat · 10:00–19:00 IST"), Last activity, row menu (Pause, Duplicate, Export CSV).

**6. New campaign — step 1 Basics.**
> Full-page wizard with left vertical stepper: 1 Basics (active), 2 Contacts, 3 Schedule, 4 Retries, 5 Review.
> Form: Campaign name, Agent (select with version "Published v7"), Call from (number select showing channel
> count), Purpose (radio cards: Transactional / Service — "existing customers, updates"; Promotional —
> "offers; DND scrubbing and 140-series required"), Description. Footer: Cancel, "Save draft", primary "Next".

**7. New campaign — step 2 Contacts (CSV mapping).**
> Wizard step 2 active. Uploaded file chip "dec_renewals.csv · 5,214 rows". Column mapping table: CSV column →
> Dialtone field (phone → Phone (required), full_name → Name, city → Lead field "city", plan → Lead field
> "plan", "skip" option). Preview of first 6 rows. Validation panel: 5,000 ready, 142 duplicates removed, 61
> invalid numbers (download), 11 on your Do-not-call list. Note that lead fields reach the agent as the lead
> record. Buttons Back / Next.

**8. New campaign — step 3 Schedule.**
> Wizard step 3. Start (date+time) and optional end date, timezone "Asia/Kolkata". Calling window: weekday
> toggle pills Mon–Sun (Sun off), time range 10:00–19:00 with a warning hint "Promotional calls must stay
> within 09:00–21:00". Pacing: Max calls at once slider (8 of 10 channels), estimated finish "~3 days". Small
> 24h timeline bar showing the window shaded.

**9. New campaign — step 4 Retries (basic).**
> Wizard step 4. Max attempts per contact (stepper: 3). Rules table: No answer → retry after 2 h; Busy → 30 min;
> Failed / unreachable → 4 h; Answered → stop. "Don't retry the same number twice in one day" switch.

**10. New campaign — step 5 Review & launch.**
> Wizard step 5. Summary cards for each step with "Edit" links, total contacts 5,000, estimated minutes and
> cost range, compliance checklist with green ticks (calling hours, identity line, recording consent,
> opt-out tool on). Buttons: "Save as draft", "Schedule", primary "Start now".

**11. Campaign detail — Overview (running).**
> Campaign "Dec renewals" header with status pill Running, buttons Pause, Stop, more menu. Tabs: Overview
> (active), Contacts, Calls, Analytics, Settings. Big progress bar 3,120 / 5,000. Live tiles: Calling now 8,
> Answered 1,276, No answer 1,402, Busy 211, Voicemail 98, Opted out 17, Pending 1,880. Outcome breakdown
> stacked bar by disposition (Renewed, Callback, Not interested, Wrong number). Live calls mini-list with
> waveform icons, numbers and elapsed time. "Next window opens Mon 10:00" banner when outside hours.

**12. Campaign detail — Contacts tab + contact slide-over.**
> Contacts tab: filters (status, last result, attempts, disposition), search by number/name, table with
> Phone, Name, Status, Attempts "2/3", Last result, Next attempt time, Disposition. Right slide-over for "Priya
> Sharma +91 99876 54321": lead fields, attempts timeline (Attempt 1 Mon 10:42 No answer SIP 480; Attempt 2 Mon
> 13:05 Busy; Attempt 3 Tue 11:20 Answered 3:12 → "Callback requested", with play-recording and "Open call"),
> actions "Call now", "Mark done", "Add to Do-not-call".

## Phase 3 — production-ready

**13. Retry rules by disposition and callbacks.**
> Campaign Settings → Retries, advanced. Two sections. "When the call isn't answered": No answer, Busy,
> Voicemail (retry next day, leave message toggle with message text), Failed. "When the call is answered, by
> disposition": rows from the agent's disposition list (Callback requested → "at the time the caller asked,
> from field callback_at", Not interested → stop, Wrong number → stop & mark invalid, Call dropped → retry in
> 15 min). Each row: action select (Stop / Retry after / Callback at captured time / Hand to person) and delay.

**14. Callbacks queue.**
> Page "Callbacks" (sub-page of Campaigns). Calendar-strip for today/tomorrow plus a table: Due time, Contact,
> Campaign, Requested in call (link with transcript quote "kal shaam 6 baje call karna"), Assigned to (AI agent
> or a team member), Status (Due, Overdue red, Done). Bulk "Assign to person".

**15. Settings → Do not call.**
> Settings subnav with "Do not call" active. h1 "Do-not-call list", explanation line. Actions: "Add numbers",
> "Upload CSV", Export. Toggle card "Check the national DND registry (NCPR) before promotional calls" with
> provider status "Exotel scrub · connected". Table: Number, Source pill (Caller asked — with link to the call,
> Upload, Added by Kapil, NCPR), Reason, Added on, remove action. Counter: 1,942 numbers.

**16. Campaign detail — Analytics tab.**
> Analytics tab: funnel (Dialed 3,120 → Connected 1,374 → Talked > 30s 1,051 → Positive disposition 412),
> answer-rate heatmap by weekday × hour (10:00–19:00), attempts-to-connect bar chart, average talk time,
> transfer rate, mood trend, cost card (minutes, ₹ telephony + ₹ AI, ₹ per answered call, ₹ per success).

**17. Integrations → Webhooks with campaign events.**
> Webhook endpoint editor slide-over, events checklist grouped: Calls (call.disposition, call.audit,
> call.attempt — new), Campaigns (campaign.started, campaign.completed — new), Contacts
> (contact.opted_out — new). Sample payload preview for call.attempt in a mono code block.

## Every state, per screen

Batches sent to Stitch (one prompt each, same project):

| Batch | Screens and states |
|---|---|
| A | Call now dialog: filled; validation errors (invalid number, number on Do-not-call, outside calling hours warning); no outbound number set up (empty state linking to Settings → Phone numbers); submitting |
| B | Call dock: dialing; ringing; in call (live transcript snippet, mood); ended with disposition; no answer (SIP 480); busy (486); failed (trunk error 503); voicemail detected |
| C | Phone numbers: no numbers yet (empty); outbound trunk slide-over with test call success and failure; call history filtered to Outbound with empty result |
| D | Campaigns list: first-run empty state; loading skeleton; populated; filter with no results |
| E | Wizard step 2 Contacts: upload dropzone; parsing progress; mapping with "no phone column" error; validation summary; file too large error |
| F | Wizard steps 1, 3, 4, 5 (Basics, Schedule, Retries, Review) incl. promotional purpose blocked because the number isn't 140-series |
| G | Campaign detail Overview: running; paused; scheduled (countdown); outside calling window; completed (summary); trunk down error banner (auto-paused) |
| H | Pause / Stop confirmation dialogs; edit-settings-while-running warning; Calls tab; Contacts tab empty filter |
| I | Contact slide-over with attempts timeline; exhausted contact; opted-out contact |
| J | Retry rules by disposition; Callbacks queue (populated, overdue, empty) |
| K | Do-not-call list (populated, empty, CSV upload with result); NCPR scrub connected / not connected |
| L | Analytics tab (populated, not enough data yet); budget limit reached banner; webhook events editor |
