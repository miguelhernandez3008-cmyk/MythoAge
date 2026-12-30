# Olympus Reborn (`MythoAge`)

RPG de acción 3D en tercera persona ambientado en la mitología griega, cross-platform (Android, iOS, PC) con arquitectura **offline-first** y motor narrativo dinámico (**Moiras Engine**).

## Estructura del Monorepo

- `docs/` — Decisiones de arquitectura ([ADR-001](docs/ADR-001-architecture-decisions.md)), contratos JSON Schema (`docs/schemas/`) y catálogos oficiales (`docs/data/`: 6 héroes, 12 dioses, progresión Nv. 1–50, 24 habilidades, 18 ramas de talentos, 20 ítems, bestiario/jefes Actos I–III, 12 finales v1.0, 4 árboles Moiras Actos I–III, catálogo IAP y localización ES/EN/PT).
- `server/` — Backend API REST + Socket.io (Node.js + TypeScript + Express + PostgreSQL 16 + Redis 7): Auth JWT/GDPR, Sync Offline-First (`409 Conflict` + merge aditivo), Catálogos, Progresión/Combate RPG, Moiras Engine (`/api/v1/moiras`), Lobbies/Matchmaking Co-op 2P + handover NGO (`/api/v1/coop`), Guerra de Facciones Olímpicas (`/api/v1/factions`) y Monetización Unificada IAP + Control Parental (`/api/v1/billing`).
- `client/` — Arquitectura modular C# para Unity 6 (URP, 3D tercera persona): `Core` (Dominio, `EventBus`, `LocalizationTable`), `MoirasEngine` (paridad 1:1 con TS), `Combat` (progresión, daño, combos, esquiva con *i-frames*, 4 habilidades, fases de boss, *lock-on* 3D), `Persistence` (cifrado AES-256-CBC + HMAC-SHA256 + cola offline) y `Networking` (auto-refresh JWT, resolución `409`, módulo `Coop/` para salas 2P/NGO/facciones y módulo `Billing/` para Unity IAP + control parental).
- `tools/` — Validador CLI de esquemas JSON, integridad referencial de catálogos, localización trilingüe y alcanzabilidad BFS de grafos Moiras.

## Inicio rápido

```bash
cp .env.example .env
npm install
npm run infra:up
npm run validate:schemas
npm run test
npm run dev:server
```
