# Temporary execution checkpoint — 25 November 2026

This is a historical progress record and temporary execution checkpoint, not a final acceptance or project handoff. The user retains the original scope and has delegated product and implementation decisions. The usage-limit strategy is: reconstruct progress first, complete exactly one bounded task, verify it, update this record, then stop. Existing files named `FINAL_IMPLEMENTATION_AND_HANDOFF.md` and `NEXT_AGENT_EXECUTION_PROMPT.md` were created earlier; this checkpoint does not regenerate them or claim the project is finished.

All repository paths below are relative to `D:/hetu-delinquency/out-intern-delinquency-proj2`. They identify actual files. Credentials and borrower payloads are intentionally excluded. Historical order is reconstructed from conversation notes, current diffs, migrations and retained logs; it is not an invented minute-by-minute activity log. Git contains only the initial commit, so intermediate edits cannot be reconstructed from commits.

## 1. Original understanding and starting condition

The product is an operator platform for early mortgage delinquency, primarily 1–59 days past due. It should connect genuine borrower/loan/contact information to compliant outreach, deterministic eligibility, AI conversations, truthful outcomes, callbacks, human intervention and servicing updates. Operators need to know which account/contact is involved, why contact is allowed or blocked, what actually happened, what needs action and whether an external system acknowledged delivery.

The first request was repository setup: clone `https://github.com/HR1937/delinquency_v1.git` into the existing workspace while preserving local work and ensure the repository root is `out-intern-delinquency-proj2`. The resulting checkout is on `main`, initial commit `aecc5b4` (`Initial project commit`). No assistant implementation commit has been made.

The requirements source was read completely: 14 pages of `docs/original-spec.pdf`, including extracted text and rendered visual inspection. The user confirmed it matches the document titled “Early-Stage Delinquency AI Voice Agent — Requirements Spec.” Both supplied copies of the approximately 43,868-character, 20-section Full Project Ownership prompt were read. Initially I treated the prompt as reading-only; the user corrected this and explicitly required implementation. That delay was a process mistake, not a missing requirement.

### Requirements extracted from the original specification

- Use delinquency scope and servicing data to select accounts and communicate actual overdue/cure amounts. Keep loan, borrower and multiple contact records distinct.
- Verify identity before revealing sensitive loan details; use appropriate disclosures. Never collect bank/card credentials through voice.
- Respect DNC, telephone consent, borrower-local calling windows, recorded contact preferences, protected/legal handling and human escalation. General hours are 08:00–21:00; narrower state policy may apply.
- Use tool-backed context, identity checks, payment-channel information, callback scheduling, escalation, compliance flags and disposition capture. Do not pretend a tool invocation succeeded.
- Consider roll-rate risk, elapsed contact history and promise-to-pay timing for prioritization. The document gives factors, not a numeric risk formula.
- Track actual provider conversations, transcripts, outcomes, follow-ups and audit/monitoring information. Servicing write-back means an external acknowledgement, not merely a local database insert.
- Measure operational outcomes and failures truthfully. Consent, verification, contact hygiene, destination authorization and successful provider delivery are different facts.

The PDF names ElevenLabs. The existing repository and execution prompt use the owner's canonical Vapi assistant, so Vapi was retained. The PDF does not define C9/B1 or enumerate twelve named gates; C1–C12 are inherited implementation identifiers, with C2 split into three checks. Mobile-only consent wording conflicts with broader AI-voice wording elsewhere in the source. The inherited mobile telephone rule remains pending authoritative policy resolution; no legal/compliance readiness is claimed.

### Previous implementation

The repository already contained Bun/Hono/TypeScript, PostgreSQL/Drizzle, shared contracts, React/Vite, Vapi/Twilio clients, deterministic gate code, campaign/member/contact entities, scheduler, callbacks, compliance, outbox and extensive phase-labelled tests. `App.tsx` was approximately 9,263 lines, mixing operator features with QA/simulation, repeated browser panels and diagnostics. The initial commit is the source of that earlier work; the phase-labelled features were not all newly written during this chat.

Major starting problems included cwd-sensitive environment loading and a separate database fallback; no checked-out live `.env`; no local canonical runtime database; invented/default input and financial values; internal verification confused with carrier hygiene; simulator success mixed with operational evidence; environment-only versus persisted controls; incomplete browser session/tool persistence; dispatch paths with different context loading; repeated data rewrites in the migration runner; fake-success SMS/outbox behavior; unclear callback links; and an overly large interface. Some inherited tests asserted those old behaviors or nonexistent frozen prompt assets. These findings did not establish that every old feature was broken or every old test was obsolete.

The intended final product is the decided eleven-workspace console below, with genuine data, auditable actions, real browser voice, guarded external integrations and clear pending/failed/local/delivered states. It is not yet fully achieved.

## 2. Product and architectural decisions

| Decision | Reason | Implemented state |
| --- | --- | --- |
| Retain Bun/Hono/Drizzle/PostgreSQL and React/Vite | Preserve functioning infrastructure and relationships | Implemented |
| Use Vapi canonical assistant, per-call context/tools | Existing integration and owner restriction on saved prompt/persona | Implemented; genuine audio/tool registration still unverified |
| Separate browser sessions from PSTN attempts | Browser use is not a telephone call | Schema/routes/UI/tests implemented |
| Separate internal verification, carrier hygiene, consent, DNC and destination approval | One does not prove another | Implemented; explicit verification evidence required |
| Keep saved controls authoritative under deployment ceilings | UI toggles must affect actual execution | Implemented and tested in focused paths |
| Require actual input and retain unknown financial/risk values | Avoid fabricated borrowers/amounts | Implemented |
| Persist queues without automatic mass dial | Preparing operator work is not dispatch | Implemented/tested |
| Preserve source history, exclude generated records from operations | Imported samples do not establish genuine borrower identity | Implemented after correcting initial import presentation |
| Use additive tracked migrations, no routine business-data rewrites | Preserve source data and auditable history | Four migrations applied |
| Label local servicing writes honestly | External delivery requires an actual adapter/acknowledgement | Implemented; adapter absent |
| Use disposable databases for fixtures and browser verification | Tests must not modify Neon or contact real providers | Implemented for new coverage; full-suite isolation still needs triage |
| Do not invent a priority formula | Source provides factors, not weights | Operational queue uses recorded score/history/PTP; provenance/ties need further work |

Final navigation is decided, implemented and not awaiting another redesign:

