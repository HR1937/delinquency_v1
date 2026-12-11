# Diagram review and implementation evidence — 26 November 2026

## Diagram 1 — End-to-end business lifecycle

```mermaid
flowchart TB
    A([Campaign cycle begins]) --> B[Load campaign cohort and borrower, loan, and contact records]
    B --> C[Run the complete deterministic pre-dial gate<br/>See Diagram 2 for all 12 checks]
    C --> D{All required eligibility checks pass?}
    D -- No --> E[Record exact block, suppression, or deferral reason]
    E --> F[Apply the correct servicing action<br/>Suppress, refer, remediate, or wait until eligible]
    F --> G[Update persistent contact and eligibility state]
    G --> R[Operations review and next campaign cycle]

    D -- Yes --> H[Apply context and prioritization<br/>PTP status, SCRA, hardship/NSF context, language, preferences]
    H --> I[Select highest-priority eligible record]
    I --> J[Reserve a unique attempt and prevent duplicate/concurrent dialing]
    J --> K[Initiate outbound call through the configured telephony/voice-agent path]
    K --> L[Run the governed conversation<br/>See Diagram 3 for all outcomes and permitted resolutions]
    L --> M[Process call completion and trusted provider events<br/>See Diagram 4 for exact post-call steps]
    M --> N[Persist outcome, restrictions, callbacks, compliance flags, and follow-up]
    N --> O[Update future eligibility and servicing/LOS state]
    O --> P{Does the record remain eligible for another voice attempt?}
    P -- No --> Q[Respect suppression, restriction, callback, or completed-resolution state]
    Q --> R
    P -- Yes --> S{Retry/fallback policy permits another voice attempt?}
    S -- Yes --> T[Wait for required cooldown or scheduled callback<br/>Then rerun every pre-dial check]
    T --> C
    S -- No --> U[After configured unsuccessful-attempt threshold<br/>use consented alternative channel or human-servicing queue]
    U --> R

    R --> V[Operational dashboard and human audit<br/>Outcomes, failures, exceptions, retries, and handoffs]
    V --> W([Cycle ends; state carries into the next cycle])
```

---

## Diagram 2 — Complete pre-dial eligibility gate (12 checks)

**Important:** The backend makes these decisions deterministically. The voice model must never decide whether a call is allowed. Every failed check stops this attempt and records a precise reason. Some outcomes are campaign exclusions or immediate suppression; others mean defer and re-check later.

