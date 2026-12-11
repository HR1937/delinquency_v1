# Implemented assumptions and operating decisions

Updated 11 December 2026. The original 14-page Requirements Spec is authoritative; diagrams are interpretations. Product choices below fill gaps in that specification. Detailed history and test evidence remain in AUTOMATIC_CAMPAIGN_CALLING.md and the existing progress reports.

## Real-world contact handling

- **Busy, with an exact time:** save an automatic borrower callback in the borrower’s timezone. It takes priority over the ordinary queue, preferred hours and cooldown. Telephone permissions, configured calling-hour policy, consent/DNC, protected statuses and attempt caps still apply.
- **“Call me later,” without a time:** ask for a date/time once. If still unspecified, queue a policy-selected attempt on a different day and at a different hour; never call it an agreed appointment. After two no-answer/unspecified deferrals, try one permitted weekend slot. If the third contact also fails/defers, or no compliant slot exists within seven days, stop automatic retries and create urgent servicing review. Duplicate tool/provider events do not consume additional attempts. This weekday/weekend sequence is an owner-selected assumption; the PDF requires varied timing, bounded attempts and human fallback, but prescribes no weekend sequence. Explicit agreed times are respected instead.
- **Specialist follow-up:** save the requested time as urgent servicing work; a human must call. No staff calendar or guaranteed appointment is implied. These requests never become automatic AI callbacks.
- **Read is not resolve:** opening an urgent item marks only that notification read. It does not cancel callbacks, clear flags, resolve human review or make an account eligible. Edited request contents become unread again.
- **Campaign changes:** DPD ages at account-local midnight. An account outside its current campaign range gets a placement warning and matching-campaign move actions; its balance/DPD are not rewritten. Accounts and phone numbers can participate in multiple campaigns; only duplicate membership inside the same campaign is prevented. A deliberate move closes the old membership and retains its history.
- **Operator corrections:** flag/contact changes are separate, audited actions. Consent and verification are not fabricated. Outside-click, X and Escape retain form drafts; Cancel discards; Save applies changes. Dragging text outside a form does not dismiss it.

## Voice and human transfer

- The agent conducts outbound early-stage delinquency servicing: establish identity/recording permission, understand the missed payment and ability to cure, offer configured next steps, route protected situations, and record truthful outcomes. It does not volunteer disabled payment channels or negotiate loan modifications/settlements.
- Temporary name-only verification accepts backend similarity scores: at least 70%, or at least 60% after one borderline clarification. It preserves confirmed name parts and explicit recording consent. This is a PoC substitute for the stronger identity methods in the PDF, not production authentication.
- After human help is agreed, browser participants choose browser/phone continuation **by voice**. Phone endpoints must differ; browser audio may use a helper with the borrower’s saved number.
- Enabled staff are assumed available, without invented calendars. Smaller routing rank is first (0 before 40). Busy/no-answer tries each permitted representative once; uncertain provider results never trigger blind redial. A helper hears a short private briefing and presses 1 before connection.
- Connected means both audio legs joined. AI disconnects before human audio; human audio is not recorded or summarized by the AI. Automatic return to AI is not implemented; another assistant conversation is a new connection. Live two-person media remains unverified.

## Operational limits

- Initial automatic dialing requires a running campaign and enabled telephone/autodispatch settings. Paused/completed campaigns do not initiate new calls. Default capacity is one conversation, with a 15-second initiation gap; due callbacks outrank ordinary saved queue order.
- SMS needs deployment permission, the operator switch and borrower consent. Current payment-information links expire after 24 hours, show amounts and collect no funds; a real payment processor/IVR is not connected.
- Servicing Records is the local servicing evidence/inbox, not proof of external LOS delivery. Public PoC access is owner-requested. Compliance feeds, production retention/security and legal/language specialist qualifications are not certified. Mocked tests do not prove live carrier delivery or regulatory compliance.
