# Mandatory two-laptop Git workflow

## Repository and ownership

This root is the full project: `out-intern-delinquency-proj2`.
Shared repository: `https://github.com/HR1937/delinquency_v1.git`.
Shared branch: `main`, unless inspection establishes a deliberate alternative.
Laptop 1 uses GitHub account HR1937; laptop 2 uses collaborator DHRUV-PATEL1937.
GitHub is the central source of truth after the initial laptop-2 publication.
The initial setup explicitly authorizes publishing laptop 2's current files, after preserving the old remote reference. This is a one-time replacement authorization, not permission for routine history replacement.

## Before EVERY coding session — synchronize BEFORE editing files

1. Identify the repository root. Inspect `git status --short --branch`, current branch, remotes, recent commits, and existing stashes. Never assume synchronization.
2. Fetch `origin` and compare local HEAD with its upstream, including incoming/outgoing commits and changed files.
3. Preserve unrelated local work before integrating anything. If needed, save a named stash including untracked files, or make a clearly identified local preservation commit/backup reference. Do not include ignored secrets or delete a preservation reference. Record what was saved. Do not silently commit unrelated work as part of the requested task.
4. Synchronize the current branch with origin. Prefer `git merge --ff-only origin/main` when only behind. If local commits and remote commits diverge, inspect both sides and prefer a normal rebase/merge that preserves both sets of non-conflicting changes. Rebase only unpublished local commits, not shared published history.
5. Reapply preserved local changes, resolving conflicts by the policy below. Confirm no local work was lost; keep a stash until successful restoration is verified.
6. Do not begin implementation until synchronization is complete. Do not change branches or rewrite history without checking the existing work and branch purpose first.

## Conflict resolution — the ACTIVE LAPTOP'S LOCAL VERSION WINS conflicts

The currently active laptop's local project takes precedence over incoming GitHub changes in conflicting hunks. This applies equally on both laptops.

- Preserve non-conflicting incoming changes. Never blindly replace every file or discard unrelated changes.
- Preserve the pre-synchronization local state so the actual local version can be identified during conflict resolution.
- Inspect conflict hunks and combine changes where possible. Use the active laptop's original content for genuinely conflicting hunks. Whole-file replacement is only appropriate if inspection shows that is necessary and preserves unrelated content.
- Do not guess the meaning of ours/theirs: during a merge, ours is the current branch; during a rebase, ours is the incoming/base side and theirs is the replayed local commit. Never blindly use `-X ours`, `checkout --ours`, or `checkout --theirs` to implement this policy.
- Do not use destructive resets/cleans to bypass inspection. Never discard stashes or backup references silently.
- If ambiguous or substantial work could be destroyed, stop and ask the user with the concrete conflict and preservation options.

## After EVERY coding task — commit, synchronize, push, verify

1. Run relevant tests/checks. Report actual failures; do not claim a green suite without evidence. Current known regression failures are documented in project progress notes.
2. Inspect `git diff`, staged diff, untracked files, and ignore rules. Confirm changes are intended and no credentials, environment files or data exports are included.
3. Stage intended changes and make a meaningful commit. Preserve unrelated changes separately without discarding them.
4. Fetch origin AGAIN immediately before push. Inspect any new incoming commits and synchronize them, preserving both sides and resolving conflicts by the active-laptop policy. Re-run relevant checks if integration affects tested code.
5. Push normally to the intended origin branch. If rejected due to new remote commits, fetch/inspect/integrate and retry; never overwrite unseen work.
6. Verify push success by comparing local HEAD with the remote branch (`git ls-remote` or fetch + revision comparison) and inspect final working-tree status. Report branch, commit, push result and any remaining local changes.

## Non-negotiable rules

- Never assume local is synchronized; never edit first and synchronize later.
- Never silently discard work from either laptop.
- Never use `git push --force` for routine synchronization.
- Use `--force-with-lease` ONLY for a deliberate replacement explicitly authorized by the user. Preserve the remote branch on a NEW backup reference first; never overwrite/delete that backup. Inspect the latest fetched remote commit and use an explicit expected SHA lease.
- If authentication or collaborator access fails, report the exact failure and how to resolve it. Never claim a failed/skipped push succeeded.
- Never commit `.env`, `.env.test`, API keys, passwords, private credentials, local databases, or dumps. Commit only placeholder templates such as `.env.example` and `.env.test.example`. Keep existing local environment files intact.
- Before running tests, verify `.env.test` targets an explicitly disposable local database. Never run test cleanup/seeds/reset against the shared Neon database.
- Neither Git synchronization nor a routine code task authorizes paid calls or SMS. Keep provider credentials out of logs and Git output.
- The separate frontend-only repository `DHRUV-PATEL1937/CompFront` is a deployment mirror, not the full project's origin. Do not change this root's origin to CompFront. If a task requires publishing that frontend, inspect/synchronize its own checkout separately and avoid including backend files or secrets.

## Vapi prompt updates

Use the prompt-only PATCH procedure that successfully persisted the full prompt: read the configured assistant, preserve every non-prompt setting (especially the operator-selected transcriber), patch only model.messages with the complete intended system message, then GET again and verify exact content length and SHA-256. Repeat the read after a delay to detect reversion. Record the assistant/version and hash without credentials. Do not replace an assistant with a blank dashboard template, and do not claim dashboard verification when only the API was inspected. If a dashboard draft is open, check that it is not publishing stale content. Never place calls or send SMS merely to verify a prompt update.