1. **Overview:** live totals, due work, human attention, contact integrity, effective channels.
2. **Campaigns:** campaign creation, membership, lifecycle, queue preparation, recorded prioritization, archived history.
3. **Accounts & Contacts:** actual borrower/loan input, amounts/restrictions, co-borrowers, numbers, verification, consent, DNC and read-only reference history.
4. **Contact Eligibility:** campaign/account/contact/channel selection and explanatory evidence.
5. **Conversations:** real browser transport, saved session detail, separate telephone attempts, contextual SMS history.
6. **Follow-ups:** scheduled operator work, callbacks, borrower-local/IST times, completion/cancellation.
7. **Human Review:** cases, assignment, resolution and escalation contacts.
8. **Compliance & DNC:** persisted suppression and compliance evidence.
9. **Servicing Delivery:** payload and true delivery state; external send disabled without an adapter.
10. **Activity:** consolidated historical audit trail.
11. **Settings & Integrations:** controls, deployment ceilings, configuration readiness and explicit read-only connection checks.

Default QA/simulator navigation, duplicate browser surfaces, duplicate logs and standalone SMS navigation were removed from the new operator UI. Engineering simulator endpoints remain restricted to opted-in disposable environments; source QA history was preserved. `App.tsx` now exports `OperationsConsole`; old interface code was replaced rather than maintained in parallel. The account drawer uses a lower overlay layer than forms so verification/contact dialogs remain usable. Pending work is functional acceptance, lifecycle hardening and integrations, not reopening the navigation decision.

## 3. Chronological implementation history

### A. Setup, source reading and baseline validation

Inspected the existing destination before cloning, preserved existing files and established the requested repository root. Read the supplied requirements/prompt and compared them with inherited code. Installed dependencies using Bun and retained the lockfile. The initial runtime lacked `.env`/Vapi credentials and canonical data. Located PostgreSQL 16 tools and created separate local scratch/runtime/test databases while configuration was missing. These were not the user's previous laptop database and were not claimed as migrated data.

Initial unit validation retained in `.cache/unit.log` recorded 30 pass/2 fail. Subsequent focused work recorded 36 pass/0 fail across three files. There is no retained all-green initial full-suite result.

### B. Configuration, model integrity and shared evaluation

- `apps/backend/src/config.ts`: resolve `.env` and `.env.test` from repository location using `import.meta.url`, not shell cwd; test override is explicit; remove hardcoded real destination defaults.
- `apps/backend/src/db/client.ts`: consume the single validated configuration; remove silent local connection fallback; add connection timeouts/pool limits.
- `.env.test`: retain the user's allowlist edit; keep a disposable local URL and explicitly blank live provider credentials to avoid inheriting them from runtime.
- `apps/backend/src/db/schema.ts`: allow unknown principal/rate/P&I and missing recorded priority; add browser outcome/provenance fields, outbox session relationship/delivery metadata and explicit scheduled callback link.
- `apps/backend/src/db/run-migration.ts`: replace the old approximately 381-line rewrite-heavy runner with tracked additive SQL under a transaction/advisory lock. Stop seeding contacts, changing consent or silently reconciling memberships during migration.
- `apps/backend/src/db/seed.ts`: refuse operational databases; allow only explicitly opted-in disposable test databases.
- `domain/eligibility/PreDialChecks.ts` and `PreDialGate.ts`: channel-specific contact readiness, protected/legal flags, invalid-timezone fail-closed behavior, correct midnight/overnight preferred hours, actual daily/weekly/cycle attempts/cooldown and dated/recurring restrictions. Pass the evaluated instant into C9.
- New `domain/eligibility/EvaluationService.ts`: centralize fresh loan/campaign/contact ownership, account/number DNC, restrictions, callbacks, all actual attempts and channel capacity. Exclude the reserved attempt from self-cooldown; resolve the selected contact's borrower rather than automatically returning the primary identity.

### C. Persisted browser voice and provider boundaries

- New `routes/browser.ts`: authorize sessions against persisted controls, membership, campaign state, current eligibility and configured canonical assistant. Persist a session before starting the SDK; implement transcript snapshots and idempotent completion without caller-invented borrower outcomes.
- New `providers/vapi/BrowserTools.ts`: define per-call functions, route canonical tool names, sign session callbacks with HMAC and bind their lifetime.
- `index.ts`: signed `/webhooks/browser/:sessionId/:token`, call/session/type binding, tool-call ID deduplication, context/identity/local callback/local human-case/compliance/disposition tools and provider end-report persistence. Browser transport rejects telephone/SMS/email effects. Sensitive identity answers are omitted from normal tool argument logging.
- Corrected ordinary Vapi webhook event identity to include event type plus provider call ID; using only call ID could discard a later end report.
- Legacy QA context/start/completion routes are rejected or redirected to the current persisted contract rather than inventing a successful conversation.
- `providers/vapi/VapiClient.ts`: read-only canonical retrieval and final outbound checks for deployment/effective settings, reserved attempt, active membership, selected contact, fresh eligibility and approved/allowlisted destination. Saved assistant prompt/persona was not changed.
- `providers/twilio/TwilioSmsService.ts`: effective SMS controls at the provider boundary, actual consent/DNC/contact checks, no fabricated SID/message row for previews and no hardcoded recipient substitution.
- `domain/disposition/PostCallProcessor.ts`: process under transaction and call-row lock, avoid duplicate post-call effects/outbox on repeated reports, require actual callback datetime and label local persistence honestly.

### D. Operator API and full console replacement

- New `routes/operations.ts`: actual summary, configuration readiness, explicit non-dispatching provider checks, persisted queue preparation, audited Verified Contacts reconciliation, channel eligibility evidence and borrower edits.
- `index.ts` account/contact routes: require real names/loan/DPD/amount/contact input instead of Jane Doe/random numbers/default consent; transactional creation; new contacts unverified; verification requires confirming person and evidence; revocation is audited. Primary-number changes now use a transaction and account row lock. Co-borrower creation and contact-owner selection were added; account detail returns the borrower list.
- `index.ts` campaign routes: validate DPD, contact ownership and explicit verification for Verified Contacts; keep campaign readiness distinct from actual execution; retain membership/state-change audits. Removed newly invented DPD scoring from the operational queue.
- `index.ts` schedules/human/compliance/outbox: offset-aware instants/IANA validation, persisted actions/audits, case status/priority handling, exact local payload display; retry returns unavailable when no external adapter exists.
- `domain/settings/OperationalSettingsService.ts`: persisted browser state instead of a legacy environment-only override; validate setting booleans; preserve deployment ceilings.
- `jobs/DurableJobScheduler.ts`: durable atomic claims/lease recovery, due work awaiting an operator while outbound is disabled, fresh guarded outbound execution and actual provider acceptance/failure handling. Retry/capacity concurrency is not fully accepted.
- `apps/frontend/src/OperationsConsole.tsx`, `operations.css`, `App.tsx`, `index.css`, `index.html`: implement the eleven workspaces, responsive operator layout, forms/drawers, 15-second refresh, IST/New York/Los Angeles clocks, control switches, evidence, genuine SDK lifecycle, transcript/history, follow-ups, human cases and audit. Duplicate simulator/diagnostic navigation removed.
- `apps/frontend/vite.config.ts`: proxy API traffic to loopback; optional `VITE_BACKEND_TARGET` allows isolated UI verification.
- `utils/security.ts`: allow isolated UI origin 5174 only in test mode; retain management network boundary.
- `package.json`: correct test invocation and add focused `test:workflows`; `.gitignore` excludes `.cache` evidence/private exports.

