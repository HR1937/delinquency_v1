# PoC assumptions and decisions

## Owner correction — 11 December: voice choice and callback requests

The original specification was re-read in full (14 pages). Pages 1, 4 and 6 define an outbound early-stage delinquency agent that establishes the reason for delinquency and ability/likelihood to cure, routes protected cases, and records outcomes. Page 9 explicitly permits specialist callbacks on hardship, but there is no staff calendar, timetable or quarter-hour appointment-grid requirement. Any older slot-reservation description below is superseded for new voice callback requests.

At the moment the borrower accepts human help in a browser conversation, ask the browser-versus-saved-phone question by voice and wait for their answer. The transfer tool persists that explicit spoken choice; no pre-call banner or confirmation button. Already-telephone conversations keep the existing borrower leg. Matching helper/borrower numbers are allowed only when the borrower remains in browser audio.

New specialist callbacks save the exact requested borrower-local time and a human-review job, without reserving a staff calendar slot or claiming attendance. Arbitrary minutes such as 12:25 are valid subject to actual borrower calling windows and existing contact restrictions. All enabled staff are assumed available for live attempts; provider busy/no-answer determines retry. Historical reservations are preserved, and legacy cancellation cleanup remains supported. A requested specialist callback awaits staff handling; it is not a confirmed automatic human call.

Do not announce unavailable SMS channels at the start of account discussion. Explain channel limitations only when payment methods or that channel are relevant to the borrower’s request.


## Latest owner override — 9 December, bounded approximate name checks

The verify_identity tool has no automatic request-start speech: that acknowledgement could interrupt letter fragments before the backend classified them. Payment-link, callback and handoff operations retain their short progress messages. Failed write actions have a separate per-caller-turn recovery budget; identical failed arguments are blocked and three failed variants require new caller input, while stop/DNC/cancellation remain available.

This supersedes older exact-name-only/strict-spelling statements below for the owner's temporary PoC name method only. It does not change DOB/address or reference-number checks. Normalized edit similarity is a deterministic text score, not transcriber confidence or proof of identity. Each required name part at 70% or higher is accepted; a 40–70% borderline part gets at most one clarification and can be accepted at 60% or higher on a new reply. A clearly different part below 40% stops immediately. Names cannot omit explicit recording consent. Additional digits do not count as a similar genuine name.

There is one borderline spelling question, at most two missing-name questions and one recording-permission question. Duplicate provider turns return await_reply; short spelling fragments return await_spelling. Neither permits repeated questions or per-letter acknowledgements. One-part corrections preserve other confirmed parts. Provider turn IDs distinguish a repeated model request from a new caller reply. Pure letter chunks and explicit corrections can be assembled across acknowledgements. Spelling prompts use a 3-second endpoint rule and isolated letter chunks a 4-second rule, subject to provider/transcriber behavior; no claim of live media verification.

Updated 8 December 2026. The original Requirements Spec is authoritative; diagrams are interpretations. No dedicated assumptions file was found in the repository, so this register centralizes decisions previously scattered across progress/coverage notes.

| Topic | Decision / assumption | Status or limitation |
|---|---|---|
| Staff availability | Every active, handoff-enabled representative is assumed available. No external calendar or invented office hours. | Implemented; no staff timetable requirement found in the specification. This does not prove attendance. |
| Routing priority | Smaller editable routingRank is tried first; equal ranks use a stable ID tie-break. | Human Review exposes priority editing. |
| Busy/no answer | Announce trying another representative, then advance through enabled/provider-approved staff once each. | Backend queue tested; staff ring25seconds, press1 acceptance within10seconds. Real speech/phone timing not live verified. |
| Unknown provider result | An uncertain dial is not automatically repeated. | Prevents duplicate calls/charges. |
| Concurrent calls | Do not reserve the same representative for concurrent known active handoffs. | System-known reservations remain checked; no outside attendance inference. |
| Browser participant | After human help is agreed, the agent asks by voice whether to stay in browser audio or receive a separate borrower phone call. An explicit spoken choice authorizes the tool; no UI confirmation button. No automatic fallback. | Browser audio allows matching account/helper numbers; phone continuation excludes them and requires provider approval for both phone destinations. |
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
| External setup | Browser audio needs a client-specific Twilio signing key/secret in backend configuration in addition to REST AccountSid/AuthToken. | Owner explicitly authorized creation on 9 December. Key created, saved only to ignored backend .env, and real SDK registration verified without a call. No TwiML application needed for this incoming-only client flow. |
| Safety / production | Public console is an explicit owner-requested PoC choice; compliance feeds, qualified legal/language specialist routing, real LOS and production retention controls are not certified. | Never describe mock/unit coverage as live or regulatory certification. |

