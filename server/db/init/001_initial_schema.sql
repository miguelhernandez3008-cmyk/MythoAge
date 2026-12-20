-- Olympus Reborn (MythoAge) — Esquema inicial PostgreSQL 16
-- Fase 1: Cuentas, partidas offline-first (JSONB + versionado lógico), entitlements aditivos y billing unificado

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS players (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  locale VARCHAR(5) NOT NULL DEFAULT 'es' CHECK (locale IN ('es', 'en', 'pt')),
  parental_pin_hash TEXT,
  monthly_spend_limit_cents INTEGER,
  deletion_requested_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS save_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  save_id TEXT NOT NULL,
  hero_id VARCHAR(32) NOT NULL CHECK (hero_id IN ('heracles', 'aquiles', 'perseo', 'teseo', 'odiseo', 'jason')),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  last_device_id TEXT NOT NULL,
  last_platform VARCHAR(16) NOT NULL CHECK (last_platform IN ('android', 'ios', 'pc')),
  hero_state JSONB NOT NULL,
  moiras_state JSONB NOT NULL,
  inventory_state JSONB NOT NULL,
  server_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (player_id, save_id)
);

CREATE INDEX IF NOT EXISTS idx_save_slots_player_id ON save_slots(player_id);
CREATE INDEX IF NOT EXISTS idx_save_slots_moiras_gin ON save_slots USING GIN (moiras_state);

-- Entidades aditivas por jugador (nunca se sobrescriben al resolver conflictos offline/online)
CREATE TABLE IF NOT EXISTS player_entitlements (
  player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  unlocked_dlcs JSONB NOT NULL DEFAULT '[]'::jsonb,
  discovered_endings JSONB NOT NULL DEFAULT '[]'::jsonb,
  achievements JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Transacciones IAP unificadas (Google Play Billing v6, Apple StoreKit 2, Steam)
CREATE TABLE IF NOT EXISTS billing_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  store VARCHAR(24) NOT NULL CHECK (store IN ('google_play', 'apple_storekit', 'steam')),
  external_transaction_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('pending', 'verified', 'rejected', 'refunded')),
  receipt_payload JSONB NOT NULL,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (store, external_transaction_id)
);
