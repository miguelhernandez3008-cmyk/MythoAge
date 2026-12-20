# Cliente Unity 6 URP — Olympus Reborn

Este directorio contiene la arquitectura modular en C# lista para abrirse en **Unity 6 (URP)** con cámara **3D en tercera persona**.

## Paquetes Unity requeridos al inicializar el proyecto en Unity Hub
- `Universal RP (URP)`
- `Input System` (controles adaptativos: táctil móvil + WASD/mouse PC)
- `UI Toolkit` (UXML/USS + accesibilidad)
- `Netcode for GameObjects (NGO)` + `Unity Transport (UDP)` (co-op 2 jugadores < 150 ms)
- `Addressables` (DLCs y assets bajo demanda para mantener APK < 150 MB)
- `Localization` (ES, EN, PT)
- `In-App Purchasing (Unity IAP)` (Play Billing v6, Apple StoreKit 2, Steam)
- `SQLite4Unity3d + SQLCipher` (persistencia offline cifrada AES-256)
- `FMOD for Unity` (audio dinámico)

## Módulos en `Assets/_Project/`
- `Core/` — Tipos de dominio (`HeroId`, `GodId`, `HeroStats`), EventBus y localización.
- `MoirasEngine/` — Motor narrativo local en C# (árboles JSON, reputación olímpica, bloqueo de rutas).
- `Persistence/` — Contrato `ISaveRepository`, cifrado SQLite/SQLCipher y cola de sincronización delta.
- `Combat/` — Sistema de combate 3D en tercera persona (combos, esquiva con i-frames, 4 habilidades, bosses).
- `Networking/` — Cliente REST/Sync, Socket.io (lobbies/matchmaking/facciones) y Netcode NGO (combate co-op).
