using System;
using System.Collections.Generic;
using System.Text.Json;
using OlympusReborn.Core.Domain;
using OlympusReborn.MoirasEngine.Models;

namespace OlympusReborn.MoirasEngine
{
    /// <summary>
    /// Deserializador determinista de archivos *.moiras.json y endings.json hacia modelos C#,
    /// traduciendo snake_case ("critical_decision") y claves en minúsculas (GodId/HeroId) a enums tipados.
    /// </summary>
    public static class MoirasTreeJsonLoader
    {
        public static MoirasTree ParseTree(string rawJson)
        {
            if (string.IsNullOrWhiteSpace(rawJson))
                throw new ArgumentException("El JSON del árbol Moiras no puede estar vacío.", nameof(rawJson));

            using var doc = JsonDocument.Parse(rawJson);
            var root = doc.RootElement;

            var tree = new MoirasTree
            {
                Version = root.TryGetProperty("version", out var v) ? v.GetString() ?? "1.0.0" : "1.0.0",
                TreeId = root.GetProperty("treeId").GetString() ?? string.Empty,
                Act = root.GetProperty("act").GetInt32(),
                EntryNodeId = root.GetProperty("entryNodeId").GetString() ?? string.Empty
            };

            if (root.TryGetProperty("heroFilter", out var hf) && hf.ValueKind == JsonValueKind.Array)
            {
                foreach (var heroElem in hf.EnumerateArray())
                {
                    if (TryParseHeroId(heroElem.GetString(), out var heroId))
                    {
                        tree.HeroFilter.Add(heroId);
                    }
                }
            }

            foreach (var nodeElem in root.GetProperty("nodes").EnumerateArray())
            {
                var node = new MoirasNarrativeNode
                {
                    NodeId = nodeElem.GetProperty("nodeId").GetString() ?? string.Empty,
                    Type = ParseNodeType(nodeElem.GetProperty("type").GetString()),
                    SpeakerKey = nodeElem.GetProperty("speakerKey").GetString() ?? string.Empty,
                    DialogueKey = nodeElem.GetProperty("dialogueKey").GetString() ?? string.Empty
                };

                foreach (var optElem in nodeElem.GetProperty("options").EnumerateArray())
                {
                    var opt = new MoirasChoiceOption
                    {
                        OptionId = optElem.GetProperty("optionId").GetString() ?? string.Empty,
                        TextKey = optElem.GetProperty("textKey").GetString() ?? string.Empty,
                        NextNodeId = optElem.TryGetProperty("nextNodeId", out var nxt) && nxt.ValueKind == JsonValueKind.String
                            ? nxt.GetString()
                            : null,
                        Conditions = optElem.TryGetProperty("conditions", out var condElem) && condElem.ValueKind == JsonValueKind.Object
                            ? ParseCondition(condElem)
                            : null,
                        Consequences = optElem.TryGetProperty("consequences", out var consElem) && consElem.ValueKind == JsonValueKind.Object
                            ? ParseConsequence(consElem)
                            : null
                    };
                    node.Options.Add(opt);
                }

                tree.Nodes.Add(node);
            }

            return tree;
        }

        public static List<EndingRule> ParseEndingsCatalog(string rawJson)
        {
            if (string.IsNullOrWhiteSpace(rawJson))
                throw new ArgumentException("El JSON de finales no puede estar vacío.", nameof(rawJson));

            using var doc = JsonDocument.Parse(rawJson);
            var list = new List<EndingRule>();

            foreach (var elem in doc.RootElement.GetProperty("endings").EnumerateArray())
            {
                list.Add(new EndingRule
                {
                    EndingId = elem.GetProperty("endingId").GetString() ?? string.Empty,
                    Priority = elem.GetProperty("priority").GetInt32(),
                    Category = elem.TryGetProperty("category", out var cat) ? cat.GetString() ?? string.Empty : string.Empty,
                    Conditions = elem.TryGetProperty("conditions", out var cond) && cond.ValueKind == JsonValueKind.Object
                        ? ParseCondition(cond)
                        : null
                });
            }

            return list;
        }

        private static NarrativeNodeType ParseNodeType(string? rawType)
        {
            return rawType switch
            {
                "critical_decision" => NarrativeNodeType.CriticalDecision,
                "oracle" => NarrativeNodeType.Oracle,
                "ending" => NarrativeNodeType.Ending,
                _ => NarrativeNodeType.Dialogue
            };
        }

        private static MoirasCondition ParseCondition(JsonElement elem)
        {
            var cond = new MoirasCondition();

            ReadStringList(elem, "requiredFlags", cond.RequiredFlags);
            ReadStringList(elem, "forbiddenFlags", cond.ForbiddenFlags);
            ReadStringList(elem, "forbiddenLockedRoutes", cond.ForbiddenLockedRoutes);

            if (elem.TryGetProperty("allowedHeroes", out var heroes) && heroes.ValueKind == JsonValueKind.Array)
            {
                foreach (var h in heroes.EnumerateArray())
                {
                    if (TryParseHeroId(h.GetString(), out var heroId))
                        cond.AllowedHeroes.Add(heroId);
                }
            }

            ReadGodDictionary(elem, "minGodReputation", cond.MinGodReputation);
            ReadGodDictionary(elem, "maxGodReputation", cond.MaxGodReputation);

            return cond;
        }

        private static MoirasConsequence ParseConsequence(JsonElement elem)
        {
            var cons = new MoirasConsequence();

            ReadStringList(elem, "setFlags", cons.SetFlags);
            ReadStringList(elem, "clearFlags", cons.ClearFlags);
            ReadStringList(elem, "lockRoutes", cons.LockRoutes);
            ReadStringList(elem, "allyPermadeath", cons.AllyPermadeath);
            ReadGodDictionary(elem, "godReputationDelta", cons.GodReputationDelta);

            if (elem.TryGetProperty("endingId", out var eid) && eid.ValueKind == JsonValueKind.String)
            {
                cons.EndingId = eid.GetString();
            }

            return cons;
        }

        private static void ReadStringList(JsonElement parent, string propName, List<string> target)
        {
            if (!parent.TryGetProperty(propName, out var arr) || arr.ValueKind != JsonValueKind.Array)
                return;

            foreach (var item in arr.EnumerateArray())
            {
                var val = item.GetString();
                if (!string.IsNullOrEmpty(val))
                    target.Add(val);
            }
        }

        private static void ReadGodDictionary(JsonElement parent, string propName, Dictionary<GodId, int> target)
        {
            if (!parent.TryGetProperty(propName, out var obj) || obj.ValueKind != JsonValueKind.Object)
                return;

            foreach (var prop in obj.EnumerateObject())
            {
                if (Enum.TryParse<GodId>(prop.Name, ignoreCase: true, out var godId))
                {
                    target[godId] = prop.Value.GetInt32();
                }
            }
        }

        private static bool TryParseHeroId(string? raw, out HeroId heroId)
        {
            if (!string.IsNullOrEmpty(raw) && Enum.TryParse(raw, ignoreCase: true, out heroId))
                return true;

            heroId = HeroId.Heracles;
            return false;
        }
    }
}
