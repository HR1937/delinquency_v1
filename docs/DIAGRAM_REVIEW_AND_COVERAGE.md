# Diagram review and implementation evidence — 26 November 2026

All four diagrams in the supplied attachment were read in full and compared with the original 14-page requirements specification. The diagrams are useful implementation interpretations, not a replacement specification.

## Corrections and distinctions

- DPD means **days past due**. Account calendar dates use `loans.servicing_timezone`, initially taken from one unambiguous active primary contact. The operator's India timezone does not control a New York account. Missing/ambiguous account calendar metadata is not silently replaced with the operator timezone.
- DPD is a dated servicing snapshot, not necessarily the difference from `next_due_date`. A next installment due date does not prove which unpaid installment established delinquency. Migration 009 anchors the DPD that was actually present at migration time; it does not reconstruct earlier history.
- Twelve gate categories produce fourteen check results because C2 is split into C2a, C2b and C2c. SCRA invokes a protected specialist hold, not an assertion of permanent ineligibility. Hardship eligibility and NSF alone are not hard exclusions.
- The diagrams' four-hour cooldown, three cycle attempts, seven-day callback horizon and two identity attempts are implementation baselines, not universal legal rules established by the PDF. The current explicitly requested name/spelling flow is a temporary exception to the source's stronger DOB/address/reference verification, with bounded clarification.
- A live answered conversation, voicemail, no answer, technical failure, refusal and a permanent DNC request remain distinct. A temporary unavailable interval or recurring weekday restriction is not permanent DNC.
- Hardship stops payment requests. It routes to a specialist or truthful fallback; it is not authority to offer a modification, settlement or newly invented repayment plan. Sending a link never establishes payment, cure or an accepted settlement.
- Browser audio and telephone calls share the servicing persona and business tools. Telephone tests remain separately authorized and audited; the generated mortgage values never become genuine operational records.
- Source sentiment labels are cooperative, neutral, frustrated, angry, distressed and confused. An undetermined result represents insufficient evidence. The system does not invent a numeric sentiment score or diagnose a person.

## Coverage by diagram

| Diagram | Implemented coverage | Evidence and remaining boundary |
|---|---|---|
| 1 — Lifecycle | Campaign preparation and membership, current deterministic evaluation, prioritization, persisted call reservation, signed tool/report callbacks, local outcomes and servicing receipts, follow-up work and audit history. | Existing workflow/membership tests; new lifecycle tests; one real authorized telephone call and requested SMS. External LOS, payment processor and staffed transfer are absent. |
| 2 — Eligibility | DPD scope, bankruptcy/litigation/deceased, loss mitigation, dispute, account/number DNC, contact readiness, consent, timezone, local calling/preferred windows, temporary restrictions, rolling contact caps/cooldown, callbacks and capacity. Rechecked before execution. | `unit/eligibility.test.ts`, `unit/browser-channel.test.ts`, membership and workflow integration tests. National DNC/carrier/litigator policy data is not a live external compliance service. The owner-scoped telephone endpoint is an explicit audited test exception, not ordinary production eligibility. |
| 3 — Conversation | Disclosures and permission; name/spelling clarification; context lookup; payment link and unconfirmed-payment handling; PTP amount/date persistence; callback; human review; dispute/legal/deceased/SCRA/DNC holds; exact temporary restrictions; closing and interruption cancellation. Canonical prompt also covers partial payment, unavailable plans, authorized third parties, language, safety, recording objection, sensitive credentials, refusal, legitimacy concerns and bounded OTHER. | New tool-effect tests exercise DNC scope, deceased/legal/dispute/SCRA, recurring restrictions, callback rejection, SMS authorization and closing prerequisites. Existing tests exercise spelling, commitments and human review. Prompt coverage alone does not prove every possible live utterance follows every branch. No live IVR or specialist handoff is claimed. |
| 4 — Post-call | Signed association, tool deduplication, transcript/summary persistence, structured output and sentiment, factual outcome, local outbox, local file delivery, callback/job linkage and deterministic retry guards. SMS callbacks require Twilio signatures and cannot regress delivered status to queued. | Existing morning/workflow tests plus lifecycle tests. Full backend suite still has the previously recorded legacy failures. External payment/LOS reconciliation and staffed escalation remain dependencies. |

## Time behavior

`ServicingClock.ts` calculates absolute calendar-day aging from `dpd_baseline` and `dpd_as_of_date`, so refreshes cannot compound increments. DST and leap days have tests. Buckets and fresh eligibility follow aged DPD. A current/zero-DPD snapshot does not invent a newly missed installment. Original seeded/generated source history is excluded from aging.

