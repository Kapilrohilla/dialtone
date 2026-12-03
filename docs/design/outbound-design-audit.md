# Outbound designs: Hallmark audit

Stitch project "Dialtone AI Agent Console", 66 outbound screens (plus one stray "Dashboard" from the first
prompt). Exported each screen's HTML from Stitch, ran `sloplint --scope app --genre modern-minimal`, and
rendered screens in a browser for the judged gates. App scope: a console screen, so the marketing gates
(hero, fold, word budget, sections) do not apply.

## Read
- **For:** ops and telecalling leads running outbound calls; the one action is starting and steering a
  campaign safely.
- **Works and stays:** the tokens (every colour and font goes through the Tailwind token config; no literal
  colours, no gradients, no tracked-caps labels, no heavy shadows); the Saffron palette with restrained
  accent; dense tables; the analytics heatmap; complete state coverage (empty, loading, error, paused,
  blocked) and every requested piece of content is present.
- **Reads as generated:** "·"-joined meta strings; dots inside status pills and headings; mono used for
  plain labels; cards nested in cards on Analytics.
- **Broken:** overlay screens drawn on a trimmed sidebar; a grey placeholder instead of the real contacts
  table behind the contact slide-over.

## Findings

| Tier | Gate | Where | Finding | Fix |
|---|---|---|---|---|
| Floor | 10 / 63 | 18 screens, plus sidebar on 42 | Middle-dot meta strings: "Ops Lead · Bengaluru", "AGT-07 · Published v7", "14:32 IST · Service", "Outbound lease renewal reminders · Hindi & English · Calling hours…", "Attempt 1 · No answer", "dec_renewals.csv · 5,214 rows" | Line breaks, separate columns or a comma |
| Floor | 10 | Status pills and headings on most campaign screens | Decorative dots ("● Running", "● Calling now") | Text-only pills; the word carries the state |
| Floor | 11 | Analytics: populated | Cards inside a card (funnel tiles inside "Call funnel", two tiles inside "Cost") | One panel, inner figures divided by hairlines |
| Reflex | 64 | Top bar, progress captions, panel captions | Mono on plain labels ("Calls today vs window…", "8 / 10 channels active") | Body face; mono only for numbers, phone numbers, IDs, times, SIP codes, field keys |
| Reflex | 19 | Empty table cells, some copy | "—" as a value and in copy | "Not started" / blank; commas or colons |
| Fix | shell | 11 overlay screens (dialogs, slide-overs) | Sidebar trimmed to 4 to 6 items | The same 11-item sidebar as every other screen |
| Fix | shell | 4 contact slide-overs | "Contacts table (5,000 rows)" placeholder behind the overlay | The real contacts table, dimmed |
| Finish | F1 / F2 | 10 / 4 screens | Straight quotes in transcript quotes; "..." | “ ” and … |
| Finish | 19 | Analytics: not enough data | Buzzword "unlock" | Plain words |

## For the build, not the mock-up
Stitch's HTML has no `:focus-visible`, `:active` or `:disabled` styles, no `overflow-x: clip`, and uses
`animate-ping/pulse/spin` without `motion-reduce`. These are implementation rules (Floor 4, 6, 7): the real
console components must carry them; they are not fixed in Stitch.

## Drift from the real console (found after the user asked about the agent tabs)
The first prompts described existing pages from assumption instead of the code. Corrected against
`console/src`:

| Area | What the designs showed | The real console |
|---|---|---|
| Agent page | Tabs (Overview, Script, Workflow, Knowledge, Settings, Versions) and stat cards | No tabs: TopBar "Agents › name › Script", status chip, save status, Test chat, Voice test, Publish; script document left; side panel right (Workflow, Voice, Personality, Behaviour, Knowledge, Disposition list, Versions, Audit fixes, Advanced). **Call now** goes beside Voice test. |
| Sidebar | User block "Priya Sharma, Ops Lead · Bengaluru" | Brand block (logo or initials, project and workspace name); footer: Documentation, Support, Dark mode switch, Log out. Count chips on Live calls and Caller questions. |
| TopBar | Clock and meta on the right ("14:32 IST · Service") | Breadcrumb and h1 left; right: optional quiet status, secondary, one primary. |
| Settings | Subnav General, Team, Phone numbers, Calls, AI models, Caller questions | Profile, General, Team, Call handling, Caller questions, AI models, Phone numbers, Appearance, Billing (Soon); **Do not call** is the new item. Phone numbers table: Number, Line, Answered by; "Numbers are set up by your admin." |
| Live calls | A table with Listen and Take over | Two panes: calls in progress (phone, timer, city, mood) and detail (Transfer to a telecaller, End call, live transcript, Details). Outbound adds a direction and campaign line. |
| Call history | Custom columns | When, Caller, Disposition, Mood, Score, Duration, Summary; filters Phone number, Disposition, Report group, Agent, Score, More filters. Outbound adds Direction and Campaign. |
| Webhooks | Grouped events with NEW pills | SlideOver "Edit endpoint": URL, Description, "Events to send" checkbox list (name in bold, description below), Signing secret, Active switch. New events join that list. |

## After the fix pass
All 66 screens were edited in place in Stitch, in seven batches: the 12 agent-page screens (rebuilt on the
real editor, then the shell), Phone numbers and Call history (redrawn to the real pages), the campaign list
and wizard, the Overview states and campaign tabs, the dialogs and contact slide-overs (real contacts table
behind), the callbacks, handoff and Do-not-call screens, and Analytics, Budget, Usage, Webhooks and Live calls
(redrawn as the real two-pane page and the real endpoint slide-over).

Re-exported 37 of the 66 and re-ran `sloplint --scope app`:

| | Before | After |
|---|---|---|
| Middle-dot meta strings (63) | 11 in 27 screens | 0 |
| Dashes in copy (19) | 28 | 0 |
| Straight quotes / "..." (F1, F2) | 8 | 1 |
| Long unwrapped labels (49) | 13 | 1 |
| Agent page tabs | on all 12 | gone; real editor layout with Call now beside Voice test |
| Sidebar user block, top-bar clock | on every screen | gone; real brand block and footer |

Visually checked: Overview (running), Analytics (one panel per figure group, hairlines), the agent screens.
Not re-exported: the other 29 screens; Stitch reported each edited, but they were not checked one by one.
Left in Stitch: the stray "Dashboard" frame from the first prompt still has middle dots; it is not part
of this feature and can be deleted.
Still open for the build (not the mock-up): focus-visible, active and disabled states, `overflow-x: clip`,
reduced-motion fallbacks.