### E. Actual UI verification and configuration restoration

Viewed all eleven operational workspaces in Chrome, checked forms and overlays, disabled Browser Testing, reloaded and confirmed OFF remained effective, then restored it. Created three empty campaign templates before source history was available. In a separate disposable environment (UI 5174/API 3001), created one explicit fixture, recorded verification evidence, reloaded, confirmed consent remained missing, enrolled it, prepared a queue and compared browser versus telephone eligibility. Saved an exact-time follow-up; created/assigned/resolved a human case; reloaded and inspected audit evidence. No fixture was used for a real provider conversation.

The user added `.env`, initially pointing at localhost. After the user specified Neon `ep-tiny-hat-b3ly3e37`, retrieved the connection through the authorized signed-in Neon console and saved it to ignored `.env`. An intermediate UI edit briefly put it into `.env.example`; it was immediately removed and the example restored. Current `.env.example` is marked modified from line-ending handling but has no semantic credential diff. Do not publish `.env` or private cache files.

Inspected the local ngrok agent rather than trusting duplicated pasted URLs: this PC used `https://unethereally-plethoric-natalee.ngrok-free.dev` forwarding to 3000; the pasted `unteamed-uriah-shelteringly` address returned 502. Updated local base/browser callback routing. Public health returned 200; public management summary returned 403. Read-only Vapi GET retrieved canonical assistant `e990ce6c-c8ef-4148-97e2-a680b465a66d`, name `Borrower Delinquency`, with no saved tools/server URL. This proves credentialed retrieval, not successful per-call tools or audio. Twilio runtime delivery and external servicing delivery were not tested.

### F. Old-device export, verified import and correction

Prepared `docs/OLD_DEVICE_DATABASE_EXPORT_PROMPT.md` for the old laptop. The user returned an inspection/manifest, then the custom archive and pasted SQL. `scripts/verify-database-export.py` validates SQL statements/COPY blocks, normalization/hash and the 28-table/581-row inventory. `apps/backend/scripts/inspect-import.ts` compares staged/target columns; `import-history.ts` backs up the target, imports in dependency order in a transaction and verifies source columns before commit. See section 4 for exact integrity details.

Archived three known-empty setup templates rather than deleting them. Audited reconciliation paused 20 historical Verified Contacts memberships with no internally verified number, retaining all relationships and adding 20 membership audits and 20 state-change records. No consent or verification was granted.

The initial post-import UI counted the 35 source accounts and their historical work as current operations. The user challenged that judgment. I acknowledged the mistake and read origin markers: 30 explicit seeds plus five named generated scenarios. New `domain/accounts/RecordProvenance.ts` centralizes classification. Updated `index.ts`, `operations.ts`, shared evaluation and SMS provider boundaries to separate reference records and reject live operations. Updated `OperationsConsole.tsx` with read-only reference history. No source rows were deleted or relabelled to make counts look real. Live API and native Chrome dashboard verified zero operational accounts/members/due work. The final reference-toggle click itself was not completed because browser attachment/native interaction failed; frontend build and API scope were verified.

### G. Linked lifecycle and later regression work

Migration 004 added explicit callback IDs on jobs; browser and post-call callbacks link their job, completion updates its actual callback, and the callback poller uses the explicit ID. Legacy unlinked records/rescheduling/cancellation polling still need inspection. Co-borrower contact identity binding and atomic primary-contact changes received focused coverage. Archived campaign visibility was added contextually.

New tests are `tests/unit/browser-channel.test.ts` and `tests/integration/operations-workflow.test.ts`. Existing unit eligibility/contact tests remain in the focused command. Builds passed through multiple iterations; full-suite failures were retained rather than hidden. `README.md` was rewritten to remove unsafe old force-push/seed/prompt-sync setup guidance. Existing implementation/continuation notes and regression inventory were written before this temporary-checkpoint request. They are evidence, not acceptance certificates.

## 4. Database and data history

### Current target and import integrity

Runtime `.env` targets Neon `ep-tiny-hat-b3ly3e37-pooler.c-4.ap-southeast-1.aws.neon.tech`, database `neondb`, because the user explicitly selected that shared endpoint across devices. Tests use local `delinquency_disposable_test`. Local scratch/staging databases remain; do not confuse them with runtime or delete them casually.

Source: old laptop PostgreSQL 17.10, `localhost:5432/delinquency_poc`. Received custom archive: 183,986 bytes, SHA-256 `bd67aebd3d3ff09e573cab33d45a3f55a63e74097b3d57693a84f122962dcb4c`; expected 140,333 bytes/hash `d244da3fa49a0fb840c60369b316ee4235f3c3f7d7ea680304bc58e9840b2389`. It contained replacement bytes and was not restored. Local pg_restore 16 also could not read its archive version; corruption alone was sufficient reason to reject it.

Pasted SQL normalized CRLF to LF: exactly 658,172 bytes/hash `e76e82ca907c2dc42d63105539f28a890f876e5c9a147d5240d85da61bced492`, matching the manifest. Restored transactionally into new `delinquency_import_20261125`; only `SET transaction_timeout = 0` was removed in the staging-compatible copy because PostgreSQL 16 lacks that PostgreSQL 17 setting. The verified source copy is unchanged. Schema comparison found no type mismatch. The unused empty source `integration_health` table was retained.

Target backup precedes the merge. All 581 source rows were accounted for: 580 inserted, one conflicting `operational_settings/default` source row retained with target version in `import_archive.source_conflicts`. Target settings were preserved. No target row was deleted. IDs and foreign-key relationships were preserved. Sensitive backups/SQL/logs live only in ignored `.cache/database-import`; do not commit them or rerun the import blindly after audited status changes.

### Provenance and operational scope

Thirty loans have `is_seeded=true`, no batch and no scenario. The other five have batch IDs and scenarios `account_dnc`, `clean_eligible`, `cooldown_active`, `no_consent`, `v1_restriction`. Thus all 35 are known reference records, even though five have `is_seeded=false`. Zero contacts were internally verified. Carrier hygiene was true for 35 of 36 numbers and does not change that conclusion.

Classification uses original seed/batch/scenario markers without deleting or altering history. Default account lists, campaign member counts/queues and account-linked work lists exclude reference records. `scope=reference` explicitly exposes supported historical lists; Accounts & Contacts has a read-only reference view. Activity remains historical. Queue preparation skips references. Shared live evaluation rejects them, as do enrollment, schedule creation and SMS boundaries. This does not prove every inherited diagnostic/legacy endpoint uses the same scope; cross-surface consistency remains a review item. No “promote sample to real borrower” operation was implemented. Operator-entered records are not independently verified source-system imports; their supplied identity/contact evidence remains essential.

### Applied migrations and changed relationships