```mermaid
flowchart TB
    START([Start evaluation for one account and destination number])
    START --> C1{1. Campaign scope valid?<br/>1–59 Days Past Due and included campaign cohort}
    C1 -- No: out of scope --> SCOPE[Do not dial in this campaign<br/>Record OUT_OF_SCOPE; leave available for appropriate servicing/campaign]
    C1 -- Yes --> C2{2a. No hard account exclusion?<br/>Bankruptcy, active litigation, or deceased borrower}
    C2 -- No: exclusion found --> LEGAL[Block call immediately<br/>Record exclusion and route to legal servicing]
    C2 -- Yes --> C2B{2b. No active loss-mitigation case?}
    C2B -- No: active loss mitigation --> LOSS[Exclude from early-stage automated dialer<br/>Route to loss-mitigation servicing]
    C2B -- Yes --> C2C{2c. No active dispute suppressing automated contact?}
    C2C -- No: active dispute --> DISPUTE[Suppress automated collection contact<br/>Record dispute; route to human research]
    C2C -- Yes --> C3{3. No internal DNC restriction?<br/>Check both account-level and destination-number scope}
    C3 -- No: DNC present/requested --> DNC[Suppress within applicable scope immediately<br/>Record DNC_REQUEST/compliance event]
    C3 -- Yes --> C4{4. Phone hygiene passes?<br/>Valid line type; check applicable National DNC and known-litigator registries}
    C4 -- No: failed hygiene --> PHONE[Block attempt and record phone-hygiene reason<br/>Require appropriate review/remediation]
    C4 -- Yes --> C5{5. If autodialing a mobile number, is documented prior express consent present for this specific number?}
    C5 -- No: required consent missing --> CONSENT[Block autodialing that number<br/>Record BLOCKED_NO_CONSENT]
    C5 -- Yes or not applicable --> C6{6. Borrower's local time zone verified?}
    C6 -- No: missing or unverified --> TZ[Fail closed; block attempt<br/>Record BLOCKED_TIMEZONE; never substitute servicer time zone]
    C6 -- Yes --> C7{7. Is the current local time within all applicable legal calling windows?}
    C7 -- No: window closed --> LEGALTIME[Do not call now<br/>Defer and re-evaluate at a permissible time]
    C7 -- Yes --> C8{8. Is the time within the borrower's Preferred Contact Window (PCW)?}
    C8 -- No: outside PCW --> PCW[Do not call now<br/>Defer until preferred window and re-check legal rules]
    C8 -- Yes --> C9{9. No active v1 temporary no-call restriction for this time?}
    C9 -- No: restriction applies --> V1[Do not call during the specified date/time window<br/>Persist restriction; defer and re-check later]
    C9 -- Yes --> C10{10. Are cooldown, attempt limits, and frequency caps satisfied?<br/>Apply configured daily/weekly caps and applicable rules; strictest limit wins}
    C10 -- No: cooldown/cap active --> CAP[Block this attempt<br/>Defer until permitted, or suppress for the relevant limit period]
    C10 -- Yes --> C11{11. Is a pending callback still in the future?}
    C11 -- Yes: not due --> CALLBACKWAIT[Do not call prematurely<br/>Wait until callback time; then rerun the entire gate from Check 1]
    C11 -- No, none pending or due now --> CONTEXT[Pass permitted context to the conversation<br/>PTP status/current due dates; SCRA flag; hardship/recent NSF context; preferred language]
    CONTEXT --> C12{12. Is downstream telephony/voice-agent capacity available?}
    C12 -- No: capacity unavailable --> QUEUE[Defer/queue the record<br/>Do not reserve or dispatch a call yet]
    C12 -- Yes --> PRIORITY[Select the highest-priority eligible record<br/>PTP and due-date context may affect priority]
    PRIORITY --> RESERVE[Reserve a unique attempt ID and lock the record<br/>Prevent duplicate or concurrent calls]
    RESERVE --> DIAL([Dispatch outbound call])

    SCOPE --> LOG[Persist gate result and exact reason/status]
    LEGAL --> LOG
    LOSS --> LOG
    DISPUTE --> LOG
    DNC --> LOG
    PHONE --> LOG
    CONSENT --> LOG
    TZ --> LOG
    LEGALTIME --> LOG
    PCW --> LOG
    V1 --> LOG
    CAP --> LOG
    CALLBACKWAIT --> LOG
    QUEUE --> LOG
    LOG --> NEXT[Update suppression/defer/remediation/review queues<br/>and future eligibility as appropriate]

    NOTE[Policy distinction: SCRA is protected handling, not an automatic exclusion.<br/>Hardship and recent NSF are conversation context, not automatic blockers.<br/>An open PTP is checked against current status/due dates and may influence priority.]:::note
    CONTEXT -.-> NOTE

    classDef note fill:#f5f5f5,stroke:#777,color:#222;
```

**Numbering note:** The Engineering Specification defines 12 pre-dial gate categories. The account-status category is expanded into three visible sub-decisions (hard exclusions, active loss mitigation, and active dispute) so none is hidden. The 12 categories remain: campaign scope; account-status exclusions; DNC; phone hygiene; number-specific consent; timezone; legal calling window; PCW; v1 restrictions; cooldown/attempt limits; pending callback; and capacity/pacing. The chart does not add a new legal rule.

---

## Diagram 3 — Live contact, borrower situations, and approved business outcomes

