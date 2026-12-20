using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using OlympusReborn.Core.Domain;
using OlympusReborn.Core.Events;
using OlympusReborn.MoirasEngine.Models;
using OlympusReborn.Persistence;

namespace OlympusReborn.Networking
{
    public enum ConflictResolutionStrategy
    {
        KeepServer,
        KeepClient
    }

    public enum SyncOutcomeStatus
    {
        Synced,
        ConflictDetected,
        OfflineDeferred,
        NotFoundLocally
    }

    public sealed class SyncOutcome
    {
        public SyncOutcomeStatus Status { get; init; }
        public int? NewRevision { get; init; }
        public string? ConflictReason { get; init; }
    }

    /// <summary>
    /// Orquestador de sincronización offline -> online (ADR-001 §5 / RF-021):
    /// - Versionado lógico monotónico (baseRevision -> revision)
    /// - Merge aditivo garantizado en entitlements (DLCs, finales descubiertos, logros)
    /// - Detección y resolución explícita de 409 Conflict (keep_server | keep_client)
    /// </summary>
    public sealed class SaveSyncCoordinator
    {
        private readonly ISaveRepository _repository;
        private readonly OfflineSyncQueue _queue;
        private readonly OlympusApiClient _apiClient;
        private readonly EventBus _eventBus;

        public SaveSyncCoordinator(
            ISaveRepository repository,
            OfflineSyncQueue queue,
            OlympusApiClient apiClient,
            EventBus eventBus)
        {
            _repository = repository ?? throw new ArgumentNullException(nameof(repository));
            _queue = queue ?? throw new ArgumentNullException(nameof(queue));
            _apiClient = apiClient ?? throw new ArgumentNullException(nameof(apiClient));
            _eventBus = eventBus ?? throw new ArgumentNullException(nameof(eventBus));
        }

        public async Task SaveProgressOfflineFirstAsync(
            SaveSlotSnapshot snapshot,
            CancellationToken cancellationToken = default)
        {
            await _repository.SaveLocalAsync(snapshot, cancellationToken).ConfigureAwait(false);
            _queue.Enqueue(snapshot.SaveId);
        }

        public async Task<SyncOutcome> PushSaveAsync(
            string saveId,
            bool forceKeepClient = false,
            CancellationToken cancellationToken = default)
        {
            var local = await _repository.LoadAsync(saveId, cancellationToken).ConfigureAwait(false);
            if (local == null)
            {
                return new SyncOutcome { Status = SyncOutcomeStatus.NotFoundLocally };
            }

            if (!_apiClient.IsAuthenticated)
            {
                _queue.Enqueue(saveId);
                return new SyncOutcome { Status = SyncOutcomeStatus.OfflineDeferred };
            }

            var jsonPayload = BuildPushJsonPayload(local, forceKeepClient ? "keep_client" : null);

            ApiResponse response;
            try
            {
                response = await _apiClient.SendJsonAsync(
                    HttpMethod.Post,
                    $"/api/v1/sync/saves/{Uri.EscapeDataString(saveId)}/push",
                    jsonPayload,
                    retryOnUnauthorized: true,
                    cancellationToken).ConfigureAwait(false);
            }
            catch (HttpRequestException)
            {
                _queue.Enqueue(saveId);
                return new SyncOutcome { Status = SyncOutcomeStatus.OfflineDeferred };
            }

            if (response.StatusCode == HttpStatusCode.Conflict)
            {
                using var conflictDoc = JsonDocument.Parse(response.RawBody);
                var root = conflictDoc.RootElement;
                var reason = root.TryGetProperty("reason", out var rProp) ? rProp.GetString() ?? "Conflicto 409" : "Conflicto 409";
                var serverRevision = root.GetProperty("serverSave").GetProperty("revision").GetInt32();

                // Aplicar merge aditivo local inmediato de entitlements fusionados por el servidor
                if (root.TryGetProperty("mergedEntitlements", out var mergedEnt))
                {
                    MergeServerEntitlementsIntoSnapshot(local, mergedEnt);
                    await _repository.SaveLocalAsync(local, cancellationToken).ConfigureAwait(false);
                }

                _eventBus.Publish(new SaveConflictDetectedEvent
                {
                    SaveId = saveId,
                    LocalBaseRevision = local.BaseRevision,
                    ServerRevision = serverRevision,
                    Reason = reason
                });

                return new SyncOutcome
                {
                    Status = SyncOutcomeStatus.ConflictDetected,
                    ConflictReason = reason
                };
            }

            if (!response.IsSuccess)
            {
                _queue.Enqueue(saveId);
                return new SyncOutcome { Status = SyncOutcomeStatus.OfflineDeferred };
            }

            using var okDoc = JsonDocument.Parse(response.RawBody);
            var saveElem = okDoc.RootElement.GetProperty("save");
            var newRev = saveElem.GetProperty("revision").GetInt32();
            var serverUpdatedAt = saveElem.GetProperty("serverUpdatedAt").GetString() ?? DateTime.UtcNow.ToString("O");

            if (okDoc.RootElement.TryGetProperty("entitlements", out var entElem))
            {
                MergeServerEntitlementsIntoSnapshot(local, entElem);
                await _repository.SaveLocalAsync(local, cancellationToken).ConfigureAwait(false);
            }

            await _repository.MarkSyncedAsync(saveId, newRev, serverUpdatedAt, cancellationToken).ConfigureAwait(false);
            _queue.AcknowledgeSynced(saveId);

            _eventBus.Publish(new SaveSyncedEvent
            {
                SaveId = saveId,
                NewRevision = newRev,
                ServerUpdatedAt = serverUpdatedAt
            });

            return new SyncOutcome
            {
                Status = SyncOutcomeStatus.Synced,
                NewRevision = newRev
            };
        }

