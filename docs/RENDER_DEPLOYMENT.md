# Render backend, Vercel frontend, and the other laptop

Prepared 9 December 2026. No Render service was created or deployed by the agent.

## Move the checkout to another laptop

For an existing checkout, run from its repository root:

```powershell
git status --short --branch
git pull --ff-only origin main
bun install --frozen-lockfile
```

If pull stops because of local work or divergent history, preserve and synchronize under AGENTS.md; do not reset/overwrite it. For a new checkout:

```powershell
git clone https://github.com/HR1937/delinquency_v1.git out-intern-delinquency-proj2
cd out-intern-delinquency-proj2
bun install --frozen-lockfile
```

Install Bun 1.4.2 first if unavailable. Copy the CURRENT full-project root `.env` privately into the new checkout's root. It includes the newly created Twilio browser API key and secret. It is intentionally absent from GitHub. No database dump, node_modules, dist, or cache copy is required: DATABASE_URL connects to the same Neon database, including accounts, human helper queue and operational settings.

`.env.test` is optional for automated tests only. Its local disposable PostgreSQL database must exist on that laptop with matching credentials. Copying .env.test does not copy that database. Never point tests at Neon and never put test configuration on Render. Local development uses `bun run dev:backend` and, in another terminal, `bun run dev:frontend`; the local Vite proxy sends /api requests to port 3000.

## Render dashboard settings

Choose **New > Web Service**, link **HR1937/delinquency_v1**, branch **main**. Use:

| Setting | Value |
|---|---|
| Language/runtime | Node (Bun is installed through BUN_VERSION) |
| Root Directory | `apps/backend` |
| Build Command | `cd ../.. && bun install --frozen-lockfile && bun run --cwd apps/backend build` |
| Start Command | `bun run start` |
| Health Check Path | `/health` |
| Instances | One for this PoC's background scheduler |

This is a native-runtime deployment, not Docker. Installing from the repository root is required by the backend's `workspace:*` dependency on packages/contracts and the shared bun.lock. Render native services can access files outside Root Directory. Include these paths in Render's **Build Filters > Included Paths** so shared changes also redeploy the backend:

```text
apps/backend/**
packages/contracts/**
package.json
bun.lock
.bun-version
```

On Render, use Environment > **Import from .env** with the current root .env. Keep the actual Neon URL, Vapi/Twilio keys, phone numbers, webhook secret, participant registry IDs and authorization/safety values. They are backend variables, never frontend variables. In particular retain TWILIO_BROWSER_API_KEY and TWILIO_BROWSER_API_SECRET. Do not import .env.test.

Add/override:

```dotenv
NODE_ENV=production
BUN_VERSION=1.4.2
HOST=0.0.0.0
CORS_ALLOWED_ORIGINS=https://delinquency-frontend.vercel.app
PUBLIC_BASE_URL=https://YOUR-BACKEND.onrender.com
VAPI_QA_SERVER_URL=https://YOUR-BACKEND.onrender.com
```

Replace YOUR-BACKEND with the hostname assigned by Render. Use the bare HTTPS origin, with no /api suffix. Remove the imported PORT=3000 entry so Render supplies PORT. Remove any VITE_ entries from Render (they are frontend build settings). Do not set NODE_ENV=test, BUN_ENV=test or TEST_DISPOSABLE_DB_OPT_IN. Keep the current voice/SMS deployment ceilings deliberately; do not enable paid channels just to deploy. The existing Neon database already contains migrations through 013; no reset, seed, import or schema push is needed. For future approved migrations use `bun run db:migrate` from apps/backend, not a seed command.

If the final hostname is assigned only after initial creation, update both public URL variables and redeploy before starting conversations. CORS permits the new Vercel URL by default and accepts additional explicit origins through CORS_ALLOWED_ORIGINS. It is not an operator login.

## Vercel settings

Existing project: https://delinquency-frontend.vercel.app, Root Directory apps/frontend, Vite preset, Build `bun run build`, Output `dist`. Keep the working install settings. The production fallback is now https://delinquency-backend.onrender.com. No Vercel variable is required for that current host. To override it or move hosts, add this variable to Production (and Preview only if desired):

```dotenv
VITE_API_BASE_URL=https://YOUR-BACKEND.onrender.com
```

