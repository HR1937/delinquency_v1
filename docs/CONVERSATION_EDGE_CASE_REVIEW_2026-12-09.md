# Conversation edge-case review — 9 December 2026

## Later 16:51 call — verification loop regression

Actual provider records confirmed a surname-only transcript override reset the confirmed first name. Strict exact matching rejected Purohilt and dropped-P UROHIT; later partial letters were counted as unrelated names. The owner now explicitly requests approximate matching rather than repeated exact spelling. The latest policy accepts per-part edit similarity >=70%, allows one borderline clarification with a >=60% new reply, and rejects clearly different names immediately (<40%). This score is not speech confidence. Explicit recording permission remains required.

Fixed preservation of confirmed components, single-part transcript targeting, isolated-letter assembly/correction, duplicate-turn recognition and hard question budgets. A go-ahead is not a name; repeated verbal false starts normalize without inventing a name. New regressions replay Purohilt, UROHIT, fragmented spelling, duplicate checks, missing-name and ambiguous-consent loops. The older exact-match requirements and attempt counter descriptions below are historical and superseded by the owner's latest rule. Focused verification: 60 tests / 352 assertions passed; backend build passed. No paid calls/SMS or historical conversation edits.

This review expands beyond the reported identity error and the four business diagrams. Cases are derived from plausible borrower requests, actual state transitions, and provider retry/failure behavior. Automated/mocked coverage is not a live voice or carrier test. Each completed fix is tested, committed and pushed separately.

| Borrower/system event | Finding and treatment | Evidence/status |
|---|---|---|
| Correct spelling follows an earlier transcription mistake | Latest clear signed transcript correction wins; retain confirmed name parts and consent. | Prior identity repair; signed replay regression. |
| First-name-only answer / separate surname / consent-only reply | Request only the missing information; do not consume mismatch attempts. | Prior identity unit/integration coverage. |
| “Actually, call at 3 instead of 2” | Previously left both appointments active. Now replacement cancels only this conversation's prior pending callbacks/jobs/bookings in the same transaction as the new booking. | Fixed; specialist booking failure rolls back cancellation. |
| “Cancel that callback” | Agent previously had no cancellation tool. New cancel_callback requires an explicit request, scopes to this conversation, releases staff slots, and is idempotent. | Fixed; unrelated conversation remains scheduled. |
| Callback is already being dispatched | Do not falsely claim cancellation or replacement of an active provider request. | Fixed guard; test confirms original is retained. |
| Asia/Calcutta versus Asia/Kolkata | Equivalent Indian IANA names previously failed an exact-string check. Normalize that alias without accepting a genuinely different zone or comparing current UTC offsets. | Fixed; callback regression uses the alias. |
| “I withdraw the promise” / final outcome omits earlier promise fields | Explicit withdrawal cancels the active commitment and clears its active servicing fields. Mere omission preserves it. Revised terms update the same row. | Fixed; session/outbox/commitment state tested together. |
| Past promise date, fractional cents, or changing a paid commitment | Reject past dates using the account timezone, invalid currency and contradictory withdrawal terms; do not silently rewrite payment-confirmed history. | Fixed; account-local date and confirmed-payment tests. |
| “Connect me to a human” then “Cancel, just send the link” | Ordinary handoff now has separate pending state and an explicit cancel_handoff tool. Payment links wait for cancellation; true protected restrictions survive it, including when audio setup was unavailable. | Fixed; mocked end-to-end cancellation then SMS request succeeds only for an ordinary request. |
| “I already paid” | Borrower report must not become externally confirmed payment or cure. | Existing guard retained; regression review. |
| Same SMS/tool delivery is retried or times out | Do not issue duplicate paid requests or claim uncertain delivery succeeded. | Mocked timeout followed by retry proves exactly one provider request and unconfirmed status. |
| Borrower speaks during closing | Provider-side speech cancels closing; arming the timer now merges state rather than overwriting concurrent identity/audio changes. | Provider interruption and state preservation tested. |
| Helper busy/no-answer, borrower phone no-answer, duplicate callback | Try the next eligible helper once; do not claim connected before both legs join; do not duplicate calls. | Existing 25 transfer tests retained. |
| Recording refusal, DNC, wrong person | Privacy/refusal takes priority over payment or ordinary follow-up. | Existing identity/compliance guards retained. |

Callback fix validation: 44 passing tests / 231 assertions across servicing lifecycle and handoff suites. Tests use a disposable local database and mocked providers. No paid calls/SMS or historical Neon data edits were made.

Subsequent payment-promise tests passed 37/37, and the final handoff/lifecycle run passed 50/50 (268 assertions). The scope of this review is the listed concrete cases, not a guarantee for every possible utterance, language, carrier event or LLM interpretation. Real audio timing and two-person transfer behavior still need deliberate live verification. No new staff calendars, repayment terms, external payment processor or automated staff attendance were invented.

Final combined validation: **83 passing conversation tests / 489 assertions**, **94 workflow tests / 385 assertions**, **15 frontend tests / 50 assertions**, and full build passed. These sets overlap; do not add them as a unique test total. Saved Vapi prompt was updated and read back with its model and voice unchanged. Separate feature commits: callback changes `c6ae9e4`, promise corrections `1633804`, handoff cancellation/closing preservation `9bebacf`. Real live speech is not simulated as proof by those numbers, and unrelated historical broad-suite failures are not claimed resolved.