        public async Task<SyncOutcome> ResolveConflictAsync(
            string saveId,
            ConflictResolutionStrategy strategy,
            CancellationToken cancellationToken = default)
        {
            if (strategy == ConflictResolutionStrategy.KeepClient)
            {
                return await PushSaveAsync(saveId, forceKeepClient: true, cancellationToken).ConfigureAwait(false);
            }

            // KeepServer: descargar snapshot remoto preservando merge aditivo de entitlements
            var local = await _repository.LoadAsync(saveId, cancellationToken).ConfigureAwait(false);
            var res = await _apiClient.SendJsonAsync(
                HttpMethod.Get,
                $"/api/v1/sync/saves/{Uri.EscapeDataString(saveId)}",
                jsonBody: null,
                retryOnUnauthorized: true,
                cancellationToken).ConfigureAwait(false);

            if (!res.IsSuccess || local == null)
            {
                return new SyncOutcome { Status = SyncOutcomeStatus.OfflineDeferred };
            }

            using var doc = JsonDocument.Parse(res.RawBody);
            var serverSave = doc.RootElement.GetProperty("save");
            var serverRev = serverSave.GetProperty("revision").GetInt32();
            var serverTime = serverSave.GetProperty("serverUpdatedAt").GetString() ?? DateTime.UtcNow.ToString("O");

            if (doc.RootElement.TryGetProperty("entitlements", out var entElem))
            {
                MergeServerEntitlementsIntoSnapshot(local, entElem);
            }

            ApplyServerSaveSnapshot(local, serverSave);
            await _repository.SaveLocalAsync(local, cancellationToken).ConfigureAwait(false);
            await _repository.MarkSyncedAsync(saveId, serverRev, serverTime, cancellationToken).ConfigureAwait(false);
            _queue.AcknowledgeSynced(saveId);

            _eventBus.Publish(new SaveSyncedEvent
            {
                SaveId = saveId,
                NewRevision = serverRev,
                ServerUpdatedAt = serverTime
            });

            return new SyncOutcome
            {
                Status = SyncOutcomeStatus.Synced,
                NewRevision = serverRev
            };
        }

