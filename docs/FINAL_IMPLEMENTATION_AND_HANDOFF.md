# Implementation and handoff

## Record provenance decision (latest correction)

The import preserved data; it did not establish genuine borrower identity or authorize adopting historical behavior. Read-only inspection confirmed 30 seeded accounts and five generated batch scenarios (`account_dnc`, `clean_eligible`, `cooldown_active`, `no_consent`, `v1_restriction`). Thus all 35 are reference accounts. `is_seeded=false` alone is insufficient evidence.

`domain/accounts/RecordProvenance.ts` centralizes the rule using the original seeded/batch/scenario markers. No imported rows were deleted or rewritten for this separation. Default account lists, campaign member counts/queues and account-linked operational lists exclude reference records. The operational summary now reports zero current accounts, zero waiting members, zero due follow-ups and zero open human cases; 35 reference accounts remain separately recoverable. Accounts & Contacts provides a read-only reference-history view; list APIs accept `scope=reference`. Activity remains a historical audit trail.

Queue preparation skips reference accounts. Current shared dispatch evaluation, enrollment, scheduling and SMS provider boundaries reject them. Internal verification does not change provenance. Genuine operator-entered records must be supplied with actual servicing/contact information; do not relabel samples or manufacture replacements to populate the UI. Historical memberships, callbacks and browser session remain source evidence, not live operational work or proof of successful calling.

Focused regression: 49 pass, zero fail, 126 assertions. Full suite: 217 pass, 50 fail, 267 tests; remaining failures require triage and include changed reference-scope behavior. Production build passes with the existing bundle-size warning. Native Chrome inspection confirmed zero operational members/follow-ups/cases. Browser automation attachment was unavailable during the final reference-toggle check, so the toggle itself was build-checked but not successfully clicked in that final UI pass. Live API confirmed zero operational accounts and 35 reference records.


Updated 25 November 2026. The console runs locally, historical data has been imported into Neon, and core operator workflows have been exercised. This document does not claim that every requirement or external integration is complete.

## Product and source authority

The console connects early delinquency borrower accounts, contact ownership and consent, campaign membership, contact eligibility, conversations, outcomes, follow-ups, human review, compliance, and servicing write-back. Operators must understand what happened, what is due, why work is blocked, and what was actually delivered.

Sources read completely: all 14 pages of `docs/original-spec.pdf` and all 20 sections of the supplied Full Project Ownership prompt. The user confirmed that the PDF has the same content as the Word requirements specification. The specification governs source business requirements; the execution prompt adds product corrections and restrictions. Actual code/database observations govern implementation status. Previous completion reports are not evidence.

Source differences are explicit. The PDF names ElevenLabs; the existing application and execution prompt require the owner-managed Vapi assistant. Vapi is retained. The PDF does not enumerate C1–C12 or define C9/B1; those gate identifiers originate in the implementation. C2 has three subchecks, producing fourteen results across twelve numbered categories. The source supplies prioritization factors, not a roll-rate formula. Mobile-specific consent wording and broader AI-voice consent wording both occur in the PDF; the inherited telephone rule remains mobile-specific and needs authoritative compliance resolution before production dispatch. No legal readiness is asserted.

## Final product structure

These eleven workspaces are the decided navigation. Continuing agents should finish work within this structure rather than reopen navigation design.

