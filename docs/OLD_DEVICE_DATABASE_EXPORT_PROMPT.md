# Export the existing mortgage servicing database without changing it

The project has moved to another laptop. The destination Neon endpoint is `ep-tiny-hat-b3ly3e37`, database `neondb`. It was inspected and had no public tables or project records before the new application schema was initialized. We need the real historical records from this laptop if they exist here.

Find the existing `out-intern-delinquency-proj2` checkout and read its actual runtime database configuration. Do not guess the source database and do not expose credentials. Inspect the connected database read-only before doing anything else.

Export the complete existing project database to local files using PostgreSQL `pg_dump` from a consistent snapshot. Produce both a restorable custom-format dump and a plain SQL dump, including schema and data, without ownership or ACL commands. Do not omit loans, borrowers, phone numbers, contact-verification evidence/history, campaigns and memberships, conversations, transcripts, actual provider attempts, consent, DNC, restrictions, callbacks, jobs, escalations, servicing payloads, audit records, or migration history. Preserve identifiers, timestamps, relationships, and historical status values exactly.

Create a companion manifest containing the source host and database name (no password), PostgreSQL version, export time, table list and exact row counts, campaign names/counts, counts of `is_verified=true` contacts separately from carrier hygiene, and SHA-256 checksums of both exports. Inspect any missing verification columns rather than inventing values. Identify whether any rows were seeded or simulated without deleting or reclassifying them.

Do not run migrations, seed scripts, reconciliation scripts, tests that write to this database, updates, deletes, restores, or provider actions. Do not mark contacts verified or grant consent. Do not modify any Vapi assistant. Do not call or send SMS.

Save exports in a clearly named local export directory. Database exports contain private borrower data; return the actual files through the private project transfer workflow, not a truncated chat rendering. Do not include `.env`, API keys, passwords, connection strings containing credentials, or unrelated browser/account secrets. If operational tables themselves contain tokens or credentials, identify that fact in the manifest and preserve the original export privately; do not paste those rows in chat.

Return the two dump files, manifest, export commands with secrets redacted, and verification results. If the expected data is not in the configured database, report exactly which targets you inspected and what was found. Do not create substitute data.
