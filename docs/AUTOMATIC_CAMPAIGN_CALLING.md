# Automatic campaign calling — 10 December 2026

## Original specification and decisions

The original 14-page specification was read completely. Page 7, “Autodialer and campaign orchestration”, requires an automatic dialer with risk/contact-history/PTP prioritization, provider-capacity pacing, borrower-local calling windows, cooldowns and daily/weekly attempt limits, suppression and consent checks. It does not prescribe a fixed number of simultaneous calls, a universal daily start time, or a campaign-status vocabulary. The implementation uses **ready** for a prepared queue that does not dial, **running** for explicit automatic telephone execution, and **paused** to stop new initiations while allowing existing conversations to finish.

Default capacity is one ongoing borrower conversation, with at least 15 seconds between automatic initiations. Capacity can be raised deliberately to match BOTH Vapi and Twilio limits. Connected human handoffs retain a slot after AI audio disconnects. Unknown/unconfirmed call requests also retain capacity until reconciled; they are never automatically assumed failed after one hour.

## Operator workflow and deployment

1. Set `CAMPAIGN_AUTODISPATCH_ENABLED=true` in the existing Render backend environment and redeploy. This is deployment permission, not an instruction to start calls.
2. Optional explicit defaults: `DIALER_MAX_CONCURRENT_CALLS=1`, `DIALER_MIN_INTERVAL_SECONDS=15`. Leaving these absent uses those values. Do not change Vapi keys again or create SIP resources.
3. Select **Telephone calls** in the console. Browser mode does not dispatch telephone calls.
4. Open GenZ (or another populated, eligible campaign) and press **Start automatic calls**. The server persists **running**, enables the existing automatic-dispatch control and audits the action. It does not claim that a call has already connected.
5. The worker checks every 15 seconds, chooses due contacts in priority order and initiates at most one call per poll while respecting the concurrency ceiling. A contact with no next-contact time is due immediately, subject to its local calling window and other gates. A future next-contact time is honored. Due ordinary borrower callbacks can override the normal membership cadence; booked specialist callbacks are not substituted with AI calls.
6. **Pause campaign** stops new initiations. **Refresh queue** preserves a running campaign instead of silently changing it back to ready. Switching to browser mode also stops new telephone initiations; an existing running campaign can resume when telephone mode returns.

The backend must remain running for unattended dialing. A sleeping Render free instance cannot execute an in-process timer; use an always-on service for campaigns that must continue when nobody has the frontend open. No hosting-plan purchase or deployment-environment change was made by this task.

For the confirmed GenZ team cohort, explicit campaign start authorizes only active, internally verified contacts whose stored `browser_team:` participant ID matches the active team registry record and exact phone number. Twilio recipient verification is still checked before dispatch. This does not change their synthetic mortgage provenance, stored production consent, or carrier-hygiene evidence. Generated random scenarios and the original reference accounts remain excluded. Ordinary servicing accounts retain production authorization, destination approval and normal business/consent checks.

## Implementation and failure handling

- `apps/backend/src/jobs/CampaignDialer.ts`: automatic worker, priority ordering, per-call canonical assistant configuration, 13 signed function/end-call tools, recording/summary configuration, fresh eligibility, Twilio approval, atomic cross-worker reservations, pacing/capacity, callback handling and provider acknowledgment recording.
- `jobs/index.ts`: starts the worker only in the main server process; tests never start background timers.
- `AuthorizedTelephone.ts` and `EvaluationService.ts`: scoped confirmed-team campaign authorization, configurable telephone capacity and persistent unknown-attempt holds. All other gates remain authoritative.
- `routes/operations.ts` and `index.ts`: explicit start and worker-status APIs; the old `running -> ready` coercion is removed. Queue preparation remains non-dialing.
- `DurableJobScheduler.ts`: prepared initial jobs and callbacks belonging to a running campaign cannot independently duplicate calls owned by the automatic worker.
- `BrowserConversationReceipt.ts` and signed telephone end-of-call handling: provider no-answer/busy/voicemail outcomes do not become a fabricated identity failure; a final report closes the attempt and releases capacity. Unanswered telephone outcomes also create the local servicing record even though an unanswered call cannot invoke log_disposition.
- `OperationsConsole.tsx`: one Start action, Pause, deployment/mode blockers, worker/capacity details, last-scan contact blocking reasons and a lightweight running-campaign refresh every 15 seconds.

Successful provider acknowledgment updates the attempt, conversation provider ID, membership last/next-contact times and attempt count. Ordinary recurrence follows the greater of the membership cadence, configured cooldown and four hours, with a bounded hour offset across attempts. Current gates are checked again before provider dispatch. A pause, contact change, removed membership, DNC or cancellation detected before dispatch prevents the call. A provider timeout/uncertain acknowledgment is held for review; a definite rejection also pauses that membership rather than hammering the paid endpoint each poll. A callback marked dispatched means a call was requested, not that the borrower answered. No call is claimed connected merely because the provider accepted it.

