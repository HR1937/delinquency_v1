# Conversation edge-case review — 9 December 2026

This review expands beyond the reported identity error and the four business diagrams. Cases are derived from plausible borrower requests, actual state transitions, and provider retry/failure behavior. Automated/mocked coverage is not a live voice or carrier test. Each completed fix is tested, committed and pushed separately.

| Borrower/system event | Finding and treatment | Evidence/status |
|---|---|---|
| Correct spelling follows an earlier transcription mistake | Latest clear signed transcript correction wins; retain confirmed name parts and consent. | Prior identity repair; signed replay regression. |
| First-name-only answer / separate surname / consent-only reply | Request only the missing information; do not consume mismatch attempts. | Prior identity unit/integration coverage. |
| “Actually, call at 3 instead of 2” | Previously left both appointments active. Now replacement cancels only this conversation's prior pending callbacks/jobs/bookings in the same transaction as the new booking. | Fixed; specialist booking failure rolls back cancellation. |
| “Cancel that callback” | Agent previously had no cancellation tool. New cancel_callback requires an explicit request, scopes to this conversation, releases staff slots, and is idempotent. | Fixed; unrelated conversation remains scheduled. |
| Callback is already being dispatched | Do not falsely claim cancellation or replacement of an active provider request. | Fixed guard; test confirms original is retained. |
| Asia/Calcutta versus Asia/Kolkata | Equivalent Indian IANA names previously failed an exact-string check. Normalize that alias without accepting a genuinely different zone or comparing current UTC offsets. | Fixed; callback regression uses the alias. |
| “I withdraw the promise” / final outcome omits earlier promise fields | Old active commitment can survive a withdrawal; omitted fields can disappear from servicing outcome while the commitment remains. | Concrete issue; repair pending. |
| “Connect me to a human” then “Cancel, just send the link” | Ordinary handoff set the same permanent payment-stop flag as hardship. | Concrete issue; repair pending. |
| “I already paid” | Borrower report must not become externally confirmed payment or cure. | Existing guard retained; regression review. |
| Same SMS/tool delivery is retried or times out | Do not issue duplicate paid requests or claim uncertain delivery succeeded. | Existing idempotency; additional fault-path review pending. |
| Borrower speaks during closing | Cancel closing and resume the pending conversation; do not terminate on every “thank you”. | Existing closing regression; concurrency review pending. |
| Helper busy/no-answer, borrower phone no-answer, duplicate callback | Try the next eligible helper once; do not claim connected before both legs join; do not duplicate calls. | Existing 25 transfer tests retained. |
| Recording refusal, DNC, wrong person | Privacy/refusal takes priority over payment or ordinary follow-up. | Existing identity/compliance guards retained. |

Callback fix validation: 44 passing tests / 231 assertions across servicing lifecycle and handoff suites. Tests use a disposable local database and mocked providers. No paid calls/SMS or historical Neon data edits were made.
