using System.Threading;
using System.Threading.Tasks;
using OlympusReborn.Core.Domain;
using OlympusReborn.MoirasEngine.Models;

namespace OlympusReborn.Persistence
{
    public sealed class SaveSlotSnapshot
    {
        public string SaveId { get; set; } = string.Empty;
        public int Revision { get; set; }
        public int BaseRevision { get; set; }
        public string? ServerUpdatedAt { get; set; }
        public HeroId HeroId { get; set; }
        public int Level { get; set; } = 1;
        public int Xp { get; set; }
        public int Act { get; set; } = 1;
        public HeroStats Stats { get; set; }
        public MoirasState MoirasState { get; set; } = new();
    }

    /// <summary>
    /// Abstracción offline-first (SQLite + SQLCipher en dispositivo) con sincronización delta al backend.
    /// </summary>
    public interface ISaveRepository
    {
        Task<SaveSlotSnapshot?> LoadAsync(string saveId, CancellationToken cancellationToken = default);
        Task SaveLocalAsync(SaveSlotSnapshot snapshot, CancellationToken cancellationToken = default);
        Task MarkSyncedAsync(string saveId, int newRevision, string serverUpdatedAt, CancellationToken cancellationToken = default);
    }
}