1. `001_operations_integrity.sql`: nullable `servicing_outbox.call_attempt_id`; optional FK `conversation_session_id` with partial unique index; external reference/last-attempt/next-retry metadata; local delivery default; remove invented loan priority/UPB/rate/P&I defaults.
2. `002_conversation_outcomes.sql`: `conversation_sessions.summary` and structured outcome JSON.
3. `003_conversation_provenance.sql`: source provenance defaults to `legacy_unverified`; new live sessions mark `live_browser`.
4. `004_callback_links.sql`: nullable `scheduled_jobs.callback_id` FK to callbacks and index. Historical records are not guessed/backfilled.

All four are confirmed in the latest Neon migration ledger. Loans, borrowers, phones, campaign members, callback/job, session/outbox and call/outbox relationships remain distinct. No additional migration is implied by this checkpoint.

### Actual counts, observed at 17:59 IST on 25 November 2026

| Scope | Actual count/state |
| --- | --- |
| Operational accounts / active contact numbers / internally verified contacts | **0 / 0 / 0** |
| Operational enrolled members / due follow-ups / open human cases | **0 / 0 / 0** |
| Nonarchived campaign configurations | 3: Verified Contacts active; 1–30 and 31–59 paused |
| Active campaign configurations | 1; this does not mean an account is queued or a call is running |
| All stored campaigns | 8, including 5 archived (3 empty setup templates plus 2 source archived) |
| Preserved loans / borrowers / numbers | 35 / 35 / 36 reference records |
| Preserved campaign memberships | 58; 19+11 active source relationships in paused campaigns; 20 Verified Contacts relationships paused; archive history retained |
| Stored internally verified / hygiene-verified numbers | 0 / 35 |
| Historical sessions / callbacks / jobs / human cases | 1 / 1 / 3 / 1, associated with reference accounts |
| Actual PSTN attempts / SMS messages / servicing outbox / provider webhook events / PTP commitments | 0 / 0 / 0 / 0 / 0 |
| DNC / temporary restriction records | 2 / 2 |
| Eligibility history / state-change rows / membership audit rows | 255 / 114 / 21 |
| QA scenario batches / QA simulation runs / escalation recipients | 35 / 9 / 3, preserved history/configuration |
| Operator sessions / operational settings / verified destinations / integration health rows | 9 / 1 / 1 revoked destination / 0 |
| Tracked additive migrations | 4 |

Source session `SESS-20261123-DEMO1` and its recorded duration/outcome do not prove live audio on this PC. Source contacts/recipients are not auto-confirmed by being stored. Remaining integrity risks include unlinked legacy callback jobs, stale stored priority provenance, membership reactivation contact selection, parallel dispatch reservations, inherited endpoints with inconsistent scope and full-suite test-state interaction. Current reference exclusion is logical, not a physical move into a separate database/schema.

## 5. Testing and build history — what the evidence proves

| Stage/evidence | Result | Interpretation |
| --- | --- | --- |
| Earlier report mentioning 259 tests | **Not substantiated by retained logs/context available here** | User references it; no 259-test execution summary found. Do not convert it into 259 passing tests or a green baseline. |
| `.cache/unit.log` | 30 pass, 2 fail, 32 tests; 76 assertions | Early subset, not complete acceptance |
| `.cache/targeted-tests.log` | 36 pass, 0 fail, 3 files; 85 assertions | Focused unit behavior after initial fixes |
| `.cache/workflow-tests.log` | 7 pass, 0 fail; 25 assertions | Early persisted workflow coverage |
| `.cache/current-tests.log` | 43 pass, 0 fail, 4 files; 110 assertions | Combined focused stage |
| `.cache/full-tests.log` | 231 pass, 43 fail, 274 tests/22 files; 942 assertions | Earlier full-suite baseline remains red |
| Earlier implementation notes | 46 pass, 0 fail, 113 assertions | Retained note rather than a distinct current raw log; later superseded |
| `.cache/final-full-tests.log` | 220 pass, 42 fail, 262 tests/22 files; 891 assertions | Later full suite; not a green result |
| `.cache/final-workflows.log` | 48 pass, 0 fail; 120 assertions | Callback link/co-borrower stage |
| `.cache/provenance-workflows.log` | **49 pass, 0 fail; 126 assertions** | Adds reference exclusion/preservation/enrollment/live eligibility rejection |
| `.cache/provenance-full-tests.log` | **217 pass, 50 fail, 267 tests/22 files; 883 assertions** | Latest complete run before this checkpoint task; failures must remain visible |
| Multiple `build-*.log`, `final-build.log`, `provenance-final-build.log` | Production builds passed | Contracts/backend bundles and frontend TypeScript/Vite compile; frontend bundle warning around 612 KB remains |

Different totals reflect changing code/coverage and setup/teardown failures; they are not a reliable measure of deleted requirements or a monotonic improvement. Backend bundling is not proof of complete backend static type analysis. Some early commands failed because shell/runtime/network permissions or import paths were wrong; failed attempts do not count as successful checks.

Focused coverage includes internal versus carrier verification; browser versus telephone consent; protected/DNC checks; timezone/overnight hours; dated/recurring restrictions; actual frequency caps; explicit account input; verification audit evidence; Verified Contacts enrollment; persisted disabled controls; idempotent queue preparation; signed tool callbacks and duplicate suppression; browser SMS rejection; completion without fabricated disposition; explicit callback linkage; co-borrower identity binding; and reference-record exclusion without history deletion.

Full-suite failures include old simulated browser contracts, synthetic/default context, missing frozen prompt/source files, seeded escalation assumptions, environment-only toggles, fake SMS delivery and fake outbox redelivery expectations. Those conflicts were inspected as categories, not all fixed. Durable scheduling, post-call processing, dashboard summary, teardown/isolation and provider-boundary failures may also be real regressions and remain untriaged. `docs/REGRESSION_FAILURE_INVENTORY.md` contains names, but its earlier generation duplicates the summary list; use the raw log or deduplicate for an exact 50-name list. Never skip a meaningful security/behavior test merely to get green.

Browser evidence: all eleven pages viewed; OFF survives reload; empty actual-input forms; separate disposable account → verification → reload → enrollment → queue → eligibility flow; follow-up and human resolution persisted; verification evidence visible in Activity. This is UI/database end-to-end evidence for those operator actions only. No microphone/assistant audio, live PSTN/SMS, real payment link or external servicing acknowledgement was verified. The final reference toggle was not successfully clicked. Read-only Vapi retrieval, ngrok health and public management rejection establish only those specific integration/network facts.

## 6. Current workflow-by-workflow status

“Tested successfully” below means specific automated behavior passed, not the entire feature accepted. “Verified end-to-end” is confined to the stated UI/database path. No broad external production verification is implied.

