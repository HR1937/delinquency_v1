# Requirements that still need an external service

| Requirement | Current behavior and reason |
|---|---|
| Take an actual payment / transfer to secure payment IVR | Payment links show the selected amount but collect no money. No approved payment processor, payment-confirmation feed or IVR destination has been supplied. |
| Connect a live servicing specialist | Staff-first Twilio conference handoff is implemented and covered by mocked-provider tests. The representative must accept and both phone legs must join. Browser mode continues the human segment by phone with permission. A real two-person bridge remains unverified; specialty/language qualifications are not independently established. Vidhi’s 1726 destination still needs Twilio trial verification. Configured staff hours are not a live calendar. |
| Write into the real servicing platform | Per owner direction, Servicing Records displays prepared outcomes with a readable summary and downloadable structured record. No external delivery is performed. A real LOS/servicing endpoint and write-back contract remain external dependencies. |
| Genuine mortgage operations | Current workspace loans are generated reference records. Real servicing data, approved company/disclosure text and stronger identity verification are needed before production use. The owner-requested name check remains temporary. |
| Production compliance data | National DNC/known-litigator feeds, independently verified timezone evidence and the applicable state-specific policy/disclosure matrix are not integrated. Stored flags and configured calling hours do not replace those sources. |

Telephone and SMS connectivity are now verified for the expressly authorized team workflow. This does not authorize general borrower dispatch. A delivered link is not a received payment. Overdue promises wait for reconciliation rather than an invented payment result.

Specialist callbacks reserve an available configured 15-minute staff slot and enter the human worklist as awaiting_staff. Staff must fulfill that appointment; these records do not automatically launch an AI collection call. Real calendar synchronization and automatic staff appointment fulfillment are not verified or claimed.

Browser-to-phone audio now has an incoming browser-client implementation, but TWILIO_BROWSER_API_KEY and TWILIO_BROWSER_API_SECRET are not configured. It refuses to dial instead of moving the browser borrower to a phone or dialing a matching number twice. Credential creation remains unapproved after clarification requests. Real audio not verified. Staff schedules have been removed per owner direction: enabled staff are assumed available, priority order is editable, and confirmed busy/no-answer moves to the next person.


Latest privacy/cost decision (supersedes earlier pause/resume notes): browser AI transport ends before human audio is accepted. The human journey remains ongoing in UI, but the AI is not kept connected to listen or wait through it. No billing-free Vapi pause exists. Automatic context-preserving AI reconnection and PSTN return-to-assistant are deferred; do not promise them. Browser signing credentials remain missing. See ASSUMPTIONS_AND_DECISIONS.md for the consolidated current register.
