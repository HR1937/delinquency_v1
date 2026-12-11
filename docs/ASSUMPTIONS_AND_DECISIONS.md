# Implemented assumptions and operating decisions

Updated 11 December 2026. The original 14-page Requirements Spec is authoritative; diagrams are interpretations. Product choices below fill gaps in that specification. Detailed history and test evidence remain in AUTOMATIC_CAMPAIGN_CALLING.md and the existing progress reports.

## Real-world contact handling

- **Busy, with an exact time:** save an automatic borrower callback in the borrower’s timezone. It takes priority over the ordinary queue, preferred hours and cooldown. Telephone permissions, configured calling-hour policy, consent/DNC, protected statuses and attempt caps still apply.
- **“Call me later,” without a time:** ask once. With no agreed time, the deterministic retry algorithm below selects a policy retry; it is not an appointment. Explicit agreed times use the separate callback path.
- **Specialist follow-up:** save the requested time as urgent servicing work; a human must call. No staff calendar or guaranteed appointment is implied. These requests never become automatic AI callbacks.
- **Read is not resolve:** opening an urgent item marks only that notification read. It does not cancel callbacks, clear flags, resolve human review or make an account eligible. Edited request contents become unread again.
- **Campaign changes:** DPD ages at account-local midnight. An account outside its current campaign range gets a placement warning and matching-campaign move actions; its balance/DPD are not rewritten by a move. Synthetic test accounts also expose an audited correction to the nearest campaign-boundary DPD; real servicing facts require a factual correction. Accounts and phone numbers can participate in multiple campaigns; only duplicate membership inside the same campaign is prevented. A deliberate move closes the old membership and retains its history.
- **Test call limits:** an explicit Reset test call limits & cooldown action starts a fresh counting window for a synthetic test account. It preserves every historical call and does not clear DNC, consent, legal flags or start a call. Real servicing accounts do not have this reset.
- **Operator corrections:** flag/contact changes are separate, audited actions. Consent and verification are not fabricated. Outside-click, X and Escape retain form drafts; Cancel discards; Save applies changes. Dragging text outside a form does not dismiss it.

### Exact “another day” algorithm

1. Count one event per completed no-answer contact or unspecified deferral; duplicate tool/webhook events do not increment it.
2. Search chronologically from **at least four hours later**, up to **seven days ahead**, in the borrower’s timezone. Candidate local times are **09:00, 11:00, 14:00, 16:00 and 18:00**.
3. Exclude the same local calendar date, the same weekday and the same hour as the unsuccessful contact. After failure 1, consider weekdays only. After failure 2, consider Saturday/Sunday only.
4. Choose the **earliest candidate passing the contact gates**, including preferred hours, restrictions, campaign DPD scope and attempt caps. Saturday is selected if it has an earlier permitted candidate; otherwise Sunday. Neither day is automatically permitted.
5. Failure 3, or no passing configured candidate, creates urgent servicing review and stops automatic retries until that review is resolved. Reading the notification does not resolve it.

Example, assuming all gates pass: **Tuesday 14:00 busy → Wednesday 09:00 → Saturday 11:00 → urgent human review if unsuccessful.** Saturday skips 09:00 because the previous unsuccessful contact was at 09:00. A blocked Saturday slot leads to the next passing candidate, not an invented appointment. This sequence is an owner-selected assumption; the PDF requires varied timing and bounded fallback, but specifies no weekend algorithm. Ordinary campaign cadence shown in the UI is separate from a saved callback/retry.

## Voice and human transfer

- The agent conducts outbound early-stage delinquency servicing: establish identity/recording permission, understand the missed payment and ability to cure, offer configured next steps, route protected situations, and record truthful outcomes. It does not volunteer disabled payment channels or negotiate loan modifications/settlements.
- Temporary name-only verification accepts a complete natural full name at 70% overall if neither part is below 40%; partial names/spelling use per-part checks (70%, or 60% after one clarification). Known Hindi/Urdu transcriptions of English letter names are decoded. Joined/clipped name transcripts can preserve a close first-name segment when the remaining text is a recognizable surname prefix. A failed verification uses a spoken audio-verification explanation before hang-up; wrong-person statements and refused recording permission still prevent disclosure. It preserves confirmed name parts and explicit recording consent. This is a PoC substitute for the stronger identity methods in the PDF, not production authentication.
- After human help is agreed, browser participants choose browser/phone continuation **by voice**. Phone endpoints must differ; browser audio may use a helper with the borrower’s saved number.
- Enabled staff are assumed available, without invented calendars. Smaller routing rank is first (0 before 40). Busy/no-answer tries each permitted representative once; uncertain provider results never trigger blind redial. A helper hears a short private briefing and presses 1 before connection.
- Connected means both audio legs joined. AI disconnects before human audio; human audio is not recorded or summarized by the AI. Automatic return to AI is not implemented; another assistant conversation is a new connection. Live two-person media remains unverified.

## Operational limits

- Initial automatic dialing requires a running campaign and enabled telephone/autodispatch settings. Paused/completed campaigns do not initiate new calls. Default capacity is one conversation, with a 15-second initiation gap; due callbacks outrank ordinary saved queue order.
- SMS needs deployment permission, the operator switch and borrower consent. Current payment-information links expire after 24 hours, show amounts and collect no funds; a real payment processor/IVR is not connected.
- Servicing Records is the local servicing evidence/inbox, not proof of external LOS delivery. Public PoC access is owner-requested. Compliance feeds, production retention/security and legal/language specialist qualifications are not certified. Mocked tests do not prove live carrier delivery or regulatory compliance.