        private static void MergeServerEntitlementsIntoSnapshot(SaveSlotSnapshot snapshot, JsonElement entElem)
        {
            if (entElem.TryGetProperty("unlockedDlcs", out var dlcs))
            {
                foreach (var item in dlcs.EnumerateArray())
                {
                    var val = item.GetString();
                    if (!string.IsNullOrEmpty(val)) snapshot.Entitlements.UnlockedDlcs.Add(val);
                }
            }

            if (entElem.TryGetProperty("discoveredEndings", out var endings))
            {
                foreach (var item in endings.EnumerateArray())
                {
                    var val = item.GetString();
                    if (!string.IsNullOrEmpty(val)) snapshot.Entitlements.DiscoveredEndings.Add(val);
                }
            }

            if (entElem.TryGetProperty("achievements", out var achievements))
            {
                foreach (var item in achievements.EnumerateArray())
                {
                    var val = item.GetString();
                    if (!string.IsNullOrEmpty(val)) snapshot.Entitlements.Achievements.Add(val);
                }
            }
        }

        private static void ApplyServerSaveSnapshot(SaveSlotSnapshot local, JsonElement serverSave)
        {
            if (serverSave.TryGetProperty("hero", out var heroElem))
            {
                if (heroElem.TryGetProperty("heroId", out var hid) &&
                    Enum.TryParse<HeroId>(hid.GetString(), ignoreCase: true, out var parsedHero))
                {
                    local.HeroId = parsedHero;
                }

                local.Level = heroElem.GetProperty("level").GetInt32();
                local.Xp = heroElem.GetProperty("xp").GetInt32();
                local.Act = heroElem.GetProperty("act").GetInt32();

                if (heroElem.TryGetProperty("stats", out var statsElem))
                {
                    local.Stats = new HeroStats
                    {
                        ATK = statsElem.GetProperty("ATK").GetInt32(),
                        DEF = statsElem.GetProperty("DEF").GetInt32(),
                        AGI = statsElem.GetProperty("AGI").GetInt32(),
                        INT = statsElem.GetProperty("INT").GetInt32(),
                        DIV = statsElem.GetProperty("DIV").GetInt32()
                    };
                }

                if (heroElem.TryGetProperty("unlockedSkills", out var skillsElem))
                {
                    local.UnlockedSkills.Clear();
                    foreach (var sk in skillsElem.EnumerateArray())
                    {
                        var val = sk.GetString();
                        if (!string.IsNullOrEmpty(val)) local.UnlockedSkills.Add(val);
                    }
                }
            }

            if (serverSave.TryGetProperty("moirasState", out var moirasElem))
            {
                var nextMoiras = new MoirasState
                {
                    CurrentNodeId = moirasElem.GetProperty("currentNodeId").GetString() ?? string.Empty
                };

                if (moirasElem.TryGetProperty("flags", out var flags))
                {
                    foreach (var f in flags.EnumerateArray())
                    {
                        var val = f.GetString();
                        if (!string.IsNullOrEmpty(val)) nextMoiras.Flags.Add(val);
                    }
                }

                if (moirasElem.TryGetProperty("lockedRoutes", out var locks))
                {
                    foreach (var r in locks.EnumerateArray())
                    {
                        var val = r.GetString();
                        if (!string.IsNullOrEmpty(val)) nextMoiras.LockedRoutes.Add(val);
                    }
                }

                if (moirasElem.TryGetProperty("deadAllies", out var dead))
                {
                    foreach (var a in dead.EnumerateArray())
                    {
                        var val = a.GetString();
                        if (!string.IsNullOrEmpty(val)) nextMoiras.DeadAllies.Add(val);
                    }
                }

                if (moirasElem.TryGetProperty("godReputation", out var repElem) && repElem.ValueKind == JsonValueKind.Object)
                {
                    foreach (var prop in repElem.EnumerateObject())
                    {
                        if (Enum.TryParse<GodId>(prop.Name, ignoreCase: true, out var godId))
                        {
                            nextMoiras.GodReputation[godId] = prop.Value.GetInt32();
                        }
                    }
                }

                if (moirasElem.TryGetProperty("decisionHistory", out var histElem))
                {
                    foreach (var rec in histElem.EnumerateArray())
                    {
                        nextMoiras.DecisionHistory.Add(new DecisionRecord
                        {
                            NodeId = rec.GetProperty("nodeId").GetString() ?? string.Empty,
                            OptionId = rec.GetProperty("optionId").GetString() ?? string.Empty,
                            Sequence = rec.GetProperty("sequence").GetInt32()
                        });
                    }
                }

                local.MoirasState = nextMoiras;
            }

            if (serverSave.TryGetProperty("inventory", out var invElem))
            {
                var nextInv = new InventorySnapshot
                {
                    MaxSlots = invElem.TryGetProperty("maxSlots", out var ms) ? ms.GetInt32() : 60
                };

                if (invElem.TryGetProperty("items", out var itemsElem))
                {
                    foreach (var item in itemsElem.EnumerateArray())
                    {
                        nextInv.Items.Add(new InventoryItemEntry
                        {
                            ItemId = item.GetProperty("itemId").GetString() ?? string.Empty,
                            Rarity = item.GetProperty("rarity").GetString() ?? "comun",
                            Quantity = item.GetProperty("quantity").GetInt32(),
                            Equipped = item.TryGetProperty("equipped", out var eq) && eq.GetBoolean()
                        });
                    }
                }

                local.Inventory = nextInv;
            }
        }

