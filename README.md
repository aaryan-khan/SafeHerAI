# SafeHerAI

A women's safety app combining an interactive incident map, transparent
area indicators, route comparison, incident reporting with moderation,
trusted contacts, Safe Walk journey sharing, and an emergency SOS workflow.

> ⚠️ **Development status:** early development. Nothing here is ready for
> real-world use. SafeHerAI never guarantees that a place or route is safe.
> In an emergency in India, call **112**.

## Repository layout

| Folder | Purpose |    
|---|---|
| `mobile/` | React Native + Expo app (TypeScript) |
| `backend/` | Spring Boot API: the only public API |
| `ai-service/` | Python FastAPI + scikit-learn (internal only) |
| `infra/` | Docker and local infrastructure files |
| `deploy/` | Server files: Docker Compose, Caddy (HTTPS), backups and checks (see `docs/server-setup.md`) |
| `docs/` | Architecture, decisions, deploy and release guides, privacy policy draft, security notes, ML model card |
| `tests/e2e/` | End-to-end API tests |

## Milestone status

| # | Milestone | Status |
|---|---|---|
| M0 | Environment & repository setup | ✅ Done |
| M1 | Backend skeleton & database | ✅ Done |
| M2 | Authentication | ✅ Done |
| M3 | Mobile shell & auth screens | ✅ Done |
| M4 | Map & incidents (read) | ✅ Done |
| M5 | Reporting & moderation | ✅ Done (moderation via API only) |
| M6 | Area indicators | ✅ Done (facts only, no score) |
| M7 | Route comparison | ✅ Done (facts only, no route ranking) |
| M8 | Trusted contacts & SOS (dry run) | ✅ Done (dry run only: no real alerts) |
| M9 | Safe Walk | ✅ Done (reminders on the phone, SOS from the server, dry run only) |
| M10 | AI/ML service | ✅ Done (text hints only; synthetic-trained category model; no risk prediction) |
| M11 | Hardening & release prep | ✅ Done (prepared only: nothing deployed or released; see `docs/release-checklist.md`) |
| M12 | Put it online | ✅ Done (backend on a server with HTTPS; preview app tested on mobile data; SOS still dry run) |
| M13 | Place search | ✅ Done (search box on the safety map and report screen; HeiGIT Photon via our server; search text not stored) |
| M14 | Safe Journey | 🚧 In progress (separate "SafeHerAI Dev" app; foreground-service setup; journey backend with walk/car/cycle routes; journey planner and live screen in the app; sharing with the screen off during a journey, with a notification) |


## Prerequisites

- Java 21 (Temurin)
- Docker Desktop
- Node.js 24 LTS (mobile, from M3)
- Python 3.13/3.14 (AI service, from M10)

## Secrets

Copy `.env.example` to `.env` for local values. Never commit `.env`.
