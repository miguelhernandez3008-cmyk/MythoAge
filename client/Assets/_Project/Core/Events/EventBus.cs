using System;
using System.Collections.Generic;

namespace OlympusReborn.Core.Events
{
    public interface IGameEvent { }

    public readonly struct SaveSyncedEvent : IGameEvent
    {
        public string SaveId { get; init; }
        public int NewRevision { get; init; }
        public string ServerUpdatedAt { get; init; }
    }

    public readonly struct SaveConflictDetectedEvent : IGameEvent
    {
        public string SaveId { get; init; }
        public int LocalBaseRevision { get; init; }
        public int ServerRevision { get; init; }
        public string Reason { get; init; }
    }

    public readonly struct NarrativeDecisionAppliedEvent : IGameEvent
    {
        public string TreeId { get; init; }
        public string NodeId { get; init; }
        public string OptionId { get; init; }
        public string? ReachedEndingId { get; init; }
    }

    public readonly struct CoopLobbyUpdatedEvent : IGameEvent
    {
        public string LobbyCode { get; init; }
        public string Status { get; init; }
        public int MemberCount { get; init; }
    }

    public readonly struct CoopNgoSessionReadyEvent : IGameEvent
    {
        public string LobbyCode { get; init; }
        public string? RelayJoinCode { get; init; }
        public string? HostEndpoint { get; init; }
        public int TickRateHz { get; init; }
        public float BossHpMultiplier { get; init; }
    }

    public readonly struct FactionStandingsUpdatedEvent : IGameEvent
    {
        public string SeasonCode { get; init; }
        public string? LeadingGodId { get; init; }
        public int TotalGlobalPoints { get; init; }
    }

    /// <summary>
    /// Bus de eventos tipado para desacoplar UI Toolkit, Combate, Moiras Engine y Sincronización.
    /// </summary>
    public sealed class EventBus
    {
        private readonly Dictionary<Type, List<Delegate>> _subscribers = new();
        private readonly object _gate = new();

        public void Subscribe<TEvent>(Action<TEvent> handler) where TEvent : IGameEvent
        {
            if (handler == null) throw new ArgumentNullException(nameof(handler));

            lock (_gate)
            {
                var key = typeof(TEvent);
                if (!_subscribers.TryGetValue(key, out var list))
                {
                    list = new List<Delegate>();
                    _subscribers[key] = list;
                }

                if (!list.Contains(handler))
                {
                    list.Add(handler);
                }
            }
        }

        public void Unsubscribe<TEvent>(Action<TEvent> handler) where TEvent : IGameEvent
        {
            if (handler == null) return;

            lock (_gate)
            {
                if (_subscribers.TryGetValue(typeof(TEvent), out var list))
                {
                    list.Remove(handler);
                }
            }
        }

        public void Publish<TEvent>(TEvent gameEvent) where TEvent : IGameEvent
        {
            Delegate[] snapshot;
            lock (_gate)
            {
                if (!_subscribers.TryGetValue(typeof(TEvent), out var list) || list.Count == 0)
                    return;

                snapshot = list.ToArray();
            }

            for (var i = 0; i < snapshot.Length; i++)
            {
                ((Action<TEvent>)snapshot[i]).Invoke(gameEvent);
            }
        }
    }
}
