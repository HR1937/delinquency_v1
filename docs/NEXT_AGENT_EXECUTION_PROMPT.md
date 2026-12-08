# Continue the mortgage servicing operations implementation

## Record provenance decision (latest correction)

The import preserved data; it did not establish genuine borrower identity or authorize adopting historical behavior. Read-only inspection confirmed 30 seeded accounts and five generated batch scenarios (`account_dnc`, `clean_eligible`, `cooldown_active`, `no_consent`, `v1_restriction`). Thus all 35 are reference accounts. `is_seeded=false` alone is insufficient evidence.

`domain/accounts/RecordProvenance.ts` centralizes the rule using the original seeded/batch/scenario markers. No imported rows were deleted or rewritten for this separation. Default account lists, campaign member counts/queues and account-linked operational lists exclude reference records. The operational summary now reports zero current accounts, zero waiting members, zero due follow-ups and zero open human cases; 35 reference accounts remain separately recoverable. Accounts & Contacts provides a read-only reference-history view; list APIs accept `scope=reference`. Activity remains a historical audit trail.

Queue preparation skips reference accounts. Current shared dispatch evaluation, enrollment, scheduling and SMS provider boundaries reject them. Internal verification does not change provenance. Genuine operator-entered records must be supplied with actual servicing/contact information; do not relabel samples or manufacture replacements to populate the UI. Historical memberships, callbacks and browser session remain source evidence, not live operational work or proof of successful calling.

Focused regression: 49 pass, zero fail, 126 assertions. Full suite: 217 pass, 50 fail, 267 tests; remaining failures require triage and include changed reference-scope behavior. Production build passes with the existing bundle-size warning. Native Chrome inspection confirmed zero operational members/follow-ups/cases. Browser automation attachment was unavailable during the final reference-toggle check, so the toggle itself was build-checked but not successfully clicked in that final UI pass. Live API confirmed zero operational accounts and 35 reference records.


Work in `D:\hetu-delinquency\out-intern-delinquency-proj2`. This is a continuation, not a new product-design exercise. Read `docs/FINAL_IMPLEMENTATION_AND_HANDOFF.md`, the current code and `docs/original-spec.pdf`. The owner supplied the Full Project Ownership prompt; its requirements include genuine contact ownership, persisted operational controls, real browser voice, connected workflows, no fabricated success, actual verification and comprehensive handoff. The PDF is the business source; code/database observations establish current state. Resolve discrepancies explicitly.

## Decisions already made

Keep the Bun/Hono/Drizzle/PostgreSQL backend and React/Vite frontend. Use the owner-managed Vapi assistant for browser transport. Navigation is fixed at Overview, Campaigns, Accounts & Contacts, Contact Eligibility, Conversations, Follow-ups, Human Review, Compliance & DNC, Servicing Delivery, Activity, and Settings & Integrations. SMS history belongs contextually under Conversations. Technical diagnostics are expandable. Simulator interfaces do not belong in ordinary operations.

The new console is `apps/frontend/src/OperationsConsole.tsx`, exported by `App.tsx`, styled by `operations.css`. New backend routes are `src/routes/browser.ts` and `src/routes/operations.ts`; the legacy API remains in `src/index.ts`. Shared evaluation is `domain/eligibility/EvaluationService.ts` plus `PreDialChecks.ts` and `PreDialGate.ts`. Follow-ups use `jobs/DurableJobScheduler.ts`. Controls use `domain/settings/OperationalSettingsService.ts`. Browser tool definitions and HMAC signatures use `providers/vapi/BrowserTools.ts`. Provider safeguards are enforced in `VapiClient.ts` and `TwilioSmsService.ts`.

## Actual current state

Operational data is in Neon endpoint `ep-tiny-hat-b3ly3e37`, database `neondb`; use the ignored `.env`. Tests use the explicitly disposable local `.env.test` database. Do not print credentials or copy them into documents. Configuration is root-relative regardless of cwd; `db/client.ts` uses the shared config.

Historical data was imported successfully from a PostgreSQL 17.10 SQL dump. The transferred custom archive is corrupt and must not be restored. The normalized SQL exactly matches SHA-256 `e76e82ca907c2dc42d63105539f28a890f876e5c9a147d5240d85da61bced492`. It was staged locally and all 581 source rows verified before commit. Source IDs were retained. Existing target records were preserved; the conflicting settings row is in `import_archive.source_conflicts`. Three empty setup templates were archived. Private backups and verification evidence are under ignored `.cache/database-import`. Do not commit them or rerun the importer blindly.

