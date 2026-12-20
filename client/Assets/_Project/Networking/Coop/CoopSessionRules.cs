using System;

namespace OlympusReborn.Networking.Coop
{
    /// <summary>
    /// Reglas deterministas de sesión cooperativa 2 jugadores (escalado de jefes, resurrección aliada y SLA RTT < 150 ms).
    /// </summary>
    public static class CoopSessionRules
    {
        public const float TwoPlayerBossHpMultiplier = 1.65f;
        public const float ReviveChannelSeconds = 3.0f;
        public const float MaxReviveDistanceMeters = 2.5f;
        public const float RevivedHpRatio = 0.40f;
        public const int MaxRevivesPerEncounter = 2;
        public const float TargetMaxRttMs = 150f;

        public static int ScaleBossMaxHp(int soloBossMaxHp, int activePlayers)
        {
            if (soloBossMaxHp <= 0)
                throw new ArgumentOutOfRangeException(nameof(soloBossMaxHp));

            return activePlayers >= 2
                ? (int)Math.Round(soloBossMaxHp * TwoPlayerBossHpMultiplier, MidpointRounding.AwayFromZero)
                : soloBossMaxHp;
        }
    }

    /// <summary>
    /// Controla la canalización de resurrección del compañero caído en combate co-op 2P.
    /// </summary>
    public sealed class CoopReviveTracker
    {
        public int RemainingRevives { get; private set; } = CoopSessionRules.MaxRevivesPerEncounter;
        public float ChannelProgressSeconds { get; private set; }

        public bool TickReviveAttempt(
            bool partnerIsDowned,
            bool reviverHoldingInteract,
            float distanceMeters,
            int partnerMaxHp,
            float deltaTime,
            out int restoredHp)
        {
            restoredHp = 0;

            if (!partnerIsDowned ||
                !reviverHoldingInteract ||
                RemainingRevives <= 0 ||
                distanceMeters > CoopSessionRules.MaxReviveDistanceMeters)
            {
                ChannelProgressSeconds = 0f;
                return false;
            }

            ChannelProgressSeconds += deltaTime;
            if (ChannelProgressSeconds < CoopSessionRules.ReviveChannelSeconds)
                return false;

            ChannelProgressSeconds = 0f;
            RemainingRevives--;
            restoredHp = Math.Max(1, (int)Math.Round(partnerMaxHp * CoopSessionRules.RevivedHpRatio));
            return true;
        }
    }

    /// <summary>
    /// Monitor de latencia UDP para verificar cumplimiento del objetivo < 150 ms en Netcode NGO (ADR-001 §3).
    /// </summary>
    public sealed class NgoRttHealthMonitor
    {
        private float _emaRttMs;
        private bool _hasSample;

        public float SmoothedRttMs => _emaRttMs;
        public bool IsWithinLatencyTarget => !_hasSample || _emaRttMs <= CoopSessionRules.TargetMaxRttMs;

        public void RecordRttSample(float sampleMs)
        {
            if (sampleMs < 0f) return;
            if (!_hasSample)
            {
                _emaRttMs = sampleMs;
                _hasSample = true;
                return;
            }

            _emaRttMs = _emaRttMs * 0.8f + sampleMs * 0.2f;
        }
    }
}
