# Deployment (Railway)

Atelier runs on Railway in the project `atelier`, managed with the Railway CLI (5.75.0). Variable values are never
written here: only their names.

## Environments and services

| Environment | Git branch | Services |
|---|---|---|
| `dev` | `dev` | `backend` (root `/backend`), `frontend` (root `/frontend`) |
| `production` | `main` | `backend` (root `/backend`), `frontend` (root `/frontend`) |

Each service in each environment has its own deployment trigger on `barak-dmh/OwnDesign` and its own
`*.up.railway.app` domain. A push to `dev` deploys dev; a merge to `main` deploys production.

Caution: `railway service source connect` applies the repository to **every** environment and creates a trigger in
each one on the branch it was given. Create triggers per environment with the GraphQL mutation
`deploymentTriggerCreate` (`railway api`) instead, and read them back afterwards.

## Build and start

Railway no longer accepts `railway.json` for new services ("Config as Code is deprecated"), so build and start
settings live in Railway's service config, in both environments (commit `dd40542`). Infrastructure as Code
(`.railway/railway.ts`) is the replacement if the settings should live in the repository.

- **backend:** Railpack, Python from `backend/.python-version` (3.13), `uv sync --locked --no-dev`; start
  `uv run --no-sync uvicorn app.main:app --host 0.0.0.0 --port $PORT`; health check `/health`.
- **frontend:** `frontend/Dockerfile` (Caddy and Node, pinned tags, non-root `node` user). At start
  `frontend/scripts/start.sh` runs `scripts/write-config.mjs`, which writes `js/config.js` and the CSP header from
  the environment, then starts Caddy (`frontend/Caddyfile`) on `$PORT`. A missing, blank or refused value stops
  the container, so the deploy fails instead of serving a broken page.

## Variables (names only)

- **backend:** `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `ALLOWED_ORIGINS` (that
  environment's frontend origin), `OPENAI_API_KEY`, `OPENAI_MODEL`, `PORT`.
- **frontend:** `API_URL` (`https://${{backend.RAILWAY_PUBLIC_DOMAIN}}`), `SUPABASE_URL`,
  `SUPABASE_PUBLISHABLE_KEY`, `PORT`.

The frontend never receives a secret: `write-config.mjs` accepts only a publishable key or an anon JWT, and only
bare `https` origins (`http` for localhost alone). See [security.md](security.md).

## State on 2026-11-30

- **dev is live.** Supabase project `atelier-dev-eu` (Central EU, Frankfurt; it replaced `atelier-dev` in Tokyo
  the same day, at the user's request, so dev and production share a region): the seven
  migrations applied with `supabase db push`, the auth settings with `supabase config push`, the pinned model file
  uploaded to `models` (SHA-256 checked). The same project serves CI (GitHub environment `ci`, its own secret key).
  Health check 200, CORS allows only the dev frontend, `config.js` holds no secret key, and the remote browser
  journey (`backend/tests/test_e2e_remote.py`) passes against it.
- **production** has its triggers on `main`. Its Supabase project `atelier-prod` (Central EU, Frankfurt) has the
  seven migrations and production auth settings (site URL and redirect on the production frontend, email
  confirmation on, minimum password length 8), pushed from a temporary copy of `config.toml`, so the dev values in
  the repository stay as they are. Railway production variables are set, keys by the user (each checked against
  `atelier-prod`), and the pinned model file is uploaded (SHA-256 checked). The old `main` deployed once while the
  keys were pasted (backend up, frontend failed: no Dockerfile on `main` yet); it was replaced when `main` moved.
- **production is live** since `main` was fast-forwarded to `dev` (`e5df0a4`) at the user's request, after a
  security review (no finding) and green CI. Health 200, `config.js` names `atelier-prod` and holds no secret,
  CSP `connect-src` names the production backend and Supabase, CORS allows only the production frontend, and the
  remote journey passes there in sign-in mode (`E2E_SIGN_IN=1`, since production confirms email addresses). The Tokyo project was paused to free the second slot of the free plan, then deleted at the user's request.
- The backend triggers wait for CI ("check suites"), so a failing CI run skips the backend deploy. A commit that
  touches nothing under the watch path is skipped too; deploy it with `serviceInstanceDeployV2` (`railway api`).
- See [open-items.md](open-items.md), "Deployment".

## Supabase for an environment

```bash
supabase login                                       # in a real terminal (needs a TTY)
supabase link --project-ref <ref>
supabase db push --remote=<ref> --dry-run            # then without --dry-run, with --yes
supabase config diff --remote=<ref>                  # then supabase config push --remote=<ref> --yes
railway run -e <env> -s backend -- uv run python -m scripts.publish_model --file <model.onnx>   # from backend/
```

`config.toml` holds development auth values (confirmation off, localhost URLs); production needs its own.

## Useful commands

```bash
railway status
railway logs --service backend --environment dev --lines 200
railway variable list --service frontend --environment dev --json   # prints values: do not paste them anywhere
railway deployment list --service backend --environment dev --json
```