There are 35 loans, 35 borrowers, 36 numbers, 58 preserved memberships and zero internally verified contacts. The 1–30 and 31–59 campaigns are paused with 19 and 11 enrolled members. Verified Contacts is active with zero active members and 20 paused memberships; those 20 were reconciled with membership and state-change audits. Carrier hygiene is true for 35 numbers and never counts as internal verification. One historical browser session has unconfirmed live-provider provenance. Actual PSTN attempts and SMS rows are both zero. One callback, three jobs and one human case were imported. Preserve source seeded/batch flags and do not infer genuine identity from `is_seeded=false`.

Migrations `001_operations_integrity.sql`, `002_conversation_outcomes.sql`, `003_conversation_provenance.sql` and `004_callback_links.sql` are applied and tracked. They are additive; the old migration's business-data rewrites were removed. Seeding operational data is blocked. The source's extra empty `integration_health` table was preserved during import, although the current ORM does not use it.

The local console is on port 5173 and API on 3000. This PC's observed ngrok URL is `https://unethereally-plethoric-natalee.ngrok-free.dev`, forwarding to 3000; inspect `http://127.0.0.1:4040/api/tunnels` rather than assuming a stale address. Public health returns 200 and public operations summary 403. Management stays loopback-only. Browser Testing is enabled; telephone, SMS and autodispatch deployment ceilings are disabled.

Canonical Vapi assistant `e990ce6c-c8ef-4148-97e2-a680b465a66d` was retrieved read-only as `Borrower Delinquency`. It had no saved tools or server URL. The code supplies tools/context/routing as per-call overrides while retaining the saved prompt/persona/voice/first message. This runtime tool integration is not yet confirmed by a genuine audio call.

Build passes. Current workflow suite has 49 passing tests, zero failures, 126 assertions. Isolated browser verification covered account creation, explicit verification, reload persistence, enrollment, queue preparation, channel eligibility, follow-up persistence and human-case resolution. The complete inherited suite remains red: 217 passed, 50 failed in the last run. Failure names are in `.cache/provenance-full-tests.log`; do not treat every failure as obsolete without inspection. Genuine audio and external servicing delivery are unverified.

## Required safety boundaries

- Never change or synchronize the saved canonical Vapi prompt/persona without explicit owner authorization. Do not run the prompt-sync script.
- Never fabricate borrowers, numbers, consent, internal verification, memberships, conversations, provider attempts or external acknowledgements.
- A team member must actually confirm a number belongs to the intended person. Database presence, carrier hygiene and allowlisting do not establish this.
- Do not place a real PSTN call or send SMS in testing without explicit authorization and an approved destination. Keep deployment ceilings disabled during independent work.
- Browser transport may not dispatch telephone/SMS. A local callback or escalation must be labelled as locally created; it is not a transfer or delivered servicing update.
- Preserve imported history and existing target data. Use reversible migrations and audit meaningful corrections. Do not use restore `--clean` against Neon.
- Use disposable fixtures for tests and browser verification. Never run seed/reset/cleanup scripts on Neon. Test provider credentials must remain blank.

## Ordered execution tasks

### 1. Triage the complete regression suite

Run `bun run test:workflows`, `bun run test` and `bun run build`. Inspect the actual failures and source before editing. Group each failing expectation as retired behavior, missing baseline asset, test isolation defect or real regression. Replace obsolete synthetic-default and simulated-success tests with the new persisted-session contract, explicit verification and truthful preview behavior. Preserve coverage of security, DNC, consent, ownership, deduplication, atomic processing and disabled controls. Do not skip a meaningful failure merely to get a green result. Record exact command, counts and remaining failures.

Important files: `tests/integration/campaign-driven-voice.test.ts`, `operational-settings-and-qa-boundary.test.ts`, `phase2-console-and-qa.test.ts`, `phase3-operational-workflows.test.ts`, `phase8-consolidation-and-gates.test.ts`, `test-isolation-and-sms.test.ts`, `escalation-contact-service.test.ts`, and frozen-asset tests. Some assert nonexistent original prompt files or old hashes; do not invent the missing source artifacts. New acceptance coverage is `tests/integration/operations-workflow.test.ts` and `tests/unit/browser-channel.test.ts`.

Completion: each applicable behavioral expectation passes; retired expectations have documented replacements; no operational data or provider side effect was used as test scaffolding.

### 2. Finish linked lifecycle and transaction correctness