Evidence is in DIAGRAM_REVIEW_AND_COVERAGE.md and RESUMPTION_PROGRESS_2026-11-26.md. Later entries supersede earlier claims about keeping Vapi muted/connected through human audio. Do not call that a free pause.

## 9 December — correcting premature identity rejection

The 12:29 IST call log confirms the user supplied the final H-E-T-V-I / P-U-R-O-H-I-T correction before the model called verify_identity with stale JTVI / PUROHIT arguments. The backend still requested spelling, but the canonical prompt had a conflicting two-attempt stopping rule. The earlier backend also counted a correct first-name-only reply as a mismatch and discarded previously confirmed name components on consent-only follow-ups.

The name-only flow now retains confirmed name components and consent, asks only for missing/unconfirmed parts, and counts only two **distinct complete mismatching submissions**. Partial matching names, duplicate checks and consent turns do not consume that limit. Corrections can still succeed after a previous terminal result. This remains the owner-authorized temporary name-only check, not strong production authentication or internal phone verification. Different names/phonetic approximations cannot authorize account disclosure.

Signed provider tool-call context supplies the latest user transcript independently of model arguments. A clear final letter-spelled correction can replace stale extracted fields; arbitrary prose is left to structured extraction and clarification. No expected name is selected from alternatives merely because it is closest. Clear provider-transcript recording refusals and wrong-person statements override an erroneous positive model argument. Formatting, letter names and phonetic alphabet spelling are supported. Session locking and JSON merges retain concurrent name updates and audio preferences.

Saved canonical prompt and per-call policy now share those rules. Verification has a brief request-start acknowledgement; spelling requests have a provider-accepted two-second endpointing rule, subject to transcriber turn-detection behavior. The Vapi model and voice were unchanged. No paid calls were placed, the historical failed session was not rewritten, and actual future speech recognition is not guaranteed by deterministic replay coverage.

## 9 December 2026 — helper briefing and roster

- Browser borrower audio can connect to a helper's real telephone through the existing SDK bridge; a matching account/helper number is allowed because the borrower is not using that telephone. PSTN routing still excludes the borrower's occupied number. No two-phone fallback was introduced.
- The signed staff offer now privately states the borrower's name and a controlled short reason (payment difficulties, dispute, urgent assistance, specialist assistance, or human assistance). It does not read raw model notes, account identifiers, balances, or the transcript. The helper presses 1 before the two audio legs connect; voicemail/non-acceptance cannot initiate a borrower connection.
- Owner-requested helper Mummy (ending 7961) added to Neon at routing rank 0, ahead of existing helpers, with an audit entry. No borrower account was created. Twilio's live read-only destination check returned TWILIO_DESTINATION_NOT_VERIFIED for the configured account; priority does not override provider approval.
- Both backend TWILIO_BROWSER_API_KEY and TWILIO_BROWSER_API_SECRET remain absent. Browser-to-phone transfer cannot be called live-ready until configured and verified. No credentials were created and no paid call/SMS was placed during this task. Existing return-to-AI limitations above remain unchanged.

### Later 9 December update — two transfer choices and configured browser audio