| Workflow | Classification | Evidence and remaining limit |
| --- | --- | --- |
| Overview/dashboard | Tested successfully | Live new operations summary and Chrome show truthful zero operational work; inherited dashboard failure remains |
| Accounts and loans | Verified end-to-end | Disposable UI create/reload and database/API validation; source-system import/update integration absent |
| Contact management | Verified end-to-end | Add/edit/primary UI and persistence; atomic primary changes tested; broader co-borrower lifecycle incomplete |
| Internal contact verification | Verified end-to-end | Explicit actor/evidence persisted after reload; consent not granted; no genuine operational contact currently confirmed |
| Campaigns | Partially implemented | Configuration/lifecycle/archive UI works; lifecycle acceptance and legacy failures remain |
| Campaign membership | Tested successfully | DPD/verification/ownership/new enrollment coverage; reactivation selection is the candidate bounded defect, not yet fixed at initial checkpoint |
| Campaign queue/prioritization | Partially implemented | Idempotent preparation, persisted queue, reference exclusion; production risk-source/tie/capacity semantics incomplete |
| Pre-dial eligibility / twelve categories | Tested successfully | Fourteen check results, focused gate tests and channel UI; narrower state rules/consent ambiguity and legacy context parity remain |
| Browser voice testing | Implemented but not verified | SDK/start/end/session/tool boundaries implemented; genuine two-way audio not exercised |
| Vapi integration | Partially implemented | Canonical GET succeeded; signed webhook tests pass; actual per-call tool registration/provider conversation unverified |
| Transcripts/conversation persistence | Tested successfully | Snapshot/idempotent completion/provider report code and tests; no genuine provider transcript observed |
| Conversation outcomes | Partially implemented | Actual disposition/summary/outcome/local outbox contract; no invented RPC; real provider-derived outcome unverified |
| Scheduling/callbacks | Verified end-to-end | Disposable UI schedule and persisted instant; explicit callback-completion test; legacy poller/reschedule paths incomplete |
| Automatic retries | Partially implemented | Durable claim/lease and guarded paths exist; real retry/fallback/concurrency not accepted; full-suite failures |
| Human escalation | Verified end-to-end | Local UI case creation/assignment/resolution reload; live transfer not implemented/proved |
| DNC/compliance | Tested successfully | Scope/protected gate tests, browser compliance persistence/stop boundary; external DNC feeds/policy unresolved |
| Servicing write-back | Blocked by an external dependency | Local outbox implemented; actual destination/API/auth/ack contract and worker absent |
| SMS | Partially implemented | Disabled boundary and no-send behavior covered; legacy mock failures remain; no real delivery performed |
| Operational settings | Verified end-to-end | Browser switch OFF/reload/backend enforcement observed; telephone/SMS ceilings disabled |
| Integration health | Partially implemented | Readiness and explicit read-only checks exist; Vapi GET observed; persistent monitoring/worker not complete |
| Audit logs | Verified end-to-end | Verification/action evidence visible after reload; imported history preserved; retention/redaction acceptance incomplete |
| Timezones | Tested successfully | IANA/offset validation, local clocks, overnight/dated restriction cases; broader DST/state-policy matrix pending |
| Navigation/UI/UX | Partially implemented | Eleven pages viewed, major consolidation complete, forms fixed; final reference-toggle interaction and wider acceptance pending |

Gate mapping: C1 campaign DPD; C2a hard/protected exclusions; C2b loss mitigation; C2c dispute; C3 account/number DNC; C4 channel contact readiness; C5 applicable telephone consent; C6 IANA timezone; C7 borrower-local calling hours; C8 preferred hours; C9 dated/recurring restrictions; C10 cooldown/daily/weekly/cycle limits; C11 future callback; C12 channel capacity. Reference provenance is an additional prerequisite in shared loading, not a silently invented PDF gate.

## 7. Significant problems and corrections, including my mistakes

| Problem/discovery | Action | Actual disposition |
| --- | --- | --- |
| Reading-only interpretation delayed execution | Followed user's correction and began implementation | Resolved process direction |
| Missing runtime config/data in clone | Isolated local bootstrap; later retrieved authorized Neon config | Runtime now Neon; scratch DBs remain |
| Cwd-dependent env and fallback database | Single root-relative config/client | Fixed in current path |
| Temporary credential edit in example | Moved to ignored `.env`, restored example | Corrected; no secret intended in tracked files |
| Internal verification falsely inferred from hygiene | Separate checks/UI/evidence, reconcile members | Fixed current paths; genuine contacts remain zero |
| Invented default identities/amounts/outcomes | Require actual input, nullable unknowns, provider-derived outcomes | Corrected current UI/API; legacy tests conflict |
| Fake SMS preview or local outbox acknowledgement | Truthful no-send/local state and unavailable delivery | Corrected contract; legacy mock tests still fail |
| Disconnected/duplicate browser panels and controls | Single persisted SDK surface, backend control enforcement | Implemented; actual audio unverified |
| Duplicate webhook/tool/post-call side effects | Event identities, signed tool dedup, transaction/row lock | Focused tests pass; worker concurrency still open |
| Migration runner rewrote business data | Tracked additive runner, no seed/grant/backfill business changes | Replaced; four migrations confirmed |
| Contact/verification dialog behind drawer | Higher dialog overlay | UI correction verified earlier |
| Custom dump corrupted in transfer | Reject archive, verify exact normalized SQL hash | Resolved via SQL; custom never used |
| Imported sample history shown as real operations | Acknowledge error; inspect seed/batch/scenario origin; logical reference scope | Corrected default new surfaces; inherited surfaces need audit |
| Callback completion matched loosely | Explicit callback FK/job link | Current linked path tested; legacy paths pending |
| Primary number changes non-atomic/co-borrower identity mismatch | Transaction/account row lock; resolve selected borrower | Focused coverage; broader lifecycle pending |
| Test fixture credentials inherited live values | Explicit blanks in isolated test config | New tests isolated; full-suite state coupling remains |
| Broad test failures grew after provenance change | Retain logs and report actual red status | Not resolved; no full-green claim |
| Prematurely named “final” documentation | Preserve as historical artifacts; current checkpoint explicitly temporary | No new final handoff generated here |
| Browser debugger/native interaction failure | Use available native inspection and API evidence, disclose unclicked reference toggle | Verification gap remains |

## 8. Exact repository/runtime checkpoint before the one selected task

Branch `main`; HEAD `aecc5b4`; no new commits, PRs or deployment. All implementation changes remain uncommitted. Current runtime: Bun 1.4.2, local PostgreSQL 16.14; source dump PostgreSQL 17.10. Dependencies installed with frozen lockfile. Runtime `.env` ignored; `.env.test` is a changed tracked file with only disposable configuration. `.cache` is ignored and contains private imports/backups and test evidence. No saved canonical prompt/persona update, actual PSTN call or SMS has been performed.

Observed listeners: runtime backend 3000 PID 33372; runtime UI 5173 PID 760; isolated test backend 3001 PID 10832; isolated UI 5174 PID 29720; ngrok inspection 4040 PID 8516; local PostgreSQL 5432 PID 10076. These are observation-time PIDs, not persistent identifiers. Runtime UI/API and Neon read-only queries succeeded. Do not restart/kill unrelated user services. Both isolated servers were still listening at this observation.

