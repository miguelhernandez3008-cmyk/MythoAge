using System;
using System.Collections.Generic;
using OlympusReborn.Core.Domain;

namespace OlympusReborn.MoirasEngine.Models
{
    [Serializable]
    public sealed class DecisionRecord
    {
        public string NodeId = string.Empty;
        public string OptionId = string.Empty;
        public int Sequence;
    }

    /// <summary>
    /// Estado persistente del Moiras Engine sincronizado entre SQLite local y PostgreSQL JSONB.
    /// </summary>
    [Serializable]
    public sealed class MoirasState
    {
        public string CurrentNodeId = string.Empty;
        public HashSet<string> Flags = new();
        public HashSet<string> LockedRoutes = new();
        public HashSet<string> DeadAllies = new();
        public Dictionary<GodId, int> GodReputation = CreateDefaultReputation();
        public List<DecisionRecord> DecisionHistory = new();

        public static Dictionary<GodId, int> CreateDefaultReputation()
        {
            var rep = new Dictionary<GodId, int>(12);
            foreach (GodId god in Enum.GetValues(typeof(GodId)))
            {
                rep[god] = 50;
            }
            return rep;
        }
    }
}
