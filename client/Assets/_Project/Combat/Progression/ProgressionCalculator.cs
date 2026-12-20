using System;
using OlympusReborn.Combat.Models;
using OlympusReborn.Core.Domain;

namespace OlympusReborn.Combat.Progression
{
    /// <summary>
    /// Espejo determinista C# de progression.engine.ts (curva XP Nv. 1-50 y fórmulas de daño).
    /// </summary>
    public static class ProgressionCalculator
    {
        public const int MaxLevel = 50;
        private const double BaseXp = 100.0;
        private const double XpExponent = 1.55;
        private const double XpLinearStep = 45.0;

        private const int BaseHp = 250;
        private const int HpPerDef = 14;
        private const int HpPerLevel = 22;
        private const int BaseDivineEnergy = 100;
        private const int DivineEnergyPerDiv = 3;
        private const float DefenseMitigationConstant = 120f;
        private const float BaseCritChance = 0.05f;
        private const float CritChancePerAgi = 0.003f;
        private const float MaxCritChance = 0.60f;
        private const float BaseCritMultiplier = 1.50f;
        private const float CritMultiplierPerInt = 0.01f;

        public static int XpRequiredForNextLevel(int level)
        {
            if (level < 1 || level >= MaxLevel) return 0;
            return (int)Math.Round(BaseXp * Math.Pow(level, XpExponent) + XpLinearStep * level, MidpointRounding.AwayFromZero);
        }

        public static (int Level, int RemainingXp, int LevelsGained, int SkillPointsEarned) ApplyXpGain(
            int currentLevel,
            int currentXp,
            int gainedXp)
        {
            if (gainedXp < 0)
                throw new ArgumentOutOfRangeException(nameof(gainedXp), "La experiencia ganada no puede ser negativa.");

            var level = Math.Clamp(currentLevel, 1, MaxLevel);
            var xp = Math.Max(0, currentXp) + gainedXp;
            var levelsGained = 0;

            while (level < MaxLevel)
            {
                var needed = XpRequiredForNextLevel(level);
                if (xp < needed) break;
                xp -= needed;
                level++;
                levelsGained++;
            }

            if (level >= MaxLevel)
            {
                xp = 0;
            }

            return (level, xp, levelsGained, levelsGained);
        }

        public static int ComputeMaxHp(HeroStats stats, int level)
        {
            var clampedLevel = Math.Clamp(level, 1, MaxLevel);
            return BaseHp + stats.DEF * HpPerDef + clampedLevel * HpPerLevel;
        }

        public static int ComputeMaxDivineEnergy(HeroStats stats)
        {
            return BaseDivineEnergy + stats.DIV * DivineEnergyPerDiv;
        }

        public static float ComputeCritChance(HeroStats stats)
        {
            return Math.Min(MaxCritChance, BaseCritChance + stats.AGI * CritChancePerAgi);
        }

        public static float ComputeCritMultiplier(HeroStats stats)
        {
            return BaseCritMultiplier + stats.INT * CritMultiplierPerInt;
        }

        public static int GetStatValue(HeroStats stats, StatType statType)
        {
            return statType switch
            {
                StatType.ATK => stats.ATK,
                StatType.DEF => stats.DEF,
                StatType.AGI => stats.AGI,
                StatType.INT => stats.INT,
                StatType.DIV => stats.DIV,
                _ => stats.ATK
            };
        }

        public static DamageResult CalculateDamage(in DamageRequest request)
        {
            if (request.IsDefenderInDodgeIFrames)
            {
                return new DamageResult
                {
                    FinalDamage = 0,
                    MitigatedAmount = 0,
                    WasDodged = true,
                    IsCritical = false
                };
            }

            if (request.DamageType == DamageType.Utility || request.PowerMultiplier <= 0f)
            {
                return new DamageResult
                {
                    FinalDamage = 0,
                    MitigatedAmount = 0,
                    WasDodged = false,
                    IsCritical = false
                };
            }

            var primaryStat = GetStatValue(request.AttackerStats, request.ScalingStat);
            var divineBonus = request.DamageType switch
            {
                DamageType.Divine => request.AttackerStats.DIV * 0.45f,
                DamageType.Hybrid => request.AttackerStats.DIV * 0.25f,
                _ => 0f
            };

            var rep = Math.Clamp(request.PatronGodReputation, 0, 100);
            var reputationModifier = rep >= 50
                ? 1.0f + ((rep - 50) / 50f) * 0.15f
                : 1.0f - ((50 - rep) / 50f) * 0.10f;

            var rawPower = (primaryStat * 4.5f + divineBonus * 3.0f) * request.PowerMultiplier * reputationModifier;

            var effectiveDef = request.DamageType switch
            {
                DamageType.Divine => request.DefenderStats.DEF * 0.6f,
                DamageType.Hybrid => request.DefenderStats.DEF * 0.8f,
                _ => request.DefenderStats.DEF
            };

            var mitigationRatio = effectiveDef / (effectiveDef + DefenseMitigationConstant);
            var afterDef = rawPower * (1.0f - mitigationRatio);

            var critMult = request.IsCritical ? ComputeCritMultiplier(request.AttackerStats) : 1.0f;
            var finalDamage = Math.Max(1, (int)Math.Round(afterDef * critMult, MidpointRounding.AwayFromZero));
            var unmitigated = Math.Max(1, (int)Math.Round(rawPower * critMult, MidpointRounding.AwayFromZero));

            return new DamageResult
            {
                FinalDamage = finalDamage,
                MitigatedAmount = Math.Max(0, unmitigated - finalDamage),
                WasDodged = false,
                IsCritical = request.IsCritical
            };
        }
    }
}