Browser Testing persisted ON; telephone, SMS and automatic-dispatch deployment ceilings OFF. Provider configuration exists, but credentials alone do not establish healthy integration. Neon and Vapi are configured; no external servicing destination contract is implemented. Management endpoints stay loopback-only; provider callbacks have their own authentication/signature boundaries.

Tracked changed files: `.env.example` (line-ending status; no semantic secret change), `.env.test`, `.gitignore`, `README.md`, `package.json`; backend `config.ts`, `db/client.ts`, `db/run-migration.ts`, `db/schema.ts`, `db/seed.ts`, `domain/disposition/PostCallProcessor.ts`, `domain/eligibility/PreDialChecks.ts`, `PreDialGate.ts`, `domain/settings/OperationalSettingsService.ts`, `index.ts`, `jobs/DurableJobScheduler.ts`, `jobs/index.ts`, `providers/twilio/TwilioSmsService.ts`, `providers/vapi/VapiClient.ts`, `utils/security.ts`; frontend `index.html`, `src/App.tsx`, `src/index.css`, `vite.config.ts`.

Untracked implementation files: backend scripts `bootstrap-local.ts`, `import-history.ts`, `inspect-data.ts`, `inspect-import.ts`, `inspect-provenance.ts`, `inspect-provider.ts`; four SQL migrations; `domain/accounts/RecordProvenance.ts`; `domain/eligibility/EvaluationService.ts`; `providers/vapi/BrowserTools.ts`; `routes/browser.ts`, `routes/operations.ts`; new workflow/browser-channel tests; frontend `OperationsConsole.tsx`, `operations.css`; verifier `scripts/verify-database-export.py`. Untracked prior documentation: `FINAL_IMPLEMENTATION_AND_HANDOFF.md`, `NEXT_AGENT_EXECUTION_PROMPT.md`, `OLD_DEVICE_DATABASE_EXPORT_PROMPT.md`, `REGRESSION_FAILURE_INVENTORY.md`. This checkpoint is an additional documentation file. Untracked means not yet committed, not disposable or unnecessary.

## 9. Remaining queue and external dependencies

1. Bounded membership-reactivation ownership/verification defect: inspect and fix selected-contact fallback with meaningful regression tests. Selection is not yet implemented at this initial record; section 10 will record the single task actually completed.
2. Triage all 50 full-suite failures; distinguish retired contracts/missing supplied assets/test isolation from real regressions. Fix actual scheduling/post-call/dashboard/provider issues without weakening controls.
3. Audit remaining operational/reference-scope parity, especially inherited dashboard/portfolio/diagnostic/member/reactivation paths; preserve source history.
4. Finish callback legacy-link/reschedule/cancellation polling behavior and parallel dispatch reservation/retry/fallback idempotency.
5. With a genuine operator-confirmed contact, verify real microphone/speakers, canonical assistant, per-call tools, stop behavior, transcript/summary/outcome and reopen persistence. No fake contact or generated account may be promoted merely to test.
6. Implement external servicing adapter/worker using actual endpoint/auth/schema/idempotency/acknowledgement contract.
7. Resolve narrower state policy/consent ambiguity, external suppression evidence, recording/retention and priority provenance before production calling acceptance.
8. Broaden co-borrower lifecycle and UI acceptance; pagination/component extraction/bundle splitting follow functional correctness.

No additional database dump or Neon credential is needed for the bounded task. Genuine contact ownership cannot be decided from sample data or credentials. External servicing endpoint/API/auth/ack contract is still required. Real PSTN/SMS testing requires explicit authorization and an approved genuine destination; it is outside this checkpoint task. Missing frozen prompt files must not be fabricated or used as a reason to modify the saved assistant.

## 10. Single bounded task and exact stop record

Historical record was saved before implementation. The selected task is now complete: **campaign membership contact integrity across enrollment, reactivation and PATCH**. It was selected because storing a foreign, inactive or unverified number undermines the explicit verification and ownership model even when another number on the account is verified. Estimated scope was two API paths, a shared validator and isolated regression coverage; no frontend redesign, schema migration or provider action was necessary.

### Actual implementation

- Added `apps/backend/src/domain/campaigns/MembershipContact.ts`: one resolver checks reference origin, campaign DPD and the exact active account-owned number. Verified Contacts additionally requires that exact number to be internally verified. An explicit invalid selection returns 422; it never silently selects another person. Without an explicit selection, retain an eligible historical number; otherwise choose an eligible primary, then deterministic eligible secondary. If none exists, reject.
- Reworked POST `/api/v1/campaigns/:id/members` in `apps/backend/src/index.ts`: new enrollment and reactivation persist the same resolved contact, including replacing an invalid old choice. Validate UUIDs, deduplicate/sort batch account IDs, lock accounts and contact rows, and transact the entire batch with its audits. A later invalid account rolls back earlier rows/audits. Concurrent duplicate enrollment is serialized and creates one member/audit.
- Reworked PATCH `/api/v1/campaigns/:id/members/:memberId`: allow only active/paused/removed/completed; enforce the same origin/DPD/contact checks on activation or explicit number selection; permit pausing historical reference membership without activating it. Transactionally lock/read current state and save the member plus actual old/new selected-number audit. No consent or verification is granted.
- Added `apps/backend/tests/integration/membership-contact-integrity.test.ts`: 11 real disposable-PostgreSQL integration tests covering new verified-secondary selection, invalid old unverified/foreign/inactive choices, explicit-choice rejection on both routes, PATCH activation, revoked verification, reference activation, invalid status, atomic bulk rollback and concurrent duplicate enrollment.
- Updated `package.json` so `test:workflows` includes this file. Existing UI requests and response shapes remain compatible; no frontend change or new integration was needed.

Database components affected by code: existing `loans`/`phone_numbers` read/locking, `campaign_members` and `campaign_membership_audit` atomic writes. **No migration, new table/column, Neon business-data correction or provider configuration change was made in this task.** Test fixtures were created and cleaned only in the disposable database. The inherited full suite can still leave its own fixtures/residue when setup/cleanup fails; that was not repaired as a second task.

### Exact verification