        private static string BuildPushJsonPayload(SaveSlotSnapshot s, string? resolution)
        {
            var godRep = new Dictionary<string, int>();
            foreach (GodId god in Enum.GetValues(typeof(GodId)))
            {
                var key = god.ToString().ToLowerInvariant();
                godRep[key] = s.MoirasState.GodReputation.TryGetValue(god, out var rep) ? rep : 50;
            }

            var payload = new Dictionary<string, object?>
            {
                ["schemaVersion"] = s.SchemaVersion,
                ["baseRevision"] = s.BaseRevision,
                ["deviceId"] = s.DeviceId,
                ["platform"] = s.Platform,
                ["hero"] = new
                {
                    heroId = s.HeroId.ToString().ToLowerInvariant(),
                    level = s.Level,
                    xp = s.Xp,
                    act = s.Act,
                    stats = new
                    {
                        s.Stats.ATK,
                        s.Stats.DEF,
                        s.Stats.AGI,
                        s.Stats.INT,
                        s.Stats.DIV
                    },
                    unlockedSkills = s.UnlockedSkills
                },
                ["moirasState"] = new
                {
                    currentNodeId = s.MoirasState.CurrentNodeId,
                    flags = s.MoirasState.Flags.ToArray(),
                    lockedRoutes = s.MoirasState.LockedRoutes.ToArray(),
                    deadAllies = s.MoirasState.DeadAllies.ToArray(),
                    godReputation = godRep,
                    decisionHistory = s.MoirasState.DecisionHistory.Select(d => new
                    {
                        nodeId = d.NodeId,
                        optionId = d.OptionId,
                        sequence = d.Sequence
                    }).ToArray()
                },
                ["inventory"] = new
                {
                    maxSlots = s.Inventory.MaxSlots,
                    items = s.Inventory.Items.Select(i => new
                    {
                        itemId = i.ItemId,
                        rarity = i.Rarity,
                        quantity = i.Quantity,
                        equipped = i.Equipped
                    }).ToArray()
                },
                ["entitlements"] = new
                {
                    unlockedDlcs = s.Entitlements.UnlockedDlcs.ToArray(),
                    discoveredEndings = s.Entitlements.DiscoveredEndings.ToArray(),
                    achievements = s.Entitlements.Achievements.ToArray()
                }
            };

            if (!string.IsNullOrEmpty(resolution))
            {
                payload["resolution"] = resolution;
            }

            return JsonSerializer.Serialize(payload);
        }
    }
}