| Workspace | Purpose and actions |
| --- | --- |
| Overview | Actual operational totals, due work, human attention, contact integrity, effective channel state. Archived campaign history is excluded from operational member totals. |
| Campaigns | Create, enroll/remove members, pause/resume/complete, prepare persisted queues, inspect recorded prioritization and reconcile contact verification. No mass dial on start. |
| Accounts & Contacts | Create accounts; edit borrower, loan amounts and restrictions; manage multiple numbers; record timezone, consent, verification/revocation and DNC. |
| Contact Eligibility | Campaign/account/contact selection, browser versus telephone checks, actual evidence, expected conditions and failure explanations. |
| Conversations | Real Vapi browser transport, microphone controls, final transcript capture, saved conversation detail, separate telephone-attempt history, contextual SMS history. |
| Follow-ups | Due operator work and borrower callbacks, exact timestamps, recorded timezone, completion/cancellation and opening conversation context. |
| Human Review | Create, assign, update and resolve cases; maintain escalation contacts. |
| Compliance & DNC | Persisted account/number restrictions and compliance events, separate from consent and verification. |
| Servicing Delivery | Exact payload inspection and actual delivery state. Sending remains unavailable without an external adapter. |
| Activity | Consolidated chronological changes, actor, reason, time, filtering and expandable evidence. |
| Settings & Integrations | Operational controls, deployment limitations, configuration readiness and explicit non-dispatching connectivity checks. |

Default QA/simulator controls, duplicate browser panels, duplicate logs and a separate SMS navigation item were removed. Engineering simulation endpoints are restricted to opted-in disposable databases. Their historical records are preserved. Account drawers use a lower overlay layer than contact/verification dialogs.

## Architecture and file map

The existing Bun/Hono/TypeScript/PostgreSQL/Drizzle and React/Vite stack remains. Vapi supplies browser voice; Twilio supplies telephone/SMS capabilities behind safeguards.

| Location | Responsibility |
| --- | --- |
| `apps/frontend/src/OperationsConsole.tsx` | Operator workspaces, forms, drawer, live refresh, SDK lifecycle and persistence. Replaces the previous 9,000-line interface through `App.tsx`. |
| `apps/frontend/src/operations.css` | Responsive layout and styling. |
| `apps/frontend/vite.config.ts` | Loopback API proxy; optional `VITE_BACKEND_TARGET` for isolated verification. |
| `apps/backend/src/index.ts` | Existing CRUD, mounted new routes, provider webhooks and signed browser callback dispatcher. |
| `apps/backend/src/routes/operations.ts` | Live totals, readiness, connection checks, queue preparation, verification reconciliation, eligibility evidence and borrower editing. |
| `apps/backend/src/routes/browser.ts` | Persisted authorization, transcript snapshots, idempotent completion, bound tools and external-action protection. |
| `domain/eligibility/EvaluationService.ts` | Shared current-context loading, number/account suppression, ownership, protected flags, actual attempts and capacity. |
| `domain/eligibility/PreDialChecks.ts` | Deterministic channel checks, actual attempt caps, fail-closed timezone handling, preferred hours and recurring/temporary restrictions. |
| `domain/settings/OperationalSettingsService.ts` | Saved requested controls and effective state under deployment ceilings. |
| `providers/vapi/BrowserTools.ts` | Per-call functions, tool route mapping and session-scoped HMAC signatures. |
| `providers/vapi/VapiClient.ts` | Read-only assistant retrieval and final telephone dispatch guards. |
| `providers/twilio/TwilioSmsService.ts` | Effective SMS control, genuine contact/consent/DNC checks and provider results. Previews no longer create fake delivered messages. |
| `jobs/DurableJobScheduler.ts` | Atomic durable claims, lease recovery, due browser work awaiting an operator, guarded outbound execution. |
| `domain/disposition/PostCallProcessor.ts` | Transactional, row-locked, idempotent outcome processing and local payload persistence. |
| `config.ts`, `db/client.ts` | One cwd-independent configuration source, with separate root `.env.test` for tests. |
| `db/schema.ts`, `db/migrations`, `db/run-migration.ts` | Model and tracked additive migrations. |
| Backend `scripts/inspect-data.ts`, `inspect-provider.ts` | Read-only observations without credentials in output. |
| `scripts/verify-database-export.py` and backend `scripts/inspect-import.ts`, `import-history.ts` | SQL validation, staging comparison, target backup and transactional history import. |

Backend paths in the table are relative to `apps/backend/src` unless otherwise stated.

## Data model and database changes