| Command/evidence | Actual result | Meaning |
| --- | --- | --- |
| `bun --env-file=.env.test test apps/backend/tests/integration/membership-contact-integrity.test.ts` | 11 pass, 0 fail, 38 assertions | Selected task API-to-PostgreSQL and concurrency/rollback coverage |
| `bun run test:workflows` | **60 pass, 0 fail, 164 assertions, five files** | All previously passing 49 focused checks plus 11 new checks pass together |
| `bun run test` | **215 pass, 47 fail, 262 tests across 23 files; 859 assertions** | Full suite remains red; raw evidence `.cache/checkpoint-full-tests.log` |
| Failure-name comparison with previous 217/50 run | All current 47 names existed among previous 50; no new failure names observed | Does not prove three old failures fixed: fewer legacy tests executed |
| `bun run build` | Passed contracts/backend and frontend TypeScript/Vite build | Existing large JS bundle warning remains; not proof of real audio/provider delivery |
| `git diff --check` | Exit 0, no whitespace errors | Line-ending notices remain on existing files |
| Runtime health/UI after tests | HTTP 200 / HTTP 200 | Both existing services still answer |
| Runtime new summary after tests | 0 operational accounts, 35 reference accounts, 0 contacts/verified contacts/members, 1 active campaign configuration | Isolated tests did not populate operational Neon data |

The lower full-suite test count is material. Phase 4 setup failed while deleting a callback referenced by `scheduled_jobs_callback_id_fkey`; migration 004 introduced that relationship earlier. Its legacy cleanup order was not updated and prevented tests from executing. Three previously failing named Phase 4 tests are absent from this run, not established fixed. Other existing phase setup/teardown failures also remain. Consequently 47 versus 50 is **not** a regression-completion claim. The selected task introduced no newly observed failure name, but the incomplete suite cannot prove absence of all regressions.

Evidence files: `.cache/checkpoint-membership-tests.log`, `checkpoint-workflows.log`, `checkpoint-full-tests.log`, `checkpoint-regression-comparison.json`, `checkpoint-build.log`. The comparison JSON originally labels missing failures as `resolvedFailureNames`; that field means only absent from this run, and must not be treated as fixed. Raw full logs contain a legacy test's local connection-string print; do not publish logs without redaction.

### Updated feature status

The section 6 workflow matrix remains the status of all other workflows. Campaign membership is now **Tested successfully** for new enrollment, reactivation and PATCH contact selection, reference exclusion, atomic member/audit persistence, bulk rollback and duplicate concurrency. It is not a verified real-provider dispatch workflow. Campaign/queue lifecycle, real audio, external servicing and broader inherited failures remain incomplete. No new UI/browser interaction or external integration was performed for this bounded API task.

### Next continuation order

1. Repair and isolate inherited fixture setup/cleanup in the disposable database, including job-before-callback dependency order from migration 004; then establish a meaningful complete-suite baseline. Do not delete runtime history or weaken constraints to fix test cleanup.
2. Triage the earlier 50/current 47 failure names against actual contracts. Fix real scheduling/post-call/dashboard/provider defects and replace retired assertions with documented coverage. Missing prompt assets are not permission to invent source content.
3. Audit legacy reference-scope parity, remaining callback polling/rescheduling/cancellation and parallel dispatch capacity/retry behavior. Membership selection fixed here must remain centralized.
4. Verify real browser audio/tools/persistence only with a genuine internally confirmed contact. All 35 imported accounts remain reference-only.
5. Build external servicing adapter/worker against the actual destination contract; resolve production policy/source-data requirements before production dispatch.
6. Finish broader co-borrower/UI acceptance, then pagination/components/bundle work.

No further user input or credential was needed for the completed task. Future blockers remain genuine contact evidence for actual audio acceptance, external servicing endpoint/auth/ack contract and authoritative policy decisions. Keep saved canonical prompt/persona unchanged; keep PSTN/SMS ceilings disabled absent explicit authorization.

### Exact stop

Implementation stopped after membership-integrity changes, 11/60-test focused acceptance, full-suite comparison, production build, whitespace check and runtime HTTP/summary verification. Only this checkpoint record was updated after verification. No second implementation task was started; no new final handoff documents were generated; no commit, push or deployment was made. Existing runtime/test servers, ngrok and PostgreSQL were left running. All modifications remain uncommitted on `main` at `aecc5b4`. Resume from this file and the current working tree rather than resetting or repeating the initial investigation.


Checkpoint record updated: 2026-11-25 18:08:51 IST.

## 11. Exact remaining failure names in the checkpoint full run

These are 47 unique reported failures. Setup failures mean some additional legacy tests did not execute. Durations and duplicate summary lines are removed; names alone do not classify a failure as obsolete.