Inspect campaign enrollment/reactivation and primary-number changes in `index.ts`, scheduling/callback routes and `DurableJobScheduler.ts`. Primary-number demotion/insertion now uses a transaction and account row lock; verify selected contact belongs to the chosen borrower/loan even on reactivation. Migration 004 adds an explicit callback/job link and completion coverage. Check remaining legacy matching paths and rescheduling rather than assuming the new link covers every historical record. Ensure cancellation cannot be resurrected by the callback poller. Audit changes and retain original source/provenance.

The account drawer now supports adding co-borrowers and selecting the actual contact owner, with identity-binding coverage. Archived campaigns have a contextual history toggle. Verify broader edit/remove/reactivation lifecycle behavior without restoring simulator navigation. Keep the final navigation decisions. Validate using actual UI actions against a disposable database, refresh and inspect the exact database relationships.

### 3. Finish eligibility and dispatch hardening

Review `EvaluationService`, `PreDialChecks`, scheduler and final provider boundaries together. Test expired/future/recurring restrictions, DST transitions, overnight preferred hours, caps across all actual attempts, foreign-number selection, DNC scope, stale sessions and capacity reservations. Ensure parallel workers cannot exceed capacity or dispatch a duplicate provider call. The adapter excludes the current reserved attempt from self-cooldown checks; preserve that behavior while serializing reservation.

Do not add a made-up risk formula or assume higher DPD is automatically higher priority. Use recorded source priority with explicit provenance, then contact history and PTP timing. The unused inherited `PriorityScorer` must not become production policy. The PDF does not define C9/B1 labels or a state-by-state matrix. Document source gaps and require authoritative policy instead of silently inventing definitions. The current 08:00–21:00 window and mobile-specific consent rule do not prove production legal compliance.

Completion: meaningful concurrency/clock tests pass, operator evidence matches actual inputs, forbidden work remains blocked and nothing is silently reclassified to become eligible.

### 4. Verify genuine browser voice and runtime tool registration

Dependency: explicit confirmation of a genuine contact. Zero numbers are internally verified after import. Allow the owner/team to record actual confirmation through the interface; do not grant it on their behalf from a report or credential file.

Use the configured canonical assistant with `@vapi-ai/web`. Check the installed SDK and current official Vapi documentation. Verify that same-provider model overrides attach only per-call functions without replacing saved system messages. Validate function payload shapes, signed callback routing, duplicate callback handling and provider reports. Do not modify the saved prompt to make the integration easier.

Exercise real microphone input and audible output, natural conversation, live final transcription, tool calls with actual results, end/disconnect/error handling, snapshots, summary/outcome, refresh/reopen and turning Browser Testing OFF during a session. Inspect `conversation_sessions`, related callbacks/cases/compliance/payloads and audit events. Confirm telephone and SMS row counts do not increase. Do not present SDK initialization, a modal, synthetic transcript or tool invocation as successful audio/workflow evidence.

Completion: a genuine conversation is heard and recorded; actual provider/session identifiers and persisted evidence support each claim. If user participation is needed for microphone speech or ownership confirmation, request only that concrete step after preparing everything else.

### 5. Implement external servicing delivery

Dependency: the real servicing-system API contract, endpoint, credentials and approved test environment. The current outbox is local-only. Inspect schema fields for payload, state, retry metadata and external reference. Implement a destination adapter with bounded retries, idempotency keys, attempted/delivered/failed states, acknowledgement validation and explicit external references. Integrate it with current browser and telephone outcomes without fabricating success or requiring a fake telephone attempt for a browser session.

Test against a contract fixture first; label that evidence accurately. Only call a real destination when authorized and configured. No local insert or HTTP 2xx alone should become an invented acknowledgement. Completion requires external read-back/acknowledgement evidence for the actual target and truthful UI inspection of the transmitted payload.

### 6. Complete production-readiness gaps and final product review

Finish retry/fallback processing and actual source priority behavior; validate configured recording, retention/redaction and human handoff against requirements. Resolve state hours, consent scope, national/known-litigator inputs and Reg X treatment through the owner's authoritative policy. Improve pagination/component organization/bundle size after functionality, not as a substitute for it.

Navigate every workspace using real user actions, check that effective controls and errors are understandable, reconcile dashboard counts to exact queries, and verify historical provenance. Use browser automation for significant operator workflows. Run appropriate tests/builds once after final fixes. Update both handoff documents to the actual final state with remaining dependencies, exact evidence and explicit distinctions between implemented, unit-tested, integration-tested, browser-tested, database-verified and provider-verified.

Do not claim completion merely because the focused suite passes. Do not reopen settled product-design decisions or replace the stack. Continue independent work when a dependency blocks one task, and report the exact remaining requirement rather than fabricating evidence.
