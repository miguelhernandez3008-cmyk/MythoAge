using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using OlympusReborn.Core.Domain;
using OlympusReborn.MoirasEngine.Models;

namespace OlympusReborn.Persistence
{
    [Serializable]
    public sealed class InventoryItemEntry
    {
        public string ItemId { get; set; } = string.Empty;
        public string Rarity { get; set; } = "comun";
        public int Quantity { get; set; } = 1;
        public bool Equipped { get; set; }
    }

    [Serializable]
    public sealed class InventorySnapshot
    {
        public int MaxSlots { get; set; } = 60;
        public List<InventoryItemEntry> Items { get; set; } = new();
    }

    [Serializable]
    public sealed class EntitlementsSnapshot
    {
        public HashSet<string> UnlockedDlcs { get; set; } = new();
        public HashSet<string> DiscoveredEndings { get; set; } = new();
        public HashSet<string> Achievements { get; set; } = new();

        public void MergeAdditive(EntitlementsSnapshot? other)
        {
            if (other == null) return;
            foreach (var dlc in other.UnlockedDlcs) UnlockedDlcs.Add(dlc);
            foreach (var ending in other.DiscoveredEndings) DiscoveredEndings.Add(ending);
            foreach (var ach in other.Achievements) Achievements.Add(ach);
        }
    }

    [Serializable]
    public sealed class SaveSlotSnapshot
    {
        public string SchemaVersion { get; set; } = "1.0.0";
        public string SaveId { get; set; } = string.Empty;
        public int Revision { get; set; }
        public int BaseRevision { get; set; }
        public string? ServerUpdatedAt { get; set; }
        public string DeviceId { get; set; } = "local-device";
        public string Platform { get; set; } = "pc";
        public HeroId HeroId { get; set; }
        public int Level { get; set; } = 1;
        public int Xp { get; set; }
        public int Act { get; set; } = 1;
        public HeroStats Stats { get; set; }
        public List<string> UnlockedSkills { get; set; } = new();
        public MoirasState MoirasState { get; set; } = new();
        public InventorySnapshot Inventory { get; set; } = new();
        public EntitlementsSnapshot Entitlements { get; set; } = new();
        public bool HasPendingOfflineChanges { get; set; }
    }

    /// <summary>
    /// Abstracción offline-first (cifrado AES-256 / SQLCipher en dispositivo) con sincronización delta al backend.
    /// </summary>
    public interface ISaveRepository
    {
        Task<SaveSlotSnapshot?> LoadAsync(string saveId, CancellationToken cancellationToken = default);
        Task SaveLocalAsync(SaveSlotSnapshot snapshot, CancellationToken cancellationToken = default);
        Task MarkSyncedAsync(string saveId, int newRevision, string serverUpdatedAt, CancellationToken cancellationToken = default);
        Task<IReadOnlyList<string>> ListSaveIdsAsync(CancellationToken cancellationToken = default);
    }
}