```mermaid
flowchart TB
    CALL([Reserved attempt dispatched]) --> AMD{Answering-machine detection / call result}
    AMD -- No answer, busy, or voicemail --> NOANSWER[Record the observed telephony outcome<br/>No borrower conversation is assumed]
    AMD -- Technical failure, dead air, dropped call --> TECH[Record INCOMPLETE_TECHNICAL<br/>Do not misclassify as refusal or no-answer]
    AMD -- Live person connected --> INTRO[Identify agent and company<br/>Give recording notice and AI disclosure early<br/>Explain call purpose as permitted]

    INTRO --> PARTY{Who is speaking?}
    PARTY -- Third party --> AUTH{Documented authorization to receive account details?}
    AUTH -- No --> PRIVACY[Disclose no loan, balance, or delinquency details<br/>End appropriately and record outcome]
    AUTH -- Yes --> VERIFY
    PARTY -- Borrower --> VERIFY[Verify identity before any account-specific disclosure]
    PARTY -- Co-borrower --> COBORROWER[Independently verify identity and authority of this speaker]
    COBORROWER --> VERIFY

    VERIFY --> VERIFLOW[Primary method: DOB + address<br/>Alternative: servicer-issued reference number if available<br/>Maximum two verification attempts]
    VERIFLOW --> VERIFIED{Identity/authority verified?}
    VERIFIED -- No --> FAILVERIFY[Disclose zero account details<br/>End politely; record verification failure for servicing review]
    VERIFIED -- Yes --> PURPOSE[Give required purpose disclosures<br/>Ask about the delinquency situation and listen for intent]
    PURPOSE --> INTENT{What situation or request is expressed?}

    INTENT -- Can pay now or soon --> PAY[Offer approved secure self-service channel<br/>Secure SMS payment link or payment IVR]
    PAY --> PAYRULE[Backend validates permitted channel and executes action<br/>Never collect full card/bank details in the AI conversation]
    PAYRULE --> PAYMENTSTATUS{Payment actually confirmed by payment/servicing system?}
    PAYMENTSTATUS -- Yes --> PAID[Record confirmed payment status]
    PAYMENTSTATUS -- No: link sent or IVR not confirmed --> PENDINGPAY[Record link/IVR action accurately<br/>Payment remains unconfirmed; do not mark paid]

    INTENT -- Requests short payment extension --> EXT[Offer only predefined, approved short-term terms<br/>or schedule an approved callback]
    EXT --> EXTNOTE[No invented/custom repayment terms<br/>Capture any valid commitment and follow-up accurately]

    INTENT -- Already paid or disputes balance --> DISP[Stop collection dialogue immediately<br/>Record formal dispute / already-paid assertion<br/>Suppress automated collection contact and route to human research]
    INTENT -- Hardship, job loss, medical crisis --> HARDSHIP[Stop payment requests<br/>Warm transfer to Loss Mitigation specialist<br/>or schedule specialist callback]
    INTENT -- Loan modification or forbearance --> MOD[Do not negotiate or promise terms<br/>Route to authorized/qualified mitigation specialist]
    INTENT -- Settlement or debt discount --> SETTLE[Do not negotiate or quote settlement percentages<br/>Route to authorized human specialist]
    INTENT -- SCRA / servicemember disclosure --> SCRA[Apply protected-handling pathway<br/>Provide required protections/notices; not an automatic exclusion]
    INTENT -- Attorney, lawsuit, or bankruptcy mentioned --> LEGAL[Stop collection-style conversation<br/>Log LEGAL_TRIGGER and route to legal servicing]
    INTENT -- Safety concern or severe distress --> SAFETY[Stop normal script<br/>Initiate appropriate human/emergency safety escalation]
    INTENT -- Requests a human representative --> HUMAN[Transfer to available human servicing queue<br/>If transfer unavailable, use approved fallback/queue and report truthfully]
    INTENT -- Permanent Do Not Call request --> DNC[Record explicit DNC_REQUEST<br/>Apply immediate suppression at required account/number scope]
    INTENT -- Temporary no-call window --> V1[Classify as v1 restriction<br/>Store the specific date/day/time window; do not assume permanent DNC]
    INTENT -- Requests a callback --> V2[Classify as v2 callback<br/>Store target datetime, time zone, source call ID, and request timestamp]
    INTENT -- Language barrier or unintelligible audio --> LANGUAGE[Use configured multilingual support<br/>or route to a suitable bilingual representative]
    INTENT -- Hostile or refuses engagement --> REFUSAL[De-escalate and end respectfully<br/>Set permanent DNC only if explicit DNC intent is expressed]
    INTENT -- Other question or unclear input --> OTHER[Bounded OTHER / UNCLASSIFIED protocol]

    OTHER --> O1[1. Protect privacy and check immediate safety, legal, and DNC triggers]
    O1 --> O2[2. Map to an established branch if possible]
    O2 --> O3[3. Answer only from approved knowledge and verified data<br/>P&I, rate, UPB, and product type may restate a verified obligation only]
    O3 --> O4{Intent still ambiguous or outside AI authority?}
    O4 -- Ambiguous but safe --> CLARIFY[Ask a concise clarifying question]
    CLARIFY --> INTENT
    O4 -- Outside authority or unresolved --> OTHERESC[Escalate to human; do not guess or negotiate]
    O4 -- Resolved within approved knowledge --> OTHERDONE[Record understood question and approved response]

    PAID --> ACTIONEND[Close/continue appropriately; describe only actions actually confirmed]
    PENDINGPAY --> ACTIONEND
    EXTNOTE --> ACTIONEND
    DISP --> ACTIONEND
    HARDSHIP --> ACTIONEND
    MOD --> ACTIONEND
    SETTLE --> ACTIONEND
    SCRA --> ACTIONEND
    LEGAL --> ACTIONEND
    SAFETY --> ACTIONEND
    HUMAN --> ACTIONEND
    DNC --> ACTIONEND
    V1 --> ACTIONEND
    V2 --> ACTIONEND
    LANGUAGE --> ACTIONEND
    REFUSAL --> ACTIONEND
    OTHERESC --> ACTIONEND
    OTHERDONE --> ACTIONEND
    PRIVACY --> ACTIONEND
    FAILVERIFY --> ACTIONEND
    NOANSWER --> ENDATTEMPT([Attempt ends; send all outcomes to Diagram 4])
    TECH --> ENDATTEMPT
    ACTIONEND --> ENDATTEMPT
```