This entry supersedes the missing-key/provider-verification findings above. The owner explicitly authorized creating the API key. The backend-only .env now contains it; no secret or token is committed. Real Twilio SDK registration succeeded and helper 7961 now passes the provider destination check. Mummy remains routing rank 0.

The live browser conversation panel offers **Continue in this browser** or **Call the borrower's saved phone**, showing the number ending. The choice is stored in participant_context before the first transfer and locked once routing starts. Switching away and back invalidates old SDK readiness. The model cannot authorize a borrower phone call through a tool flag. No schema migration required.

For browser audio, the accepted helper is connected to an incoming Twilio browser client after Vapi stops. For phone continuation, the helper hears the private briefing and accepts, waits in the conference, then the browser awaits Vapi shutdown and acknowledges phone-ready; only then is the borrower phone called. Both phone destinations require provider approval, matching phone endpoints are excluded, DNC is rechecked and concurrent acknowledgements cannot duplicate a call. Borrower no-answer stops the waiting helper. A signed borrower-connect webhook binds the actual provider leg before joining the conference.

Only after both participants join, a single Twilio conference announcement says they are connected and the automated assistant has left. This is provider TTS, not a retained Vapi participant. Duplicate join callbacks do not replay it. Failure to announce does not tear down a connected conversation and is recorded honestly. Current human audio is not recorded; no automatic return to AI was added.

Verification: 25 focused transfer tests passed (117 assertions); preceding servicing/morning regression run passed 47 tests before the final three transfer edge cases were added. Frontend unit tests passed 15/15. An isolated headless browser test verified radio selection, AI-stop-before-phone-ready ordering, connected and end states with zero page errors. A separate real SDK registration check passed without microphone audio, a call or SMS. Actual two-person media remains unverified until a live call. Exact final build/workflow results are in the progress log.


## 10 December — automatic campaign execution

The original specification requires capacity-aware automatic dialing but gives neither a fixed parallel-call count nor universal start time. Default to one ongoing borrower conversation and a 15-second minimum initiation gap, configurable to provider capacity. Ready means queue preparation; running is an explicit operator command for real automatic calls; paused stops new initiations. These status names are product decisions. Existing borrower-local time restrictions, due times and frequency limits determine when an individual account can actually be called. A due ordinary borrower callback can override the usual membership cadence; an assigned specialist callback remains a human responsibility.

The owner's request to run GenZ authorizes its verified, confirmed team destinations for real telephone calls when explicitly started, while preserving synthetic account provenance and stored consent evidence. It does not authorize calling random generated scenarios. Twilio verification remains a provider prerequisite. Deployment permission alone never starts a prepared campaign. No automatic campaign was started during the no-cost verification request. See AUTOMATIC_CAMPAIGN_CALLING.md for the implementation, checks and remaining always-on-hosting requirement.


## Owner clarification — 11 December: callback types and urgent servicing inbox

A busy-borrower request is an automatic borrower callback. Its exact requested time outranks ordinary campaign cadence, preferred contact hours and minimum cooldown. Daily/weekly/cycle caps, DNC/protected-status, valid timezone, configured calling-hour policy, provider destination authorization, telephone mode and automatic-dispatch permission remain enforced. This deliberately does not implement an unrestricted bypass of configured telephone contact hours. Initial queue calls still require a running campaign; callback-only execution may use a ready/active campaign when its telephone authorization permits it. Paused/closed campaigns remain stopped.

A specialist callback is human work only, including when unassigned. It is exposed as an urgent local Servicing Records notification, with the requested time/timezone and borrower reason. No external notification delivery is claimed. An explicit View urgently action records a durable read acknowledgment; simply switching tabs does not mark work read. Updated request contents become unread again. Urgent specialist requests are excluded from automatic borrower dispatch; voluntary browser conversations do not consume or cancel a pending callback.

Blocked conversation screens expose editable account flags and contact/consent/restriction review; stored changes are audited and eligibility is re-evaluated. No bulk action fabricates consent/verification or clears all protected facts merely to make a call pass.