No schema migration or shared Neon data rewrite was required. Neither GenZ nor global paid channels were started during implementation.

## No-cost verification and observed deployment state

The live Vercel frontend was loaded in headless Chromium with all non-read requests blocked. It fetched the new assistant ID from Render and had zero page errors. Render's read-only integration config independently matched both the new assistant ID and public key in local configuration. A private-key GET of the new Vapi assistant matched model, voice, transcriber, recording/artifact plan, opening and authenticated webhook settings saved during migration. The deployed signed callback route was reachable and correctly rejected a nonexistent session without creating a conversation or invoking tools. All 13 tool definitions are generated per authorized session; they are not account-scoped MCP resources. This checks configuration/wiring, not paid live audio quality.

At inspection GenZ was **ready**, with three active memberships ending 4331, 2663 and 2246. Render was in **BROWSER_TESTING**, with automatic dispatch disabled by both runtime setting and deployment ceiling. Thus it was not running automatic calls. Read-only Twilio checks passed trial-recipient verification for all three; 2246 initially timed out and passed on a later read-only check. The older single-number authorization explained why only 4331 previously passed telephone eligibility. No GenZ member or shared setting was modified by these checks.

The new start/pause screen was checked against fully mocked API traffic using `scripts/check-campaign-controls.ts`: Start selects the automatic endpoint, running hides Start, Pause persists, browser mode disables telephone start, and there are zero page errors/provider requests. The browser check caught and removed a duplicate Start button before publication. A first combined test run also exposed an operational-settings leak in the new test fixture; the fixture now restores its previous settings and the disposable test baseline was restored. The corrected combined checks passed. Existing unrelated broad-suite failure inventory is not claimed resolved.

Focused tests use only `.env.test` / localhost `delinquency_disposable_test` and mocked Vapi/Twilio calls. Production builds and final test counts are reported in the chat. Live dialing, carrier audio and actual assistant conversation behavior have deliberately not been exercised.

Validation results: 107 focused backend tests passed (539 assertions), 95 existing workflow tests passed (391 assertions), and 15 frontend tests passed (50 assertions). The final targeted outcome check passed 31 tests / 115 assertions. Full contracts/backend/frontend builds and the standalone frontend mirror build passed with only the existing bundle-size warning. The mocked browser campaign-control check passed with two mocked mutations, zero page errors and zero provider requests.

An additional signed hosted callback probe using an existing completed session returned HTTP 200 with no-action message type. The session updatedAt remained unchanged; zero tools, calls or SMS were requested. This verified actual hosted callback authentication in addition to rejection of unknown sessions.


## Later 10 December — deployment permission and servicing-form repair

Read-only hosted check confirmed `CAMPAIGN_AUTODISPATCH_ENABLED=true` was loaded after the operator's Render redeploy. Voice mode remained BROWSER_TESTING, runtime automatic dispatch remained off, worker was disabled with no last automatic attempt, and GenZ remained ready. Thus the Start button was intentionally disabled by the voice-mode gate, not by a failed Render setting. The UI now shows that specific reason directly above the member table and on the disabled control; ready is labeled not calling. No voice-mode, campaign-state or dispatch-setting mutation was made during this check.

A read-only in-memory preview of the running authorization path found all three GenZ numbers Twilio-verified. Contact ending 4331 passed business eligibility at inspection. Contacts 2663 (37 DPD) and 2246 (31 DPD) were outside GenZ's current 1–30 DPD scope. These are time-sensitive observations, not permanent account classifications. Their DPD values and campaign bounds were not altered. No automatic telephone attempts existed after the check.

The servicing-save error `c is not defined` came from three validation branches in the shared updateAccountAndEvaluate helper incorrectly calling route-scoped c.json. The servicing form's retained full-loan values also included the unchanged account timezone, which incorrectly invoked the timezone-correction reason requirement. The helper now throws a typed validation error, handlers map it to 400/422, and unchanged timezone values do not count as calendar corrections. A real timezone change still requires valid IANA data and correction evidence. A DPD edit without an account calendar returns a useful 422 before writes.

Seven new disposable-database regressions cover the complete retained form, unchanged timezone, invalid timezone, missing calendar, missing correction evidence, documented correction and the legacy endpoint. Combined account/campaign/operations checks passed 40 tests / 154 assertions. Frontend tests passed 15 / 50 assertions. The fully mocked browser check verified the disabled explanation and mode lockout with zero page errors/provider requests. Full builds passed with the existing bundle-size warning. The first local-browser attempt could not reach a preview started inside the network sandbox; restarting that temporary preview at the same permission level resolved the test setup issue. Shared Neon records were not edited to test saving.


## Human transfer and editable order follow-up

Read-only provider inspection found the latest transfer attempted four representatives and its last leg (4331) was canceled after about two seconds, duration zero. No conference joined. This proves cancellation before a completed transfer, not that extending the 25-second configured ringing timeout alone would fix it. The exact cancellation initiator was not established. New Human Review transfer history lists attempted representatives in order and final state; it distinguishes attempts from connections. Human routing uses ascending routingRank (0 precedes 40), whereas campaign risk uses descending scores.

