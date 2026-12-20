using System;
using System.Collections.Generic;
using OlympusReborn.Core.Domain;

namespace OlympusReborn.Combat.Models
{
    public enum AbilitySlot
    {
        Primary = 0,
        Secondary = 1,
        Mobility = 2,
        Ultimate = 3
    }

    public enum DamageType
    {
        Physical,
        Divine,
        Hybrid,
        Utility
    }

    public enum StatType
    {
        ATK,
        DEF,
        AGI,
        INT,
        DIV
    }

    [Serializable]
    public sealed class AbilityDefinition
    {
        public string AbilityId = string.Empty;
        public HeroId HeroId;
        public AbilitySlot Slot;
        public DamageType DamageType;
        public StatType ScalingStat;
        public float PowerMultiplier = 1.0f;
        public float CooldownSeconds = 4.0f;
        public int DivineCost = 10;
        public string? StatusEffect;
    }

    [Serializable]
    public sealed class BossPhaseDefinition
    {
        public int PhaseNumber = 1;
        public float HpThresholdPercent = 100f;
        public float AttackMultiplier = 1.0f;
        public float DefenseMultiplier = 1.0f;
        public List<string> Patterns = new();
        public string? ArenaHazard;
    }

    public readonly struct DamageRequest
    {
        public HeroStats AttackerStats { get; init; }
        public HeroStats DefenderStats { get; init; }
        public DamageType DamageType { get; init; }
        public StatType ScalingStat { get; init; }
        public float PowerMultiplier { get; init; }
        public bool IsCritical { get; init; }
        public bool IsDefenderInDodgeIFrames { get; init; }
        public int PatronGodReputation { get; init; }
    }

    public readonly struct DamageResult
    {
        public int FinalDamage { get; init; }
        public int MitigatedAmount { get; init; }
        public bool WasDodged { get; init; }
        public bool IsCritical { get; init; }
    }
}
