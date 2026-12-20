namespace OlympusReborn.Combat.StateMachines
{
    /// <summary>
    /// Máquina de estados para cadenas de 3 golpes con ventana de input buffer.
    /// </summary>
    public sealed class ComboStateMachine
    {
        private static readonly float[] StepMultipliers = { 1.0f, 1.22f, 1.55f };
        private static readonly float[] StepDurations = { 0.36f, 0.40f, 0.54f };

        private const float ComboWindowSeconds = 0.65f;

        private int _currentStep; // 0 = idle, 1..3 = golpe activo
        private float _stepTimer;
        private float _windowTimer;
        private bool _queuedNextAttack;

        public int CurrentStep => _currentStep;
        public bool IsAttacking => _currentStep > 0 && _stepTimer > 0f;
        public float CurrentMultiplier => _currentStep > 0 ? StepMultipliers[_currentStep - 1] : 1.0f;

        public bool TryRequestAttack(out int triggeredStep, out float multiplier)
        {
            if (!IsAttacking)
            {
                _currentStep = _windowTimer > 0f && _currentStep < 3 ? _currentStep + 1 : 1;
                _stepTimer = StepDurations[_currentStep - 1];
                _windowTimer = ComboWindowSeconds;
                _queuedNextAttack = false;

                triggeredStep = _currentStep;
                multiplier = StepMultipliers[_currentStep - 1];
                return true;
            }

            if (_currentStep < 3)
            {
                _queuedNextAttack = true;
            }

            triggeredStep = 0;
            multiplier = 0f;
            return false;
        }

        public bool Tick(float deltaTime, out int autoTriggeredStep, out float multiplier)
        {
            autoTriggeredStep = 0;
            multiplier = 0f;

            if (_stepTimer > 0f)
            {
                _stepTimer -= deltaTime;
                if (_stepTimer <= 0f)
                {
                    _stepTimer = 0f;
                    if (_queuedNextAttack && _currentStep < 3)
                    {
                        _queuedNextAttack = false;
                        _currentStep++;
                        _stepTimer = StepDurations[_currentStep - 1];
                        _windowTimer = ComboWindowSeconds;
                        autoTriggeredStep = _currentStep;
                        multiplier = StepMultipliers[_currentStep - 1];
                        return true;
                    }
                }
                return false;
            }

            if (_windowTimer > 0f)
            {
                _windowTimer -= deltaTime;
                if (_windowTimer <= 0f)
                {
                    Reset();
                }
            }

            return false;
        }

        public void Reset()
        {
            _currentStep = 0;
            _stepTimer = 0f;
            _windowTimer = 0f;
            _queuedNextAttack = false;
        }
    }
}
