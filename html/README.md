# Zakat Tracker — website (Cloudflare Pages)

Static site for the Zakat Tracker app: home page plus the Privacy Policy and
Terms of Service URLs required for Google Cloud OAuth branding/verification.

| Page              | URL path   |
| ----------------- | ---------- |
| Home              | `/`        |
| Privacy Policy    | `/privacy` |
| Terms of Service  | `/terms`   |

Cloudflare Pages project: **`zakat-tracker`** → https://zakat-tracker-44r.pages.dev

(`finance-app.pages.dev` and `zakat-tracker.pages.dev` were already taken by
other accounts, so this project's domain carries the `-44r` suffix.)

## Deploy

Direct upload from the repo root (after `npx wrangler login`):

```powershell
npx wrangler pages deploy html --project-name zakat-tracker --branch main --commit-dirty=true
```

Note: newer wrangler delegates `pages` commands to Workers; this project was
created as a classic Pages project with `--force`, so plain `pages deploy`
(no `--force`) targets it directly. Do not run `wrangler deploy` from the
repo root — there is intentionally no root `wrangler.jsonc`.

Alternatively connect this repo in the Cloudflare dashboard
(Pages → Create → Connect to Git) with build output directory `html` and no
build command.

## Google Cloud OAuth branding values

- App name: `Zakat Tracker`
- User support email / Developer contact email: `wanahmadsidqi@gmail.com`
- Application home page: `https://zakat-tracker-44r.pages.dev`
- Privacy policy URL: `https://zakat-tracker-44r.pages.dev/privacy`
- Terms of service URL: `https://zakat-tracker-44r.pages.dev/terms`
- App domain: `zakat-tracker-44r.pages.dev`

The app requests only the `drive.appdata` scope (hidden per-app Drive folder)
for optional encrypted backup — see `mobile/services/google-drive-client.ts`.