New browser sessions require an explicit confirmed audio mode before a helper can be dialed; the transfer choice panel stays visible and explains that choosing alone makes no call. The existing transfer cannot change audio mode after dialing starts. Existing-session compatibility is retained.

Campaign queue controls persist a complete active-member permutation as an append-only campaign_queue_order configuration event. The workspace and automatic dialer read the same saved order. New/unlisted members fall back to risk ordering after explicitly ordered members; eligibility, due times and capacity are never bypassed. No schema migration or live campaign reorder was performed during development.

Cancellation now records its application reason rather than retaining the misleading prior retry message. Session-end cancellation is distinguished from explicit operator/tool cancellation; this improves future diagnosis without rewriting historical records.

Verification: 48 focused tests passed before this diagnostic addition, including confirmed browser choice and persistent queue-order API validation. The availability test fixture was moved away from the reservation created by an earlier fixture; production availability rules were unchanged. No paid calls or SMS were made.

Final verification: 63 tests passed, zero failed across seven focused backend/frontend files (234 assertions). Full contracts/backend/frontend build and standalone CompFront build passed; Vite retained its existing large-chunk warning. These checks do not establish real carrier delivery or a completed live human audio bridge.

## 11 December — correction after the 12:20 conversation

The preceding UI-confirmation decision is superseded: browser participants choose their human-transfer audio by voice after agreeing to human help, not through a pre-call banner/button. The transfer tool accepts explicit audioMode and audioChoiceConfirmed arguments and stores borrower_voice provenance. A missing choice returns choice_required, not representative unavailability. The UI continues preparing browser audio silently and displays actual transfer status once dialing starts.

The original 14-page specification was re-read. It supports hardship specialist callbacks (page 9), but contains no staff timetable or quarter-hour slot requirement. The legacy-named get_specialist_availability tool now resolves the requested local time, including 12:25, without a staff calendar. New specialist callbacks save the preferred exact time, a human review case and awaiting_staff work; they are requests, not guaranteed appointments or automatic human calls. Historical callback records and reservations were preserved.

Root cause of unsolicited SMS warning: get_borrower_context instructed the agent to explain disabled SMS, conflicting with the natural-conversation policy. Context instructions and the runtime prompt now defer those limitations until a payment-method question. Role instructions explicitly describe outbound early-stage delinquency servicing, reason/ability-to-cure capture, protected handling and structured outcomes. The prompt directs representative-name questions to staffName, rather than re-identifying the borrower.

Verification: 77 focused backend/frontend tests passed (320 assertions), including spoken audio choice, rejection of an unconfirmed choice, exact 12:25 resolution, and API persistence of specialist callback requests without calendar reservation. Full project and standalone frontend builds passed with the existing Vite chunk-size warning. No live calls, SMS or model inference tests were made. Vapi prompt-only update saved 59,160 characters with exact readback and preserved all non-prompt settings; delayed persistence is checked separately. No database migration was necessary.

## 11 December — eligibility remediation and two callback workflows

Future callback records no longer block voluntary browser conversations. The blocked eligibility panel is also displayed directly on Conversations and exposes audited account-flag editing, contact/consent/restriction review, and cancellation of an ordinary scheduled callback. Existing specialist requests are preserved rather than deleted to unblock browser testing.

Automatic borrower callbacks and specialist requests now have explicit shared classification. A due busy-borrower callback precedes the ordinary saved queue and overrides preferred contact hours/minimum cooldown, while configured contact-hour policy, caps, suppression, timezone, provider authorization and telephone/autodispatch permissions remain. The durable scheduler delegates ordinary callbacks to the paced campaign worker rather than using a second dispatch path. Unassigned SPECIALIST_CALLBACK rows are explicitly excluded from automatic dispatch (previously assignment alone was used to distinguish human work). Human jobs remain awaiting_staff even when erroneously claimed.

Servicing Records now contains an urgent human-callback inbox with requested time, timezone, borrower reason and staff responsibility. Sidebar unread count refreshes every 15 seconds and after saved actions. Opening a request appends an urgent_servicing_read audit acknowledgment keyed to its contents; refresh preserves read status, while an edited request becomes unread again. This is local servicing evidence, not a claim of external delivery. No schema migration or production callback cancellation was performed.

Verification: 120 focused tests passed, zero failed (401 assertions). Checks cover due-callback priority, preferred-hours/cooldown exception with calling-hour enforcement, specialist exclusion when unassigned, urgent read/reopen behavior, and human-transfer phone/browser branches with mocked providers. Full and standalone frontend builds passed with the existing chunk-size warning. Zero paid calls/SMS were made. Vapi prompt-only PATCH saved 60,045 characters with exact immediate readback, preserving non-prompt settings; delayed verification is performed before completion.