Redeploy Vercel after setting/changing it: Vite embeds it at build time. This is the only frontend environment variable used for an API-origin override. Do not upload backend .env or any database/private provider/browser-signing secret to Vercel. Without VITE_API_BASE_URL, production uses the known Render backend and local development uses the Vite same-origin proxy. This fallback was added after the hosted app was found requesting nonexistent Vercel /api routes on 9 December. VITE_BACKEND_TARGET is only for the local development proxy and is not a substitute.

## Provider URLs after Render is live

New browser sessions and supervised telephone sessions construct their signed callback/tool URLs from VAPI_QA_SERVER_URL / PUBLIC_BASE_URL. Start a new conversation after switching hosts; already issued callback URLs and payment links still reference the old host.

For any canonical Vapi assistant/server configuration used outside those per-session overrides, replace the old ngrok callback with `https://YOUR-BACKEND.onrender.com/api/v1/webhooks/vapi`, retaining the custom `x-vapi-secret` header equal to VAPI_WEBHOOK_SECRET. Any separately saved Vapi tool endpoint must retain its existing /api/v1/tools/... path and authentication while changing only the host. SMS status and human conference callback URLs are generated automatically from PUBLIC_BASE_URL. If Twilio has a manually saved status callback to ngrok, change its host to Render while keeping `/api/v1/webhooks/twilio/status`; do not replace the Vapi-managed phone number's inbound voice handler with that status endpoint.

Once Render is serving the shared database, stop the laptop backend's background scheduler while using the hosted backend; the laptop need not stay on. Keep only one intended active backend instance for this PoC. Neon remains the data store; Render's local filesystem is temporary. The current servicing records UI/export uses database records, not a claim that local file delivery is durable.

## Verification and hosting limits

Open `https://YOUR-BACKEND.onrender.com/health` and confirm JSON status ok. Redeploy Vercel, open Accounts/Campaigns, and confirm API requests go to Render rather than Vercel /api or ngrok. Check one save action to verify CORS and mutation-origin handling. Then verify a browser conversation and human transfer with the already configured participants; automated deployment checks do not prove live two-person audio.

Render Free services sleep after 15 idle minutes and take about a minute to wake. That can delay Vapi/Twilio webhooks and suspend background callbacks, DPD maintenance and retries while asleep. Use an always-on instance when demonstrating reliable voice/webhook/scheduler behavior; this guide does not purchase or select a paid service for you.

Official references: [Render native monorepos](https://render.com/docs/monorepo-support), [Bun version](https://render.com/docs/bun-version), [environment import](https://render.com/docs/configure-environment-variables), [port binding](https://render.com/docs/web-services), [Free instance behavior](https://render.com/docs/free).


### Switching Vapi organizations (10 December 2026)

Local `.env` changes are not synchronized to Render by a Git push. In the existing Render backend service, open Environment and replace `VAPI_PRIVATE_API_KEY`, `VAPI_PUBLIC_KEY` and `VAPI_ASSISTANT_ID` with their current local values, then save/redeploy. The new assistant has already been migrated and verified. Leave `PUBLIC_BASE_URL` and `VAPI_QA_SERVER_URL` at the current public Render HTTPS origin and keep the backend/new-assistant webhook secrets consistent. Vercel obtains Vapi browser configuration from the backend, so no Vapi secret belongs in Vercel. `VAPI_SIP_URI` is unused by current call paths; `VAPI_PHONE_NUMBER_ID` may remain empty when the configured inline Twilio credentials/number are used. Historical provider artifacts in the old organization are not transferred by changing keys.


### Automatic campaign worker

After deploying the automatic-campaign change, add `CAMPAIGN_AUTODISPATCH_ENABLED=true` to permit the UI's **Start automatic calls** action. Optional defaults are `DIALER_MAX_CONCURRENT_CALLS=1` and `DIALER_MIN_INTERVAL_SECONDS=15`. Do not enable `PRODUCTION_CALLS_ENABLED` merely for the confirmed GenZ team cohort; scoped confirmed-team authorization and Twilio verification are used for that cohort. Existing Vapi/Twilio keys and callback URLs stay unchanged.

Select Telephone calls, then explicitly start the desired campaign; prepared/ready campaigns do not start automatically on deployment. Pausing stops new calls. Use an always-on Render instance for unattended execution; a sleeping free web service cannot run the timer. Details: AUTOMATIC_CAMPAIGN_CALLING.md.
