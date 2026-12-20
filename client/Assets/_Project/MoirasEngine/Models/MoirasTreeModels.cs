using System;
using System.Collections.Generic;
using OlympusReborn.Core.Domain;

namespace OlympusReborn.MoirasEngine.Models
{
    public enum NarrativeNodeType
    {
        Dialogue,
        CriticalDecision,
        Oracle,
        Ending
    }

    [Serializable]
    public sealed class MoirasCondition
    {
        public List<string> RequiredFlags = new();
        public List<string> ForbiddenFlags = new();
        public List<string> ForbiddenLockedRoutes = new();
        public Dictionary<GodId, int> MinGodReputation = new();
        public Dictionary<GodId, int> MaxGodReputation = new();
        public List<HeroId> AllowedHeroes = new();
    }

    [Serializable]
    public sealed class MoirasConsequence
    {
        public List<string> SetFlags = new();
        public List<string> ClearFlags = new();
        public List<string> LockRoutes = new();
        public Dictionary<GodId, int> GodReputationDelta = new();
        public List<string> AllyPermadeath = new();
        public string? EndingId;
    }

    [Serializable]
    public sealed class MoirasChoiceOption
    {
        public string OptionId = string.Empty;
        public string TextKey = string.Empty;
        public string? NextNodeId;
        public MoirasCondition? Conditions;
        public MoirasConsequence? Consequences;
    }

    [Serializable]
    public sealed class MoirasNarrativeNode
    {
        public string NodeId = string.Empty;
        public NarrativeNodeType Type;
        public string SpeakerKey = string.Empty;
        public string DialogueKey = string.Empty;
        public List<MoirasChoiceOption> Options = new();
    }

    [Serializable]
    public sealed class MoirasTree
    {
        public string Version = "1.0.0";
        public string TreeId = string.Empty;
        public int Act = 1;
        public List<HeroId> HeroFilter = new();
        public string EntryNodeId = string.Empty;
        public List<MoirasNarrativeNode> Nodes = new();
    }

    [Serializable]
    public sealed class EndingRule
    {
        public string EndingId = string.Empty;
        public int Priority;
        public string Category = string.Empty;
        public MoirasCondition? Conditions;
    }
}