### Business outcomes to keep distinct

- **Payment link sent is not payment received.** Only a confirmation from the payment/servicing system supports a confirmed-paid outcome.
- **Short extension is not an unrestricted negotiation.** Only predefined, approved short-term terms or an approved callback are allowed.
- **Hardship, modification/forbearance, and settlement requests are specialist pathways**, not standard offers by the AI.
- **Already-paid and dispute assertions stop the automated collection conversation** and require human research.
- **v1 restriction and v2 callback are different records.** v1 stores when not to call; v2 stores when the borrower requested a follow-up. At callback time, the entire pre-dial gate must be run again.
- **The backend owns actions and state.** The agent must not claim that a payment link, transfer, callback, or update succeeded until the backend confirms that it did.

---

## Diagram 4 — Exact post-call processing, write-back, retry, and audit lifecycle

```mermaid
flowchart TB
    END([Any call attempt ends, including blocked conversation paths]) --> INGEST[1. Ingest and authenticate Twilio/Vapi server webhooks]
    INGEST --> ASSOC[2. Match each event to the reserved attempt ID<br/>Reconcile duplicate/out-of-order events safely]
    ASSOC --> COLLECT[3. Capture call duration, call status, provider IDs,<br/>recording URL, complete transcript, and end-of-call report]
    COLLECT --> VALIDATE[4. Validate/reconcile the structured disposition against<br/>the call session and backend action results]
    VALIDATE --> BUILD[Assemble the comprehensive attempt record]

    BUILD --> FIELDS[Store: attempt ID; loan ID; borrower ID; campaign ID;<br/>destination phone; duration/status; Twilio/Vapi IDs;<br/>recording/transcript links; verification outcome; disposition;<br/>sentiment; PTP commitments; v1/v2 updates; compliance flags;<br/>and escalation reasons]
    FIELDS --> PRIVACY[Apply transcript/recording access controls and required<br/>sensitive-data masking/redaction and retention policy]
    PRIVACY --> ACTIONS{What state update or follow-up is required?}

    ACTIONS -- Payment confirmation received --> PAYMENT[Mark paid only when externally confirmed<br/>Reconcile confirmation to the appropriate loan/account]
    ACTIONS -- Explicit DNC request --> DNC[Set required-scope DNC suppression<br/>Record compliance event and prohibit future restricted dialing]
    ACTIONS -- v1 temporary restriction --> V1[Record the specified no-call date/time window]
    ACTIONS -- v2 callback --> V2[Record target datetime, timezone, source call ID,<br/>and requested-at timestamp; create callback due item]
    ACTIONS -- Dispute / legal / hardship / safety / human request --> HANDOFFFLAG[Record required servicing route and contact suppression/hold]
    ACTIONS -- No new restriction or special action --> NOCHANGE[Retain observed disposition and normal retry state]
    ACTIONS -- Technical failure --> TECH[Record INCOMPLETE_TECHNICAL as its own disposition]

    PAYMENT --> COMMIT[5. Atomically commit attempt record, disposition,<br/>confirmed actions, and contact restrictions]
    DNC --> COMMIT
    V1 --> COMMIT
    V2 --> COMMIT
    HANDOFFFLAG --> COMMIT
    NOCHANGE --> COMMIT
    TECH --> COMMIT

    COMMIT --> ELIGIBILITY[6. Immediately update future dialing eligibility<br/>and write disposition/flags via the LOS/servicing adapter]
    ELIGIBILITY --> NEEDSREVIEW{Does this outcome require technical-failure,<br/>dispute, legal, mitigation, safety, or human-request review?}
    NEEDSREVIEW -- Yes --> HANDOFF[7. Route to the appropriate human-servicing queue<br/>or review process; keep required contact holds in effect]
    NEEDSREVIEW -- No --> REGX[Compliance boundary: AI completion alone does not satisfy<br/>Regulation X live-contact requirements in this PoC;<br/>human servicing remains the system of record]
    HANDOFF --> REGX
    REGX --> NEXT{Future action for this account?}

    NEXT -- DNC or hard exclusion --> SUPPRESS[Suppress automated dialing within required scope]
    NEXT -- Active dispute or servicing/legal/safety handoff --> REVIEW[Hold automated collection contact as required<br/>until the responsible human workflow resolves it]
    NEXT -- v1 restriction currently active --> WAITV1[Wait until restriction expires<br/>then rerun the complete pre-dial gate]
    NEXT -- v2 callback scheduled in the future --> WAITV2[Wait until requested callback time<br/>then rerun every pre-dial check]
    NEXT -- Normal unsuccessful voice attempt --> RETRY[Evaluate retry policy and remaining attempt budget]
    NEXT -- Technical failure --> TECHRETRY[Use separate technical-failure retry cadence<br/>Do not count against borrower attempt limit]
    NEXT -- Confirmed resolution/payment or no further contact needed --> DONE[Retain final state; no unnecessary redial]

    TECHRETRY --> SCHEDULE
    RETRY --> BUDGET{Within configured and applicable attempt limits?}
    BUDGET -- No: N=3 unsuccessful attempts reached in PoC --> FALLBACK[Stop automated voice retries<br/>Use only consented SMS/email or route to human queue]
    BUDGET -- Yes --> COOLDOWN[Respect minimum PoC cooldown of 4 hours,<br/>configured daily/weekly caps, and the strictest applicable rule]
    COOLDOWN --> SCHEDULE[Schedule the next eligibility evaluation<br/>Do not dial before the due time]
    WAITV1 --> SCHEDULE
    WAITV2 --> SCHEDULE
    SCHEDULE -. At the scheduled time, rerun every pre-dial check .-> NEXTCYCLE[Future scheduler returns to Diagram 2, Check 1]

    SUPPRESS --> AUDIT
    REVIEW --> AUDIT
    FALLBACK --> AUDIT
    DONE --> AUDIT
    SCHEDULE --> AUDIT
    AUDIT[Operations dashboard and audit review:<br/>outcomes, failure traces, compliance exceptions,<br/>retry queues, human-servicing handoffs] --> METRICS[Monitor business outcomes: right-party-contact rate;<br/>PTP rate and kept rate; cure rate; containment rate;<br/>cost per resolved account vs. human-agent benchmark]
    METRICS --> QA[Monitor operations/compliance quality: average handle time;<br/>abandonment and technical-failure rate; sentiment trends;<br/>missed disclosures, DNC and calling-window exceptions;<br/>human-reviewed call samples; factual accuracy, off-script promises,<br/>model drift, and consistency across borrower demographics]
    QA --> FINISH([Post-call workflow complete; state carries forward])
```

