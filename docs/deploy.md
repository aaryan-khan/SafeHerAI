# Deploying the SafeHerAI backend (prepared, not done yet)

Status: **prepared only** (Milestone 11, decision 1A). Nothing is online. The app still talks to the
backend on your own Wi-Fi. This guide is for the day you decide to put it on a server.

**Step by step on one Ubuntu server (Milestone 12):** follow `docs/server-setup.md`, which uses the files in
`deploy/`. This page explains the parts and the rules behind them.

For building and publishing the phone app afterwards, see `docs/release-checklist.md`.

## What runs where

| Part | Where it runs | Reachable from the internet? |
|---|---|---|
| Backend (`backend/`, Docker image) | A server or container platform | **Yes, only through HTTPS** |
| PostgreSQL + PostGIS | Managed database or a container on the same server | **No** |
| AI service (`ai-service/`) | Same server or same private Docker network as the backend | **No** |
| Phone app | Users' phones | Talks only to the backend's HTTPS address |

## What you need
1. A server or container platform that runs Docker images. The all-in-one server in `docs/server-setup.md`
   (backend, database and AI service together) needs **2 GB** of memory and an x86 processor.
2. PostgreSQL 17 **with the PostGIS extension** (not every managed database offers PostGIS: check first).
3. A domain name and HTTPS. Most platforms provide HTTPS for you; on a plain server, put Caddy or nginx in front.

## Build the image
From the `backend/` folder:
```bash
docker build -t safeherai-backend .
```
The image contains no secrets. It runs as a normal user (not root) and turns on the `prod` profile.

## Environment variables (set them on the server, never in a file in the repo)

| Name | Required | Notes |
|---|---|---|
| `DB_HOST`, `DB_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Yes | Database connection. Use a strong, new password. |
| `JWT_SECRET` | Yes | Generate a new one for the server: `openssl rand -base64 48`. Never reuse your laptop's. |
| `ALERTS_MODE` | No | Only `dry_run` exists. Real alerts need a provider, India's DLT registration and explicit approval. |
| `ORS_API_KEY` | No | Route comparison. Empty = switched off. |
| `AI_SERVICE_URL`, `AI_SERVICE_TOKEN` | No | AI hints. The URL must be `http://127.0.0.1:8000` or a private Docker name like `http://ai-service:8000`. |
| `INCLUDE_DEMO_DATA` | **Must stay unset or false** | The backend refuses to start with demo data in production. |

## Start-up safety checks (production profile)
The backend **refuses to start** if:
- `JWT_SECRET` is missing, shorter than 32 characters, too simple, or looks like a placeholder;
- `INCLUDE_DEMO_DATA` is true;
- `AI_SERVICE_URL` uses plain `http://` to another machine;
- `ALERTS_MODE` is anything other than `dry_run`.

## Checks after deploying
```bash
curl -s https://YOUR-DOMAIN/actuator/health          # {"status":"UP",...}
curl -s -o /dev/null -w "%{http_code}\n" https://YOUR-DOMAIN/api/v1/users/me   # 401
curl -sI https://YOUR-DOMAIN/actuator/health | grep -i strict-transport         # HSTS is present
```
Then build the phone app with `EXPO_PUBLIC_API_URL=https://YOUR-DOMAIN`.

## Never
- Put the database or the AI service on a public address.
- Copy your laptop's `.env` to the server.
- Load `backend/db/demo/seed_demo_incidents.sql` into the production database.
- Turn on real alerts without a separate, approved plan.

## First moderator
Moderator rights can only be given in the database, by someone with database access:
```sql
UPDATE users SET role = 'MODERATOR' WHERE email = 'moderator@example.com';
```
The person must log out and in again for the new role to apply.
