# Cliente Unity 6 URP — Olympus Reborn

Este directorio contiene la arquitectura modular en C# lista para abrirse e integrarse en **Unity 6 (URP)** con cámara **3D en tercera persona**.

## Paquetes Unity requeridos al inicializar el proyecto en Unity Hub
- `Universal RP (URP)`
- `Input System` (controles adaptativos: joystick táctil móvil + WASD/mouse/gamepad en PC)
- `UI Toolkit` (UXML/USS + accesibilidad)
- `Netcode for GameObjects (NGO)` + `Unity Transport (UDP)` (combate co-op 2 jugadores `< 150 ms`)
- `Addressables` (DLCs y assets bajo demanda para mantener APK `< 150 MB`)
- `Localization` (ES, EN, PT)
- `In-App Purchasing (Unity IAP)` (Google Play Billing v6, Apple StoreKit 2, Steam)
- `SQLite4Unity3d + SQLCipher` *(opcional como backend alternativo a `EncryptedFileSaveRepository`)*
- `FMOD for Unity` (audio dinámico)

## Ensamblados y Módulos en `Assets/_Project/`

- `Core/` (`OlympusReborn.Core.asmdef`)
  - `Domain/` — Tipos base (`HeroId`, `GodId`, `HeroStats`).
  - `Events/` — `EventBus` tipado thread-safe para eventos de narrativa, sync, co-op y facciones.
  - `Localization/` — `LocalizationTable` trilingüe (`es`, `en`, `pt`) en memoria.
- `MoirasEngine/` (`OlympusReborn.MoirasEngine.asmdef`)
  - `MoirasEvaluator` — Espejo determinista 1:1 del motor narrativo TypeScript (reputación `0–100`, cierre irreversible de rutas, *permadeath* de aliados, `HeroFilter` y resolución de los 12 finales por prioridad).
  - `MoirasTreeJsonLoader` — Cargador JSON de archivos `*.moiras.json` y `endings.json`.
- `Combat/` (`OlympusReborn.Combat.asmdef`)
  - `Progression/` — `ProgressionCalculator` (curva XP Nv. 1–50, stats derivados y fórmula de daño).
  - `StateMachines/` — `ComboStateMachine` (3 golpes + input buffer), `DodgeRollState` (*i-frames* exactos), `HeroAbilityLoadout` (4 habilidades activas + energía divina) y `BossPhaseController`.
  - `Controllers/` — `ThirdPersonCombatController` y `LockOnTargetingSystem` orbital 3D.
- `Persistence/` (`OlympusReborn.Persistence.asmdef`)
  - `ISaveRepository` + `EncryptedFileSaveRepository` (cifrado local AES-256-CBC + HMAC-SHA256 con `IncludeFields` y escritura atómica) + `OfflineSyncQueue`.
- `Networking/` (`OlympusReborn.Networking.asmdef`)
  - `OlympusApiClient` (renovación transparente de JWT) y `SaveSyncCoordinator` (push/pull offline-first, *merge* aditivo local y resolución `KeepServer` / `KeepClient` ante `409 Conflict`).
  - `Coop/` — `CoopModels` (`NgoHeroTickSnapshot` a 60 Hz), `CoopSessionRules` (escalado `1.65x` de jefes, resurrección aliada `CoopReviveTracker` y monitor RTT `< 150 ms`) y `CoopFactionsApiClient` (salas 2P, matchmaking, *handover* NGO y Guerra de Facciones).
  - `Billing/` — `BillingModels`, `BillingParentalApiClient` (catálogo IAP, verificación unificada de receipts Google Play v6 / Apple StoreKit 2 / Steam, configuración y validación de PIN parental + límite mensual) y `UnityIapPurchaseCoordinator` (puente `IUnityStorePurchaseBridge` con pre-validación parental y confirmación segura post-acreditación).
- `Runtime/` (`OlympusReborn.Runtime.asmdef`) — `OlympusGameRuntime` (Composition Root para escena `00_Boot`) y contratos de integración para `IFmodAudioService`, `IAddressablesContentLoader` e `INgoRelayTransportAdapter`.
- `Input/` — `OlympusControls.inputactions` (esquemas Keyboard/Mouse, Gamepad y TouchMobile).
- `Packages/manifest.json` y `ProjectSettings/` — Configuración base Unity 6 (`6000.0.32f1`) con URP, Cinemachine, Input System, NGO + Relay, Addressables, Localization, Unity IAP y Test Framework.
- `Tests/` — Suite xUnit (`OlympusReborn.Tests.csproj`) ejecutable con `dotnet test client/Tests/OlympusReborn.Tests.csproj` (y automáticamente en CI) para garantizar paridad 1:1 con TypeScript.