All four diagrams in the above attachment were read in full and compared with the original 14-page requirements specification. The diagrams are useful implementation interpretations, not a replacement specification.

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

| Diagram          | Implemented coverage                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Evidence and remaining boundary                                                                                                                                                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — Lifecycle    | Campaign preparation and membership, current deterministic evaluation, prioritization, persisted call reservation, signed tool/report callbacks, local outcomes and servicing receipts, follow-up work and audit history.                                                                                                                                                                                                                                                                         | Existing workflow/membership tests; new lifecycle tests; one real authorized telephone call and requested SMS. External LOS, payment processor and staffed transfer are absent.                                                                                                                                                                                        |
| 2 — Eligibility  | DPD scope, bankruptcy/litigation/deceased, loss mitigation, dispute, account/number DNC, contact readiness, consent, timezone, local calling/preferred windows, temporary restrictions, rolling contact caps/cooldown, callbacks and capacity. Rechecked before execution.                                                                                                                                                                                                                        | `unit/eligibility.test.ts`, `unit/browser-channel.test.ts`, membership and workflow integration tests. National DNC/carrier/litigator policy data is not a live external compliance service. The owner-scoped telephone endpoint is an explicit audited test exception, not ordinary production eligibility.                                                           |
| 3 — Conversation | Disclosures and permission; name/spelling clarification; context lookup; payment link and unconfirmed-payment handling; PTP amount/date persistence; callback; human review; dispute/legal/deceased/SCRA/DNC holds; exact temporary restrictions; closing and interruption cancellation. Canonical prompt also covers partial payment, unavailable plans, authorized third parties, language, safety, recording objection, sensitive credentials, refusal, legitimacy concerns and bounded OTHER. | New tool-effect tests exercise DNC scope, deceased/legal/dispute/SCRA, recurring restrictions, callback rejection, SMS authorization and closing prerequisites. Existing tests exercise spelling, commitments and human review. Prompt coverage alone does not prove every possible live utterance follows every branch. No live IVR or specialist handoff is claimed. |
| 4 — Post-call    | Signed association, tool deduplication, transcript/summary persistence, structured output and sentiment, factual outcome, local outbox, local file delivery, callback/job linkage and deterministic retry guards. SMS callbacks require Twilio signatures and cannot regress delivered status to queued.                                                                                                                                                                                          | Existing morning/workflow tests plus lifecycle tests. Full backend suite still has the previously recorded legacy failures. External payment/LOS reconciliation and staffed escalation remain dependencies.                                                                                                                                                            |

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

