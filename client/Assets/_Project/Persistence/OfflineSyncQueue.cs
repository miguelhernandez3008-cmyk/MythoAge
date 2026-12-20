using System.Collections.Generic;
using System.Linq;

namespace OlympusReborn.Persistence
{
    /// <summary>
    /// Cola deduplicada de partidas modificadas en modo offline pendientes de push al servidor.
    /// </summary>
    public sealed class OfflineSyncQueue
    {
        private readonly LinkedList<string> _orderedSaveIds = new();
        private readonly HashSet<string> _queuedSet = new();
        private readonly object _gate = new();

        public int PendingCount
        {
            get
            {
                lock (_gate) return _orderedSaveIds.Count;
            }
        }

        public void Enqueue(string saveId)
        {
            if (string.IsNullOrWhiteSpace(saveId)) return;

            lock (_gate)
            {
                if (_queuedSet.Add(saveId))
                {
                    _orderedSaveIds.AddLast(saveId);
                }
            }
        }

        public IReadOnlyList<string> SnapshotPendingIds()
        {
            lock (_gate)
            {
                return _orderedSaveIds.ToList();
            }
        }

        public void AcknowledgeSynced(string saveId)
        {
            lock (_gate)
            {
                if (_queuedSet.Remove(saveId))
                {
                    _orderedSaveIds.Remove(saveId);
                }
            }
        }
    }
}
