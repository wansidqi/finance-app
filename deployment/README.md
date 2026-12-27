# Scriptc backend deployment

## Files

- `deploy.ps1` — builds `scriptc-backend` locally and deploys it to the Windows server over SSH.

## Usage

Run from the repo root:

```powershell
powershell -ExecutionPolicy Bypass -File deployment/deploy.ps1
```

Optional flags:

```powershell
# Skip typecheck/tests/build and deploy the existing built exe
powershell -ExecutionPolicy Bypass -File deployment/deploy.ps1 -SkipBuild

# Only skip tests, still typecheck + build + deploy
powershell -ExecutionPolicy Bypass -File deployment/deploy.ps1 -SkipTests
```

## What it does

1. Runs typecheck + tests, then builds the native Windows executable with `npm run build` (`scriptc build` → `releases/scriptc/windows/server.exe`) locally
2. Uses your existing `sidqi-server` SSH config
3. Uploads `server.exe` and `scriptc-backend/.env.production` to a temp staging folder on the server
4. Stops Servy service `finance server`
5. Removes old `rollback.exe`
6. Renames current `server.exe` → `rollback.exe`
7. Replaces `server.exe` and `.env`
8. Starts the service and checks `/health`
9. Cleans up the temp staging folder

## Prerequisites

- Local SSH config host alias `sidqi-server` with key-based login working
- Local file `scriptc-backend/.env.production`
- Server paths configured at the top of `deploy.ps1`:
  - Deployment directory (resolved from the SSH user's profile): `%USERPROFILE%\Desktop\tech\Finance`
  - Servy CLI: `C:\Program Files\Servy\servy-cli.exe`
  - Service name: `finance server`
  - Health URL: `http://localhost:3000/health`