Loans, borrowers, numbers and campaign memberships remain separate records. Each number has its own ownership verification, confirming person/time/notes, consent, DNC, timezone and primary designation. Membership and state-change audits preserve transitions. Browser sessions remain separate from provider telephone attempts. Callback, scheduled work, human case, compliance and servicing payload records have distinct lifecycles.

Applied migrations:

1. `001_operations_integrity.sql`: optional browser-session reference in servicing outbox, nullable telephone-attempt reference, browser payload uniqueness, acknowledgement/retry metadata, removal of invented default financial and priority amounts.
2. `002_conversation_outcomes.sql`: separate provider summary and structured outcome.
3. `003_conversation_provenance.sql`: existing sessions default to `legacy_unverified`; newly authorized sessions are `live_browser`.
4. `004_callback_links.sql`: explicit callback relationship on scheduled jobs; source historical records are retained.

The migration runner uses a transaction, advisory lock and `operations_schema_migrations`. It no longer inserts escalation numbers, rewrites campaign names, grants/reclassifies consent, backfills memberships or rewrites callback provenance. The former runner performed business-data updates on every invocation. Seed scripts now refuse operational databases. Baseline schema creation is separate from additive migrations.

## Historical import and integrity

Target: Neon `ep-tiny-hat-b3ly3e37-pooler.c-4.ap-southeast-1.aws.neon.tech`, database `neondb`. The supplied `.env` initially targeted a nonexistent local database. The Neon connection was obtained through the authorized signed-in console and saved in ignored `.env`. Neon initially had no public tables.

The old laptop exported PostgreSQL 17.10 data. The received custom dump was corrupt: 183,986 bytes, SHA-256 `bd67aebd3d3ff09e573cab33d45a3f55a63e74097b3d57693a84f122962dcb4c`, versus the manifest's 140,333-byte archive. It was never restored.

The pasted SQL differed only in CRLF line endings. Normalization produced exactly 658,172 bytes and the manifest hash:

`e76e82ca907c2dc42d63105539f28a890f876e5c9a147d5240d85da61bced492`

Every statement and COPY block was validated; 28 tables and 581 rows matched the manifest. The entire dump was restored transactionally into a newly created local staging database, `delinquency_import_20261125`. Only the unsupported PostgreSQL 17 session parameter `SET transaction_timeout = 0` was removed for the local PostgreSQL 16 restore; the verified original remains unchanged. Source and target column types matched. The source's empty `integration_health` table was preserved.

Neon was backed up before the merge. Source rows were inserted in dependency order and compared column by column before commit. All 581 rows were accounted for: 580 inserted; the single conflicting `operational_settings/default` source row preserved in `import_archive.source_conflicts` alongside the current target version. No existing target row was deleted. Three verified-empty setup templates were archived, preserving the imported historical campaign IDs and avoiding duplicate operational campaigns.

Private exports, backup, comparison, restore log and import result are in ignored `.cache/database-import`. Do not commit or publish them. The import script is intentionally restricted to this staging database and target endpoint. Do not rerun it blindly after audited business corrections change historical statuses.

## Preserved source inventory after reconciliation (not operational totals)

| Observation | Actual value |
| --- | ---: |
| Loans / borrowers | 35 / 35 |
| Phone numbers | 36 |
| Internally verified active numbers | **0** |
| Carrier hygiene verified numbers | 35 |
| Preserved memberships | 58 |
| 1–30 DPD campaign | Paused; 19 enrolled |
| 31–59 DPD campaign | Paused; 11 enrolled |
| Verified Contacts | Active; **0 active members**, 20 paused memberships |
| Archived campaigns | 5, including 3 empty setup templates |
| Historical browser sessions | 1, live provider provenance unconfirmed |
| Actual PSTN attempts / SMS records | 0 / 0 |
| Callbacks / scheduled jobs / human cases | 1 / 3 / 1 |
| Eligibility history | 255 |
| DNC / temporary restriction records | 2 / 2 |
| Membership audit rows | 21 |
| State-change rows at final database observation | 114 |

