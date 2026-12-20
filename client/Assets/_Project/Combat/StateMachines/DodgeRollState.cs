namespace OlympusReborn.Combat.StateMachines
{
    /// <summary>
    /// Controlador determinista de esquiva 3D con ventana exacta de invulnerabilidad (i-frames).
    /// Sincronizado con combatConstants en docs/data/progression.json.
    /// </summary>
    public sealed class DodgeRollState
    {
        public const float DodgeDurationSeconds = 0.55f;
        public const float IFrameStartSeconds = 0.05f;
        public const float IFrameEndSeconds = 0.38f;
        public const float CooldownSeconds = 1.10f;

        private float _elapsedInDodge;
        private float _cooldownRemaining;
        private bool _isDodging;

        public bool IsDodging => _isDodging;
        public float CooldownRemaining => _cooldownRemaining;

        public bool IsInIFrames =>
            _isDodging &&
            _elapsedInDodge >= IFrameStartSeconds &&
            _elapsedInDodge <= IFrameEndSeconds;

        public bool TryStartDodge()
        {
            if (_isDodging || _cooldownRemaining > 0f)
                return false;

            _isDodging = true;
            _elapsedInDodge = 0f;
            _cooldownRemaining = CooldownSeconds;
            return true;
        }

        public void Tick(float deltaTime)
        {
            if (_isDodging)
            {
                _elapsedInDodge += deltaTime;
                if (_elapsedInDodge >= DodgeDurationSeconds)
                {
                    _isDodging = false;
                    _elapsedInDodge = 0f;
                }
            }

            if (_cooldownRemaining > 0f)
            {
                _cooldownRemaining -= deltaTime;
                if (_cooldownRemaining < 0f)
                    _cooldownRemaining = 0f;
            }
        }
    }
}
