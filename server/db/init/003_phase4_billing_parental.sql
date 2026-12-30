-- Olympus Reborn (MythoAge) — Fase 4: Monetización Unificada (IAP) y Control Parental
-- Extiende billing_transactions con montos, moneda, DLC acreditado e índice mensual para límites parentales.

ALTER TABLE billing_transactions
  ADD COLUMN IF NOT EXISTS amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  ADD COLUMN IF NOT EXISTS currency VARCHAR(8) NOT NULL DEFAULT 'USD',
  ADD COLUMN IF NOT EXISTS granted_dlc_id TEXT,
  ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_billing_tx_player_month
  ON billing_transactions(player_id, status, verified_at DESC);
