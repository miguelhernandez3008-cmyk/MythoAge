-- Olympus Reborn (MythoAge) — Fase 3: Guerra Asíncrona de Facciones Olímpicas y Sesiones Co-op (2 jugadores)

CREATE TABLE IF NOT EXISTS faction_seasons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  season_code VARCHAR(48) UNIQUE NOT NULL,
  title TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ends_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days'),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO faction_seasons (season_code, title, is_active)
VALUES ('season_01_wrath_of_olympus', 'Temporada I: La Cólera del Olimpo', TRUE)
ON CONFLICT (season_code) DO NOTHING;

CREATE TABLE IF NOT EXISTS faction_pledges (
  season_id UUID NOT NULL REFERENCES faction_seasons(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  god_id VARCHAR(24) NOT NULL CHECK (
    god_id IN (
      'zeus', 'hera', 'poseidon', 'demeter', 'atenea', 'apolo',
      'artemisa', 'ares', 'afrodita', 'hefesto', 'hermes', 'dioniso'
    )
  ),
  contribution_points INTEGER NOT NULL DEFAULT 0 CHECK (contribution_points >= 0),
  pledged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (season_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_faction_pledges_god ON faction_pledges(season_id, god_id);

CREATE TABLE IF NOT EXISTS faction_contributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  season_id UUID NOT NULL REFERENCES faction_seasons(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  god_id VARCHAR(24) NOT NULL,
  source_type VARCHAR(24) NOT NULL CHECK (
    source_type IN ('act_quest', 'boss_kill', 'coop_victory', 'moiras_oath')
  ),
  points INTEGER NOT NULL CHECK (points > 0 AND points <= 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_faction_contrib_season_god ON faction_contributions(season_id, god_id);

CREATE TABLE IF NOT EXISTS coop_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lobby_code VARCHAR(12) UNIQUE NOT NULL,
  act INTEGER NOT NULL CHECK (act BETWEEN 1 AND 5),
  host_player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  guest_player_id UUID REFERENCES players(id) ON DELETE SET NULL,
  host_hero_id VARCHAR(32) NOT NULL,
  guest_hero_id VARCHAR(32),
  status VARCHAR(24) NOT NULL CHECK (
    status IN ('waiting', 'ready', 'in_combat', 'completed', 'closed')
  ),
  ngo_relay_join_code VARCHAR(32),
  ngo_host_endpoint TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coop_sessions_status_act ON coop_sessions(status, act);
