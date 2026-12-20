# Olympus Reborn (`MythoAge`)

RPG de acción 3D en tercera persona ambientado en la mitología griega, cross-platform (Android, iOS, PC) con arquitectura **offline-first** y motor narrativo dinámico (**Moiras Engine**).

## Estructura del Monorepo

- `docs/` — Decisiones de arquitectura (ADR), contratos y esquemas JSON compartidos (`docs/schemas/`) y catálogos base (`docs/data/`).
- `server/` — Backend API REST (Node.js + TypeScript + Express + PostgreSQL 16 + Redis 7 + Socket.io).
- `client/` — Estructura base del cliente Unity 6 (URP, C#, UI Toolkit, SQLite/SQLCipher, Unity Netcode).
- `tools/` — Herramientas CLI de validación de esquemas JSON y grafos narrativos del Moiras Engine.

## Inicio rápido

```bash
cp .env.example .env
npm install
npm run infra:up
npm run validate:schemas
npm run test
npm run dev:server
```