Reconciliation paused the 20 Verified Contacts memberships lacking team verification, preserved every relationship, and inserted 20 membership audits plus 20 state-change snapshots. No number was verified or granted consent. Thirty source loans are known seed records; batch generation also produced records marked `is_seeded=false`, so that flag alone does not prove genuine customer data. `SESS-20261123-DEMO1` is imported history, not proof of this laptop's audio functionality.

## Workflow behavior

Account creation requires entered name, actual loan number, DPD, servicing amounts and an E.164 contact. It generates neither identity nor number. Ordinary defaults only fill mundane form choices; consent and verification stay separate. Unsupported principal/payment amounts remain unrecorded. Creation is transactional. New contacts default unverified; explicit team confirmation requires person and evidence notes and is audited. New consent grants require evidence. Account and number DNC are distinct.

Campaign enrollment checks DPD and selected-number ownership. Verified Contacts requires an internally verified active number, including a secondary number when appropriate. Preparation creates scheduled records and readiness, without dialing. The queue uses recorded priority, elapsed contact history and PTP timing rather than a newly invented risk formula. The inherited unused `PriorityScorer` utility remains, but operational queue code does not call it. Priority provenance and tie behavior need further production validation.

Browser authorization checks saved control, active membership, campaign state, ownership and genuine restrictions. `is_verified=true` satisfies browser contact readiness; HLR/carrier checks, PSTN allowlisting and production calling enablement do not gate browser transport. DNC, protected handling, account restrictions, borrower hours, callbacks, frequency and capacity remain applicable. Telephone consent is not granted by browser testing.

The real `@vapi-ai/web` SDK uses canonical assistant `e990ce6c-c8ef-4148-97e2-a680b465a66d`, retrieved read-only as `Borrower Delinquency`. At inspection its saved configuration had no tools or server URL. The implementation attaches context, session-scoped callback routing and server function tools for the individual call, preserving the saved system messages, voice, first message and persona. This integration still needs a genuine two-way audio test.

Sessions persist before SDK start. Only final transcript events append turns; periodic snapshots retain progress. Completion is idempotent and cannot invent an RPC or payment outcome. Authenticated provider tools/reports supply dispositions, summaries and structured details. Invocation alone is not displayed as success. Signed callbacks bind the session, reject mismatched provider calls, expire after two hours and deduplicate tool-call IDs.

Browser tools read context, evaluate identity, persist local borrower callbacks, create human-review cases, record compliance/suppression and save actual disposition/payloads. SMS/email is rejected. A saved human case is not represented as a telephone transfer. Compliance events stop the session and route appropriate issues to a person. Identity answers are omitted from persisted default tool-invocation arguments.

Due browser work awaits an operator. Operator schedules require an offset-aware ISO instant and IANA timezone. Callback provenance distinguishes browser borrower, provider-call borrower and operator work. Restriction checks honor dates, local hours and recurring days. Telephone execution requires effective settings, deployment authorization, current eligibility, active membership and separately approved destination. It was not tested with a real telephone call.

The outbox preserves exact payloads and distinguishes local storage from external delivery. Retry cannot manufacture acknowledgement. Metadata fields exist, but an external servicing adapter and delivery worker are not implemented. The console leaves transmission unavailable.

## Environment and security

Console: `http://127.0.0.1:5173`; backend: port 3000. The current ngrok agent reported `https://unethereally-plethoric-natalee.ngrok-free.dev` forwarding to this PC's port 3000. The previous pasted address returned 502. `.env` uses this PC's URL for base/callback routing.

Public-tunnel checks: `/health` returned 200; `/api/v1/operations/summary` returned 403. Management remains loopback-only. Browser callbacks use session-scoped HMAC signatures rather than exposing a private Vapi key. Browser Testing is enabled. Telephone, SMS and automatic-dispatch deployment ceilings remain disabled. Test configuration explicitly clears provider credentials rather than inheriting live keys.

