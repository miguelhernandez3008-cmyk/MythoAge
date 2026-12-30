# Guía de Despliegue en Producción (Tier Gratuito sin Tarjeta)

Stack: **Render (API + Socket.io Docker)** + **Neon (PostgreSQL 16)** + **Upstash (Redis 7)**.

## Paso 1: Crear PostgreSQL 16 gratis en Neon
1. Entra a https://neon.tech e inicia sesión con GitHub.
2. Crea un proyecto llamado `mythoage-prod` (región `US West (Oregon)` o `US East`).
3. Copia el **Connection String** (empieza con `postgresql://...` y termina en `?sslmode=require`). Ese será tu `DATABASE_URL`.

## Paso 2: Crear Redis 7 gratis en Upstash
1. Entra a https://console.upstash.com e inicia sesión con GitHub.
2. Crea una base de datos Redis llamada `mythoage-redis` (región `us-west-1` o `us-east-1`, TLS activado).
3. Copia la URL en formato **Node.js / `rediss://`** (`rediss://default:<password>@<host>:6379`). Ese será tu `REDIS_URL`.

## Paso 3: Desplegar en Render con 1 clic (Blueprint `render.yaml`)
1. Entra a https://dashboard.render.com e inicia sesión con GitHub.
2. Haz clic en **New + → Blueprint**.
3. Selecciona el repositorio `miguelhernandez3008-cmyk/MythoAge` (rama `main`).
4. Render detectará automáticamente `render.yaml`, generará secretos seguros (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, etc.) y solo te pedirá pegar:
   - `DATABASE_URL` (de Neon)
   - `REDIS_URL` (de Upstash)
5. Haz clic en **Apply**. Render construirá `server/Dockerfile`, ejecutará automáticamente las migraciones SQL (`RUN_MIGRATIONS_ON_START=true`) y publicará el servicio con HTTPS.

## Paso 4: Verificar producción
Abre en tu navegador:
- `https://<tu-servicio>.onrender.com/health` → debe responder `200 OK` con `"postgres": "up"` y `"redis": "up"`.
- `https://<tu-servicio>.onrender.com/api/v1/catalog/heroes` → devuelve los 6 héroes oficiales.
- `https://<tu-servicio>.onrender.com/api/v1/billing/products` → devuelve el catálogo IAP.

> **Seguridad post-lanzamiento:** Cuando tengas tu dominio/cliente final, reemplaza `CORS_ORIGINS=*` por los orígenes permitidos y actualiza los secretos IAP con las credenciales reales de Google Play, App Store y Steam.
