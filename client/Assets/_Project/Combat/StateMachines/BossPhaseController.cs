using System;
using System.Collections.Generic;
using System.Linq;
using OlympusReborn.Combat.Models;

namespace OlympusReborn.Combat.StateMachines
{
    /// <summary>
    /// Máquina de fases para jefes mitológicos (León de Nemea, Minotauro Asterión, Medusa).
    /// </summary>
    public sealed class BossPhaseController
    {
        private readonly List<BossPhaseDefinition> _orderedPhases;

        public string BossId { get; }
        public int MaxHp { get; }
        public int CurrentHp { get; private set; }
        public BossPhaseDefinition ActivePhase { get; private set; }
        public bool IsDefeated => CurrentHp <= 0;

        public event Action<BossPhaseDefinition>? OnPhaseTransition;
        public event Action<string>? OnBossDefeated;

        public BossPhaseController(string bossId, int maxHp, IEnumerable<BossPhaseDefinition> phases)
        {
            if (maxHp <= 0)
                throw new ArgumentOutOfRangeException(nameof(maxHp));

            BossId = bossId;
            MaxHp = maxHp;
            CurrentHp = maxHp;
            _orderedPhases = phases.OrderBy(p => p.HpThresholdPercent).ToList();

            if (_orderedPhases.Count == 0)
                throw new ArgumentException("El jefe debe definir al menos una fase.", nameof(phases));

            ActivePhase = ResolvePhaseForHp(CurrentHp);
        }

        public void ApplyDamage(int amount)
        {
            if (amount <= 0 || IsDefeated) return;

            CurrentHp = Math.Max(0, CurrentHp - amount);
            var nextPhase = ResolvePhaseForHp(CurrentHp);

            if (nextPhase.PhaseNumber != ActivePhase.PhaseNumber)
            {
                ActivePhase = nextPhase;
                OnPhaseTransition?.Invoke(ActivePhase);
            }

            if (CurrentHp == 0)
            {
                OnBossDefeated?.Invoke(BossId);
            }
        }

        private BossPhaseDefinition ResolvePhaseForHp(int hp)
        {
            var hpPercent = (hp / (float)MaxHp) * 100f;
            foreach (var phase in _orderedPhases)
            {
                if (hpPercent <= phase.HpThresholdPercent)
                    return phase;
            }
            return _orderedPhases[^1];
        }
    }
}
