using System;
using System.Collections.Generic;
using System.Linq;
using OlympusReborn.Core.Domain;
using OlympusReborn.MoirasEngine.Models;

namespace OlympusReborn.MoirasEngine
{
    public sealed class DecisionResult
    {
        public string? ReachedEndingId { get; init; }
        public bool IsTreeFinished { get; init; }
    }

    /// <summary>
    /// Espejo C# con paridad 1:1 del Moiras Engine TypeScript para ejecución offline determinista en Unity 6.
    /// Incluye filtro de héroe por árbol, cierre irreversible de rutas y resolución de los 12 finales por prioridad.
    /// </summary>
    public static class MoirasEvaluator
    {
        public const int DefaultReputation = 50;
        public const int MinReputation = 0;
        public const int MaxReputation = 100;

        public static MoirasState CreateInitialState(string entryNodeId)
        {
            var state = new MoirasState { CurrentNodeId = entryNodeId };
            foreach (GodId god in Enum.GetValues(typeof(GodId)))
            {
                state.GodReputation[god] = DefaultReputation;
            }
            return state;
        }

        public static bool EvaluateCondition(MoirasCondition? condition, MoirasState state, HeroId heroId)
        {
            if (condition == null) return true;

            if (condition.AllowedHeroes.Count > 0 && !condition.AllowedHeroes.Contains(heroId))
                return false;

            if (condition.RequiredFlags.Any(f => !state.Flags.Contains(f)))
                return false;

            if (condition.ForbiddenFlags.Any(f => state.Flags.Contains(f)))
                return false;

            if (condition.ForbiddenLockedRoutes.Any(r => state.LockedRoutes.Contains(r)))
                return false;

            foreach (var kv in condition.MinGodReputation)
            {
                var rep = state.GodReputation.TryGetValue(kv.Key, out var value) ? value : DefaultReputation;
                if (rep < kv.Value) return false;
            }

            foreach (var kv in condition.MaxGodReputation)
            {
                var rep = state.GodReputation.TryGetValue(kv.Key, out var value) ? value : DefaultReputation;
                if (rep > kv.Value) return false;
            }

            return true;
        }

        public static List<MoirasChoiceOption> GetAvailableOptions(MoirasTree tree, MoirasState state, HeroId heroId)
        {
            EnsureHeroAllowedInTree(tree, heroId);

            var node = tree.Nodes.FirstOrDefault(n => n.NodeId == state.CurrentNodeId)
                ?? throw new InvalidOperationException($"Nodo narrativo no encontrado: {state.CurrentNodeId}");

            return node.Options.Where(o => EvaluateCondition(o.Conditions, state, heroId)).ToList();
        }

        public static DecisionResult ApplyDecision(MoirasTree tree, MoirasState state, HeroId heroId, string optionId)
        {
            EnsureHeroAllowedInTree(tree, heroId);

            var node = tree.Nodes.FirstOrDefault(n => n.NodeId == state.CurrentNodeId)
                ?? throw new InvalidOperationException($"Nodo narrativo no encontrado: {state.CurrentNodeId}");

            var option = node.Options.FirstOrDefault(o => o.OptionId == optionId)
                ?? throw new InvalidOperationException($"Opción no encontrada: {optionId}");

            if (!EvaluateCondition(option.Conditions, state, heroId))
                throw new InvalidOperationException($"Condiciones no cumplidas para opción: {optionId}");

            if (option.Consequences != null)
            {
                foreach (var flag in option.Consequences.SetFlags) state.Flags.Add(flag);
                foreach (var flag in option.Consequences.ClearFlags) state.Flags.Remove(flag);
                // Rutas cerradas son irreversibles (UC-002): solo se agregan
                foreach (var route in option.Consequences.LockRoutes) state.LockedRoutes.Add(route);
                foreach (var ally in option.Consequences.AllyPermadeath) state.DeadAllies.Add(ally);

                foreach (var kv in option.Consequences.GodReputationDelta)
                {
                    var current = state.GodReputation.TryGetValue(kv.Key, out var value) ? value : DefaultReputation;
                    state.GodReputation[kv.Key] = Math.Clamp(current + kv.Value, MinReputation, MaxReputation);
                }
            }

            state.DecisionHistory.Add(new DecisionRecord
            {
                NodeId = node.NodeId,
                OptionId = option.OptionId,
                Sequence = state.DecisionHistory.Count + 1
            });

            if (!string.IsNullOrEmpty(option.NextNodeId))
            {
                state.CurrentNodeId = option.NextNodeId;
            }

            return new DecisionResult
            {
                ReachedEndingId = option.Consequences?.EndingId,
                IsTreeFinished = string.IsNullOrEmpty(option.NextNodeId)
            };
        }

        public static string? ResolveEnding(MoirasState state, HeroId heroId, IEnumerable<EndingRule> rules)
        {
            foreach (var rule in rules.OrderByDescending(r => r.Priority))
            {
                if (EvaluateCondition(rule.Conditions, state, heroId))
                {
                    return rule.EndingId;
                }
            }

            return null;
        }

        private static void EnsureHeroAllowedInTree(MoirasTree tree, HeroId heroId)
        {
            if (tree.HeroFilter != null && tree.HeroFilter.Count > 0 && !tree.HeroFilter.Contains(heroId))
            {
                throw new InvalidOperationException(
                    $"El árbol \"{tree.TreeId}\" no está habilitado para el héroe \"{heroId}\".");
            }
        }
    }
}
