# FitConnect web

The Next.js app shows assessment runs in a read-only list. Start the [backend](../fitconnect-backend/README.md) in a separate terminal first.

## Start the frontend

Run from `fitconnect-web/` with Node.js 22 and pnpm 12.21.0:

```bash
pnpm install --frozen-lockfile
test -e .env.local || cp .env.example .env.local
pnpm dev
```

Open [Assessments](http://127.0.0.1:3000/assessments). With the default local configuration, visiting Assessments through `localhost:3000` redirects to `127.0.0.1:3000`, the origin used for browser writes and R2 uploads. `FITCONNECT_API_URL` is used by the Next.js server and defaults to `http://127.0.0.1:4004` in the example environment file.

A fresh database shows **No assessments yet**. A populated list shows each run ID and its UTC creation time. **Refresh list** reads the latest runs. If the API becomes unavailable, **Retry** restores the list in place once the API is running again.

## Check the frontend

```bash
pnpm typecheck
pnpm build
```

## Milestone 2 · Assessment photos

Start the full stack with `pnpm dev` from `fitconnect-backend/`, then use **New assessment** or open an existing run. Choose one to three photos and select **Save** to start upload. Set `FITCONNECT_WEB_ORIGIN` in `.env.local` only if you change the development origin from `http://127.0.0.1:3000`. Use the same origin in the browser and the R2 CORS rule.

When every selected photo is ready, select **Test assessment** on the run page. The app shows the test result and the angles that FastAPI received.

The browser suite uses synthetic photos, an isolated PostgreSQL database in Docker, and a controlled local storage adapter:

```bash
pnpm exec playwright install chromium
pnpm exec playwright test tests/e2e/assessment-photos.spec.ts
```

Use `FITCONNECT_PLAYWRIGHT_CHANNEL=chrome` to use an installed Google Chrome. The live suite needs configured Cloudflare resources and uses synthetic photos. Its setup and verification command are in the [Cloudflare runbook](../fitconnect-backend/infrastructure/cloudflare/README.md).
