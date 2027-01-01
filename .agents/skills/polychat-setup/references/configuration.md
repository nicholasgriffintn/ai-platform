# Configuration

Use the tracked Wrangler manifests as the source of truth for runtime bindings:

- `apps/api/wrangler.json` defines the API's D1 databases, R2 buckets, Workers AI, Vectorize, email, feature flags, worker loader, service bindings and Durable Objects under named environments: `development` for local work, `preview` for the preview database and seed bucket, and `production` for deploys. Pass `--env` to direct Wrangler commands; the package scripts already do.
- `apps/api/src/config/env.ts` is the single Zod schema for the API environment. The Worker refuses to serve when its environment does not match, and `IEnv` and `apps/api/.dev.vars.example` derive from it. After changing the schema, run `pnpm --filter @assistant/api env:example`.
- `apps/sandbox-worker/wrangler.json` and `apps/agent-worker/wrangler.jsonc` define worker-specific bindings and runtime settings.
- Keep local secrets in each app's ignored `.dev.vars` file. Start from the matching `.dev.vars.example`; never copy real values into tracked files.

The API calls the sandbox worker, which also serves hosted computers, through the `SANDBOX_WORKER` service binding, and the agent worker through `AGENT_WORKER`. Configure `JWT_SECRET` consistently in the API, sandbox worker and agent worker; the agent worker uses it to sign the delegation tokens its harnesses send to the model port. Email sign-in uses the API's `SEND_EMAIL` binding and `SES_EMAIL_FROM` setting.

Run local API migrations with `pnpm --filter @assistant/api db:migrate:local`. Use the API package scripts for preview or production migrations; remote migrations require explicit authority.
