using System;
using System.Collections.Generic;
using OlympusReborn.Combat.Models;

namespace OlympusReborn.Combat.StateMachines
{
    /// <summary>
    /// Gestiona las 4 habilidades activas del héroe (RF-010), energía divina y enfriamientos.
    /// </summary>
    public sealed class HeroAbilityLoadout
    {
        private readonly Dictionary<AbilitySlot, AbilityDefinition> _slots = new();
        private readonly Dictionary<AbilitySlot, float> _cooldowns = new();

        public int MaxDivineEnergy { get; private set; }
        public float CurrentDivineEnergy { get; private set; }
        public float RegenPerSecond { get; set; } = 4.5f;

        public HeroAbilityLoadout(IEnumerable<AbilityDefinition> abilities, int maxDivineEnergy)
        {
            MaxDivineEnergy = Math.Max(10, maxDivineEnergy);
            CurrentDivineEnergy = MaxDivineEnergy;

            foreach (var ability in abilities)
            {
                _slots[ability.Slot] = ability;
                _cooldowns[ability.Slot] = 0f;
            }
        }

        public float GetRemainingCooldown(AbilitySlot slot)
        {
            return _cooldowns.TryGetValue(slot, out var cd) ? cd : 0f;
        }

        public bool CanCast(AbilitySlot slot)
        {
            if (!_slots.TryGetValue(slot, out var ability))
                return false;

            return GetRemainingCooldown(slot) <= 0f && CurrentDivineEnergy >= ability.DivineCost;
        }

        public bool TryCast(AbilitySlot slot, out AbilityDefinition? castAbility)
        {
            castAbility = null;
            if (!_slots.TryGetValue(slot, out var ability) || !CanCast(slot))
                return false;

            CurrentDivineEnergy -= ability.DivineCost;
            _cooldowns[slot] = ability.CooldownSeconds;
            castAbility = ability;
            return true;
        }

        public void RestoreDivineEnergy(float amount)
        {
            if (amount <= 0f) return;
            CurrentDivineEnergy = Math.Min(MaxDivineEnergy, CurrentDivineEnergy + amount);
        }

        public void Tick(float deltaTime)
        {
            RestoreDivineEnergy(RegenPerSecond * deltaTime);

            foreach (AbilitySlot slot in Enum.GetValues(typeof(AbilitySlot)))
            {
                if (_cooldowns.TryGetValue(slot, out var remaining) && remaining > 0f)
                {
                    _cooldowns[slot] = Math.Max(0f, remaining - deltaTime);
                }
            }
        }
    }
}