The background refresh runs every 15 seconds; account reads derive current DPD too. The console refreshes at account-local date changes. PTP records retain their promised timezone; passed dates enter `overdue_review`, not automatically `missed` or `paid`. Priority's PTP-today and calendar days since last contact use local dates. Cooldowns and rolling 24-hour/seven-day caps remain elapsed-time constraints, and callbacks, restriction intervals and link expiration remain absolute instants.

Amounts, accrued fees, interest, payment posting and next installment due dates require a servicing source. The clock does not fabricate financial updates or silently move a member into another campaign when DPD leaves its range.

## Live verification

Exactly one authorized telephone call to the confirmed contact ending 4331 was created: provider call `01a21703-ec1f-7553-b82e-d868b0d901fb`, 26 November 2026, 14:11 IST, 95 seconds, ended by the assistant. Name and explicit recording permission succeeded; a requested payment-information SMS was accepted and subsequently reported **delivered** by Twilio. Outcome `RPC_NO_RESOLUTION` correctly records that no payment was confirmed. Transcript, provider summary, sentiment and recording availability are shown in the console.

The participant said goodbye in this call. Therefore it verifies native hang-up, **not** a silent five-second closing. That path is implemented with an explicit `prepare_closing` tool and tested timer cancellation; it is not a “thank you” substring rule. No additional paid call was made to test silence. Live LLM behavior and external services still have the practical limits listed above.


## 8 December conversation repair — current evidence supersedes earlier transfer claims

All four original diagrams were accessible and reread in full. In the reported session the operator SMS switch was OFF, all staff hours ended18:00 IST before the18:27 transfer, and schedule_callback submitted2024-06-07T12:00:00+05:30 for tomorrow noon. The provider receipt confirms a past-date rejection, not an unavailable slot or horizon violation. Failed callback early returns previously bypassed normal tool history.

Repairs: backend-authoritative current UTC/local/tomorrow dates; distinct past-date/timezone/horizon errors with saved failed tool receipts; get_specialist_availability finds real configured staff slots for tomorrow/time or earliest available without reserving or dialing; schedule_callback still reserves/rechecks atomically. Transfer failure now distinguishes configured hours, provider destination approval and busy slots. Prompt preserves servicing conversation when SMS is off, explains actual reasons, distinguishes tool-generated SMS links from generic websites, treats questions about transfer as questions rather than consent, and corrects stale submitted dates without asking for an unrelated preference. Runtime SMS/office-hour settings were not silently changed. Saved canonical prompt was updated/read back with original voice/model preserved and zero calls created.

| Diagram | Verified implementation evidence | Remaining boundary |
|---|---|---|
|1 Lifecycle|Focused campaign/account/membership workflows and unique dispatch/handoff reservation tests.|General auto dispatch remains disabled; generated accounts are not real mortgage loans. Real LOS delivery is represented by Servicing Records per explicit owner direction.|
|2 Gates|Deterministic tests for scope, account exclusions, DNC, contact readiness/consent, timezone/windows, restrictions, caps/cooldown, callbacks and capacity.|National DNC/known-litigator feeds are not connected. Source-specific SCRA protection is not universal legal certification. Owner-requested name/browser and team-phone exceptions remain.|
|3 Conversation|Identity/spelling/recording consent, authorized SMS, PTP, restrictions, callback booking, human reservation and closing tests. New tests: India/NewYork local-midnight tomorrow; tomorrow-noon slot lookup; no dialing on lookup; exact past-date failure/audit; SMS-off account context remains usable.|Model utterances are not guaranteed by prompt inspection. Live two-person conference audio remains unverified. Configured staff hours are not attendance/calendar data; staff must fulfill future appointments. No real payment processor/IVR, approved-plan catalogue or independently qualified legal/bilingual routing integration.|
|4 Post-call|Provider association, duplicate handling, truthful dispositions, persisted summary/transcript, local records, callback linkage and suppression/retry tests.|External payment/LOS acknowledgement, production retention/redaction certification, complete cure/cost metrics and demographic/model-drift review remain absent. Public PoC access is an explicit owner override of production access-control expectations.|

This is a path-by-path implementation/dependency review, not a claim all branches are live end-to-end. Original specification prevails over diagrams. Focused conversation/lifecycle/handoff checks37pass185 assertions; existing workflows92pass374 assertions; builds pass. No paid call or SMS performed.
