# ADR-001: Decisiones de Arquitectura y Alcance v1.0

**Estado:** Aprobado  
**Fecha:** 2026-12-18  

## 1. Estrategia de Monorepo (Opción A)
Se desarrolla en un monorepo (`MythoAge`) comenzando por **Backend + Moiras Engine + herramientas de validación** (100% ejecutable y testeable desde terminal y Docker) y preparando la estructura C# lista para abrir e integrar en **Unity 6 URP** (`client/`).

## 2. Perspectiva Visual y Cámara
**3D en tercera persona** usando Unity 6 URP.
- Implica controlador de cámara orbital/follow con lock-on de combate, movimiento direccional relativo a cámara, físicas 3D y controles adaptativos (joystick virtual + botones de acción en móvil; WASD + mouse en PC).

## 3. Arquitectura Multijugador Co-op (2 jugadores)
- **Combate co-op en tiempo real (< 150 ms):** Unity Netcode for GameObjects (NGO) sobre transporte UDP.
- **Matchmaking, lobbies, presencia y guerra de facciones:** Backend Node.js con Socket.io.

## 4. Alcance v1.0 y Catálogos Oficiales
- **Finales:** 12 finales únicos en v1.0 (Actos I–III); 47 finales es la meta a largo plazo incluyendo Actos IV–V (v1.1+).
- **Monetización multiplataforma:** Capa de billing unificada en el backend que valida receipts de **Google Play Billing v6**, **Apple StoreKit 2** y **Steam** (integrados en cliente mediante Unity IAP).
- **6 Héroes jugables v1.0:**
  1. **Heracles (Hércules)** — Fuerza sobrehumana, los Doce Trabajos.
  2. **Aquiles** — Guerrero de Troya, invulnerabilidad condicionada (talón).
  3. **Perseo** — Cazador de monstruos, Medusa y Andrómeda.
  4. **Teseo** — Fundador de Atenas, el Laberinto y el Minotauro.
  5. **Odiseo (Ulises)** — Rey de Ítaca, astucia y estrategia.
  6. **Jasón** — Líder de los Argonautas, búsqueda del Vellocino de Oro.

## 5. Resolución de Conflictos Offline → Online (RF-021)
Se adopta un modelo híbrido para evitar pérdida de progreso y manipulación del reloj local:
1. **Versionado lógico monotónico** (`revision: integer`) por partida guardada.
2. **Timestamp autorizado por el servidor** (`serverUpdatedAt`) asignado en cada sincronización exitosa.
3. **Merge aditivo** para entidades que nunca deben perderse al fusionar: compras in-app verificadas, DLCs desbloqueados y logros/finales descubiertos.
4. Si existe divergencia real en el estado narrativo/progreso (dos dispositivos avanzaron offline desde la misma revisión), el servidor devuelve `409 Conflict` con ambos snapshots resumidos para que el cliente permita elegir o resolver de forma segura.