No real PSTN call or SMS was placed. No canonical assistant update, prompt synchronization, account password change or cloud access expansion was performed. The user's existing test-destination allowlist edit was preserved.

## Verification evidence

| Check | Environment and observed result |
| --- | --- |
| Production build | Passed contracts/backend build and frontend TypeScript/Vite build. Large-bundle warning remains. |
| Current workflow suite | `bun run test:workflows`: **49 pass, 0 fail**, 126 assertions, separate disposable PostgreSQL. |
| Complete inherited suite | Last full run: **217 pass, 50 fail**, 267 tests run. This is not a green regression baseline. |
| All 11 pages | Chrome operational console: loaded real APIs and inspected layout. |
| Browser control OFF | Start action removed; OFF survived full reload. Current and legacy starts reject disabled sessions in integration tests. |
| Account defaults | Browser form kept identity, number, DPD, financial values and consent unfilled/ungranted. |
| Account → verification → reload | Chrome port 5174 / disposable backend 3001: saved fixture, confirmed separately with evidence, reloaded and observed persistence; consent stayed ungranted. |
| Enrollment → queue → eligibility | Same isolated browser environment: membership/queue persisted, browser checks accepted internal verification, telephone checks rejected missing consent/hygiene. No provider call was started with fixture data. |
| Follow-up and human case | Exact due instant/timezone saved; case created, assigned, resolved; resolution survived reload. |
| Activity | Verification actor and evidence visible after reload. |
| Provider tools | Disposable integration tests: signed callback persisted one callback; retry returned the same result; invalid signature and browser SMS rejected. |
| Import | Exact SQL hash, 28 tables/581 source rows, staging comparison and precommit column verification; target records preserved. |
| Membership reconciliation | Neon: 20 memberships paused, all 58 relationships preserved, zero verification grants. |
| Canonical connectivity | Vapi GET retrieved expected ID/name without modifications. |
| Actual two-way audio | **Not verified.** No genuine contact has internal verification. Microphone input, audible assistant output and real conversation remain untested. |
| External delivery | **Unavailable/unverified.** No implemented/configured servicing adapter and no external acknowledgement. |

The legacy failures include obsolete expectations for synthetic identities, simulated-success browser history, seeded escalation contacts, environment-only browser gating and fake local redelivery. Others reference missing original prompt files or frozen hashes. Some remain untriaged and may expose genuine regressions: do not dismiss all failures as obsolete. Complete failure names are retained in `.cache/provenance-full-tests.log`. Never weaken verification, consent or provider safeguards merely to make them pass.

## Remaining work and limits

1. Obtain real operator confirmation for a genuine contact through the console. Do not infer verification from `.env`, carrier hygiene, historical reports or a number's presence.
2. Exercise actual microphone/speaker audio, per-call Vapi tool registration, real results, persisted transcript/summary/outcome, refresh/reopen and disabling an active session. Those results must be directly observed.
3. Review all 50 full-suite failures against the revised contract, replace retired simulator assertions with appropriate coverage, and fix actual regressions. Do not reconstruct missing frozen source files as though supplied.
4. Implement the external servicing adapter using the actual destination's API, credentials, acknowledgement and idempotency contract.
5. Finish remaining legacy-path hardening: state policy/consent applicability, serialized concurrency reservation, retry/fallback execution, remaining legacy callback polling/rescheduling paths, membership reactivation ownership and broader co-borrower lifecycle coverage.
6. Validate production requirements: narrower state hours, national/known-litigator evidence, recording/retention controls, Reg X treatment and source priority provenance. Current controls do not establish legal readiness.
7. Consider component extraction, account/history pagination beyond current limits and bundle splitting after functional acceptance.

The next-agent execution prompt defines continuation order and acceptance evidence. This handoff preserves the actual incomplete status instead of presenting passing focused tests as complete production verification.