| Diagram        | Verified implementation evidence                                                                                                                                                                                                                                                                         | Remaining boundary                                                                                                                                                                                                                                                                                                                     |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Lifecycle    | Focused campaign/account/membership workflows and unique dispatch/handoff reservation tests.                                                                                                                                                                                                             | General auto dispatch remains disabled; generated accounts are not real mortgage loans. Real LOS delivery is represented by Servicing Records per explicit owner direction.                                                                                                                                                            |
| 2 Gates        | Deterministic tests for scope, account exclusions, DNC, contact readiness/consent, timezone/windows, restrictions, caps/cooldown, callbacks and capacity.                                                                                                                                                | National DNC/known-litigator feeds are not connected. Source-specific SCRA protection is not universal legal certification. Owner-requested name/browser and team-phone exceptions remain.                                                                                                                                             |
| 3 Conversation | Identity/spelling/recording consent, authorized SMS, PTP, restrictions, callback booking, human reservation and closing tests. New tests: India/NewYork local-midnight tomorrow; tomorrow-noon slot lookup; no dialing on lookup; exact past-date failure/audit; SMS-off account context remains usable. | Model utterances are not guaranteed by prompt inspection. Live two-person conference audio remains unverified. Configured staff hours are not attendance/calendar data; staff must fulfill future appointments. No real payment processor/IVR, approved-plan catalogue or independently qualified legal/bilingual routing integration. |
| 4 Post-call    | Provider association, duplicate handling, truthful dispositions, persisted summary/transcript, local records, callback linkage and suppression/retry tests.                                                                                                                                              | External payment/LOS acknowledgement, production retention/redaction certification, complete cure/cost metrics and demographic/model-drift review remain absent. Public PoC access is an explicit owner override of production access-control expectations.                                                                            |

This is a path-by-path implementation/dependency review, not a claim all branches are live end-to-end. Original specification prevails over diagrams. Focused conversation/lifecycle/handoff checks37pass185 assertions; existing workflows92pass374 assertions; builds pass. No paid call or SMS performed.
