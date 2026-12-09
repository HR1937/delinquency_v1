# PoC assumptions and decisions

Updated 8 December 2026. The original Requirements Spec is authoritative; diagrams are interpretations. No dedicated assumptions file was found in the repository, so this register centralizes decisions previously scattered across progress/coverage notes.

| Topic | Decision / assumption | Status or limitation |
|---|---|---|
| Staff availability | Every active, handoff-enabled representative is assumed available. No external calendar or invented office hours. | Implemented; no staff timetable requirement found in the specification. This does not prove attendance. |
| Routing priority | Smaller editable routingRank is tried first; equal ranks use a stable ID tie-break. | Human Review exposes priority editing. |
| Busy/no answer | Announce trying another representative, then advance through enabled/provider-approved staff once each. | Backend queue tested; staff ring25seconds, press1 acceptance within10seconds. Real speech/phone timing not live verified. |
| Unknown provider result | An uncertain dial is not automatically repeated. | Prevents duplicate calls/charges. |
| Concurrent calls | Do not reserve the same representative for concurrent known active handoffs. | System-known reservations remain checked; no outside attendance inference. |
| Browser participant | Browser borrower and representative answering a matching account phone are different audio endpoints/people. | Matching phone numbers allowed. Only the representative phone is dialed; borrower remains on laptop. |
| Telephone participant | Borrower already occupies their telephone destination. | Exclude that number from representative routing. |
| Human connected | Both conference legs must join after representative acceptance. | Ringing, accepted, connected and ended are separate states. |
| Human privacy | No Vapi audio connection or recording should remain attached while browser participants speak to the human. | Client awaits actual AI disconnect before accepting human audio. Twilio human conference recording is off. Real media isolation still needs a live test. |
| AI return after human | Owner requested resuming assistance after human disconnect. The specification does not prescribe this lifecycle. | Deferred: Vapi has no billing-free pause. Current cost-conscious browser flow ends AI, keeps human journey ongoing, then allows a new assistant conversation. Automatic context-preserving reconnect is not implemented or represented as ready. |
| Telephone return | Returning to AI would require a retained/reconnectable AI leg or configured return route. | Current PSTN transfer ends the original AI leg; automatic return is not implemented. Do not promise it. |
| Human-time costs | Do not keep a billable Vapi call open merely to simulate a paused assistant. | Issue actual stop before browser human audio. Twilio phone/conference charges still apply; provider final billing is external. |
| UI journey | A human conversation can remain ongoing after its AI segment ended. | Show human phase separately from AI transport status; do not pretend a disconnected AI is listening. |
| Human outcome | The assistant did not hear the human conversation. | Never invent resolution, payment, summary or retained context from that audio. |
| Callback | A chosen future time requires an actual callback record and staff reservation. No verbal forwarding/recommendation counts as a saved booking. | Exact tomorrow14:00 API regression tested, including duplicate requests. Staff fulfillment remains manual; do not promise automatic staff attendance/dialing. |
| Callback dates | Resolve relative dates from backend borrower-local clock. | Reject a model-submitted old date precisely; do not blame the caller preference. |
| SMS | Operator switch, deployment permissions and borrower consent must allow SMS. Borrower conversation cannot enable a global operator setting. | Text link unavailable while SMS is OFF. |
| Payment link | Link pages show the selected amount, expire after24hours and collect no funds. | Link sent is not payment received; real processor/IVR not configured. |
| Identity | Owner-authorized temporary name/spelling plus explicit recording permission. | Not equivalent to production DOB/address verification; disclosure remains gated. |
| Calendar / retry baseline | DPD uses account-local dates;4-hour cooldown,3unsuccessful attempts,7-day callback horizon are configured PoC baselines. | Not universal legal rules. Original sourced reference loans remain preserved. |
| External setup | Browser audio needs a client-specific Twilio signing key/secret in backend configuration in addition to REST AccountSid/AuthToken. | Missing. No new key/app was created; prior automatic approval rejection remains unresolved. Browser handoff must fail honestly before dialing. |
| Safety / production | Public console is an explicit owner-requested PoC choice; compliance feeds, qualified legal/language specialist routing, real LOS and production retention controls are not certified. | Never describe mock/unit coverage as live or regulatory certification. |

Evidence is in DIAGRAM_REVIEW_AND_COVERAGE.md and RESUMPTION_PROGRESS_2026-11-26.md. Later entries supersede earlier claims about keeping Vapi muted/connected through human audio. Do not call that a free pause.

## 9 December 2026 — helper briefing and roster

- Browser borrower audio can connect to a helper's real telephone through the existing SDK bridge; a matching account/helper number is allowed because the borrower is not using that telephone. PSTN routing still excludes the borrower's occupied number. No two-phone fallback was introduced.
- The signed staff offer now privately states the borrower's name and a controlled short reason (payment difficulties, dispute, urgent assistance, specialist assistance, or human assistance). It does not read raw model notes, account identifiers, balances, or the transcript. The helper presses 1 before the two audio legs connect; voicemail/non-acceptance cannot initiate a borrower connection.
- Owner-requested helper Mummy (ending 7961) added to Neon at routing rank 0, ahead of existing helpers, with an audit entry. No borrower account was created. Twilio's live read-only destination check returned TWILIO_DESTINATION_NOT_VERIFIED for the configured account; priority does not override provider approval.
- Both backend TWILIO_BROWSER_API_KEY and TWILIO_BROWSER_API_SECRET remain absent. Browser-to-phone transfer cannot be called live-ready until configured and verified. No credentials were created and no paid call/SMS was placed during this task. Existing return-to-AI limitations above remain unchanged.
