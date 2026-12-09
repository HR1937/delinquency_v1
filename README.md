# Early-Stage Delinquency Mortgage Operations

Bun/Hono/PostgreSQL backend and React/Vite operator console, with Vapi conversations, telephone/SMS adapters, staff handoff, and servicing outcome records.

## Shared repository and two-laptop workflow

Full project: https://github.com/HR1937/delinquency_v1.git (`main`). Laptop 1 uses HR1937; laptop 2 uses collaborator DHRUV-PATEL1937. Read [AGENTS.md](AGENTS.md) before modifying files. Fetch/synchronize before coding; test, commit, synchronize again, push and verify after each task. The active laptop's local content wins conflicting hunks while non-conflicting incoming work is preserved. Do not routinely force-push or discard local work.

The separate frontend-only deployment repository is https://github.com/DHRUV-PATEL1937/CompFront. It is not the full project's origin.

## Set up a fresh clone

```sh
git clone https://github.com/HR1937/delinquency_v1.git out-intern-delinquency-proj2
cd out-intern-delinquency-proj2
bun install --frozen-lockfile
```

Privately copy the working root `.env` from the other laptop into this project root. Do not commit it or overwrite an existing local `.env`. Alternatively start with `.env.example` and configure real values privately. Runtime uses the shared Neon database; pulling Git does not copy databases and no database restore is needed when using that same connection.

Start the backend in one terminal:

```sh
bun run dev:backend
```

Start the frontend in a second terminal at the same project root:

```sh
bun run dev:frontend
```

Console: http://localhost:5173. API: http://localhost:3000. Hosted frontend: https://deliquency.vercel.app. The owner explicitly requested public PoC console access with no operator login; Vapi/Twilio provider authentication is separate. The HTTPS backend URL is supplied by the active laptop's ngrok tunnel. Configure ngrok credentials locally, verify the current public URL and avoid running two competing tunnels for the same reserved domain. Backend/provider secrets stay on the backend and must not enter frontend bundles.

## Database and test configuration

Keep the existing ignored `.env`. Apply additive migrations only after inspecting the target connection (`bun run db:migrate`). Never seed/reset the shared runtime database, force schema pushes, or restore with `--clean` without a specific authorized task. The old 35 imported loans retain seeded/generated reference provenance; they are not genuine operational mortgages. The unified prototype workspace uses separately generated accounts while preserving that provenance.

For tests, copy `.env.test.example` to a new root `.env.test`, configure a disposable LOCAL PostgreSQL database/password, and leave live provider credentials blank. Do not point it at Neon. Preserve an existing correctly configured `.env.test`; root `.env.test` is canonical, and the older apps/backend/.env.test is not needed for current root test commands. Both actual files are ignored.

```sh
bun run test:workflows
bun run test:frontend
bun run test
bun run build
```

The suite is not fully green: the 7 December full run was317 passing/38 failing, with92 focused workflow tests and13 frontend tests passing. See the progress record for actual subsequent runs rather than treating older handoff files as current evidence. A browser/audio call and delivered payment-information SMS were previously verified; a real two-person human conference and external servicing-platform delivery remain unverified. Payment-information pages collect no funds. Running tests or pulling code does not authorize paid calls or SMS.

## Local-only files

Transfer root `.env` privately. Root `.env.test` is optional and laptop-specific; preferably create it from the tracked placeholder template. Install ngrok/Bun/PostgreSQL as needed on each laptop; do not copy node_modules, dist, logs, .cache, access tokens or database dumps into Git. No live environment files are committed.

Current evidence and remaining work: [project progress](docs/RESUMPTION_PROGRESS_2026-11-26.md), [external dependencies](docs/REMAINING_EXTERNAL_DEPENDENCIES.md), and [original specification](docs/original-spec.pdf). Earlier checkpoint/handoff files are historical; later progress entries supersede them.

PoC-specific assumptions and implemented/deferred transfer decisions: [Assumptions and decisions](docs/ASSUMPTIONS_AND_DECISIONS.md).

For the hosted frontend at delinquency-frontend.vercel.app and a backend on Render, follow [Render deployment and laptop setup](docs/RENDER_DEPLOYMENT.md). It includes exact apps/backend build/start settings, shared workspace installation, backend environment import, the one Vercel API-origin variable, and provider URL changes. Deployment preparation does not itself create or deploy a Render service.