- Campaign-Driven Voice Interaction & Pre-Dial Gating Test Suite > 1. Campaign and Member Validation > 1.1: Rejects web-qa-session when loanId does not belong to specified campaignId
- Campaign-Driven Voice Interaction & Pre-Dial Gating Test Suite > 1. Campaign and Member Validation > 1.2: Rejects arbitrary non-existent loanId with 404
- Campaign-Driven Voice Interaction & Pre-Dial Gating Test Suite > 2. Dynamic Browser QA Context Injection > 2.1: Resolves and establishes real borrower context for selected campaign member
- Campaign-Driven Voice Interaction & Pre-Dial Gating Test Suite > 2. Dynamic Browser QA Context Injection > 2.2: Reports fresh pre-dial gate failure when selected member is blocked
- Campaign-Driven Voice Interaction & Pre-Dial Gating Test Suite > 3. QA Storage Isolation & No Operational Mutation > 3.1: Records session completion in qaSimulationRuns and stateChangeLog with zero callAttempts inserted
- Part 4: Comprehensive End-to-End Workflow Verification > 6. Durable Scheduling: persists future operator job, re-evaluates gate at due time, blocks if conditions changed
- Part 4: Comprehensive End-to-End Workflow Verification > 7. PostCallProcessor: idempotently processes webhook, records outbox write-back without fake defaults
- EscalationContactService & Operator Dynamic Phone-Exclusion Safeguard > lists configured escalation contacts
- EscalationContactService & Operator Dynamic Phone-Exclusion Safeguard > dynamic recipient selection excludes contact matching borrower phone
- EscalationContactService & Operator Dynamic Phone-Exclusion Safeguard > REST API endpoints for escalation contacts CRUD
- Operational Sidebar Controls & QA Execution Boundary Suite > 4. QA Tool Execution Boundary (Zero Operational Table Rows) > 4.1: get_borrower_context returns borrower context without creating callAttempts rows
- Operational Sidebar Controls & QA Execution Boundary Suite > 4. QA Tool Execution Boundary (Zero Operational Table Rows) > 4.2: verify_identity checks verification in QA mode without mutating callAttempts
- Operational Sidebar Controls & QA Execution Boundary Suite > 4. QA Tool Execution Boundary (Zero Operational Table Rows) > 4.3: send_payment_link safely fails closed with 0 smsMessages rows
- Operational Sidebar Controls & QA Execution Boundary Suite > 4. QA Tool Execution Boundary (Zero Operational Table Rows) > 4.4: schedule_callback simulates QA callback with 0 rows in callbacks and scheduledJobs
- Operational Sidebar Controls & QA Execution Boundary Suite > 4. QA Tool Execution Boundary (Zero Operational Table Rows) > 4.5: transfer_to_agent simulates QA escalation with 0 rows in humanEscalations
- Operational Sidebar Controls & QA Execution Boundary Suite > 4. QA Tool Execution Boundary (Zero Operational Table Rows) > 4.6: flag_compliance_event logs to stateChangeLog with 0 rows in complianceEvents or dncRecords
- Operational Sidebar Controls & QA Execution Boundary Suite > 4. QA Tool Execution Boundary (Zero Operational Table Rows) > 4.7: log_disposition logs QA outcome without servicingOutbox rows or PostCallProcessor
- Overview Tab Metrics & Verified Destination Registry Suite > 1. Dashboard Summary Truthful Metrics > 1.1: GET /api/v1/dashboard/summary returns truthful metrics with correct types and keys
- Overview Tab Clarification & QA Escalation Routing Suite > 2. Supervised QA Escalation Contacts & Alternate-Person Routing Rule > 2.1: QA recipients list contains Agent A and Agent B with strictly masked phone numbers
- Overview Tab Clarification & QA Escalation Routing Suite > 2. Supervised QA Escalation Contacts & Alternate-Person Routing Rule > 2.2: Alternate-person rule assigns Agent B when Agent A is acting as borrower
- Overview Tab Clarification & QA Escalation Routing Suite > 2. Supervised QA Escalation Contacts & Alternate-Person Routing Rule > 2.3: POST /api/v1/qa/escalation-recipients/active-borrower toggles role and re-routes to Agent A
- Overview Tab Clarification & QA Escalation Routing Suite > 2. Supervised QA Escalation Contacts & Alternate-Person Routing Rule > 2.5: GET /api/v1/qa/escalation-recipients returns current recipients and active routing
- Overview Tab Clarification & QA Escalation Routing Suite > 5. Frozen Assets Byte-for-Byte Integrity > 5.1: docs/VAPI_SYSTEM_PROMPT.md matches frozen SHA-256
- Overview Tab Clarification & QA Escalation Routing Suite > 5. Frozen Assets Byte-for-Byte Integrity > 5.2: docs/scripts/sync-vapi-prompt.ts matches frozen SHA-256
- Phase 2: Visible Operations Console, Campaigns, Contacts, and QA Scenario Management > (unnamed)
- Phase 3: Operational Workflow Foundation, Integration Readiness & Safety Hardening > Part B: Scheduling, Callbacks, Webhooks & Outbox Workflows > B1.3: Scenario callback fixture is held and never dispatched by poller
- Phase 3: Operational Workflow Foundation, Integration Readiness & Safety Hardening > Part B: Scheduling, Callbacks, Webhooks & Outbox Workflows > B1.4: Due job remains dispatch-blocked under Phase 3 safety guardrail
- Phase 3: Operational Workflow Foundation, Integration Readiness & Safety Hardening > Part B: Scheduling, Callbacks, Webhooks & Outbox Workflows > B4.1: Servicing outbox retry endpoint performs bounded idempotent redelivery
- Phase 4: End-to-End QA Simulation, Reliability & Local API Safety > (unnamed)
- Phase 5: Provider Integration Readiness, Security Validation & Supervised-QA Preparation > Part B: Provider Integration Readiness & Webhook Rehearsal > B3: Fail-closed provider dispatch: VapiClient and TwilioSmsService enforce lock
- Phase 5: Provider Integration Readiness, Security Validation & Supervised-QA Preparation > (unnamed)
- Phase 6: Supervised Voice-Agent QA Readiness and Single-Call Safety Gate > Workstream B & C: Supervised QA Readiness Endpoint & Fail-Closed Gate > C1.1: POST /api/v1/integrations/supervised-qa-readiness returns full audit facets
- Phase 7: Controlled Supervised Voice QA Final Readiness and Single-Call Safety Gate > 2.4-2.6 Truthful Preflight & Carrier Route Check > returns READY_WITH_BLOCKERS and truthful 8-facet breakdown
- Phase 8: Final Product Consolidation, Browser Voice QA, SMS Kill-Switch & Gates > 1. Twilio SMS Hard-Disable Kill-Switch (TWILIO_SMS_MODE=disable) > 1.6: When TWILIO_SMS_MODE=enable (mock context), existing validated path functions
- Phase 8: Final Product Consolidation, Browser Voice QA, SMS Kill-Switch & Gates > 2. Owner-Attested Verified PSTN Destination Gate (VERIFIED_CALL_DESTINATIONS_E164) > 2.3: POST /api/v1/campaigns/:id/launch-call blocks unverified destinations with DESTINATION_NOT_IN_VERIFIED_ALLOWLIST
- Phase 8: Final Product Consolidation, Browser Voice QA, SMS Kill-Switch & Gates > 3. Browser Web Voice QA Gate (@vapi-ai/web) > 3.2: POST /api/v1/integrations/web-qa-session fails closed with 423 when VAPI_WEB_QA_MODE=disable
- Phase 8: Final Product Consolidation, Browser Voice QA, SMS Kill-Switch & Gates > 3. Browser Web Voice QA Gate (@vapi-ai/web) > 3.3: POST /api/v1/integrations/web-qa-session fails closed if VAPI_PUBLIC_KEY is missing
- Phase 8: Final Product Consolidation, Browser Voice QA, SMS Kill-Switch & Gates > 3. Browser Web Voice QA Gate (@vapi-ai/web) > 3.4: When enabled with public key, returns single canonical assistant ID and synthetic session context
- Phase 8: Final Product Consolidation, Browser Voice QA, SMS Kill-Switch & Gates > 5. Frozen Assets Byte-for-Byte Integrity > 5.1: docs/VAPI_SYSTEM_PROMPT.md SHA-256 matches frozen baseline
- Phase 8: Final Product Consolidation, Browser Voice QA, SMS Kill-Switch & Gates > 5. Frozen Assets Byte-for-Byte Integrity > 5.2: docs/scripts/sync-vapi-prompt.ts SHA-256 matches frozen baseline
- Stakeholder Console & Network Boundary Security Suite > 3. Single Canonical Assistant Architecture > 3.2: web-qa-session delivers canonical assistant ID and synthetic session context
- Phase 1 Verification: Test Isolation and Test SMS Robustness > 2. Test SMS: Dry-run dispatch succeeds without UUID syntax error
- Phase 1 Verification: Test Isolation and Test SMS Robustness > 3. Test SMS: Rejects non-allowlisted destination with safety interlock
- Phase 1 Verification: Test Isolation and Test SMS Robustness > 4. Test SMS: Rejects invalid UUID loanId with INVALID_LOAN_ID
- Phase 1 Verification: Test Isolation and Test SMS Robustness > 5. Test SMS: Rejects non-existent valid UUID loanId with LOAN_NOT_FOUND
- Phase 1 Verification: Test Isolation and Test SMS Robustness > 6. Test SMS: Handles mocked Twilio provider error cleanly without crash
- Phase 1 Verification: Test Isolation and Test SMS Robustness > 7. Test SMS: dryRun: true strictly never invokes Twilio REST API
