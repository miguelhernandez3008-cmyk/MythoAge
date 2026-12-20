using System;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using OlympusReborn.Core.Domain;
using OlympusReborn.Core.Events;

namespace OlympusReborn.Networking.Coop
{
    /// <summary>
    /// Cliente C# para Lobbies Co-op 2P, Matchmaking, Handover NGO y Guerra de Facciones Olímpicas.
    /// Procesa tanto respuestas REST como eventos push de Socket.io hacia el EventBus.
    /// </summary>
    public sealed class CoopFactionsApiClient
    {
        private readonly OlympusApiClient _api;
        private readonly EventBus _eventBus;
        private readonly JsonSerializerOptions _jsonOptions = new()
        {
            PropertyNameCaseInsensitive = true,
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase
        };

        public CoopFactionsApiClient(OlympusApiClient api, EventBus eventBus)
        {
            _api = api ?? throw new ArgumentNullException(nameof(api));
            _eventBus = eventBus ?? throw new ArgumentNullException(nameof(eventBus));
        }

        public async Task<CoopLobbyDto?> CreateLobbyAsync(
            HeroId heroId,
            int level,
            int act,
            bool isPrivate = true,
            CancellationToken cancellationToken = default)
        {
            var body = JsonSerializer.Serialize(new
            {
                heroId = heroId.ToString().ToLowerInvariant(),
                level,
                act,
                isPrivate
            });

            var res = await _api.SendJsonAsync(HttpMethod.Post, "/api/v1/coop/lobbies", body, true, cancellationToken)
                .ConfigureAwait(false);
            return res.IsSuccess ? ParseLobbyEnvelope(res.RawBody) : null;
        }

        public async Task<CoopLobbyDto?> JoinLobbyAsync(
            string lobbyCode,
            HeroId heroId,
            int level,
            CancellationToken cancellationToken = default)
        {
            var body = JsonSerializer.Serialize(new
            {
                heroId = heroId.ToString().ToLowerInvariant(),
                level
            });

            var res = await _api.SendJsonAsync(
                HttpMethod.Post,
                $"/api/v1/coop/lobbies/{Uri.EscapeDataString(lobbyCode)}/join",
                body,
                true,
                cancellationToken).ConfigureAwait(false);

            return res.IsSuccess ? ParseLobbyEnvelope(res.RawBody) : null;
        }

        public async Task<CoopLobbyDto?> SetReadyAsync(
            string lobbyCode,
            bool isReady,
            HeroId? changeHero = null,
            CancellationToken cancellationToken = default)
        {
            var body = JsonSerializer.Serialize(new
            {
                isReady,
                heroId = changeHero?.ToString().ToLowerInvariant()
            });

            var res = await _api.SendJsonAsync(
                HttpMethod.Post,
                $"/api/v1/coop/lobbies/{Uri.EscapeDataString(lobbyCode)}/ready",
                body,
                true,
                cancellationToken).ConfigureAwait(false);

            return res.IsSuccess ? ParseLobbyEnvelope(res.RawBody) : null;
        }

        public async Task<CoopLobbyDto?> PublishNgoHostAsync(
            string lobbyCode,
            string? relayJoinCode,
            string? hostEndpoint,
            CancellationToken cancellationToken = default)
        {
            var body = JsonSerializer.Serialize(new { relayJoinCode, hostEndpoint });
            var res = await _api.SendJsonAsync(
                HttpMethod.Post,
                $"/api/v1/coop/lobbies/{Uri.EscapeDataString(lobbyCode)}/ngo-host",
                body,
                true,
                cancellationToken).ConfigureAwait(false);

            return res.IsSuccess ? ParseLobbyEnvelope(res.RawBody) : null;
        }

        public async Task<ApiResponse> PledgeToGodAsync(GodId godId, CancellationToken cancellationToken = default)
        {
            var body = JsonSerializer.Serialize(new { godId = godId.ToString().ToLowerInvariant() });
            return await _api.SendJsonAsync(HttpMethod.Post, "/api/v1/factions/pledge", body, true, cancellationToken)
                .ConfigureAwait(false);
        }

        public async Task<ApiResponse> ContributeWarPointsAsync(
            string sourceType,
            int basePoints,
            bool isCoopSession,
            bool patronMatchesFaction,
            CancellationToken cancellationToken = default)
        {
            var body = JsonSerializer.Serialize(new
            {
                sourceType,
                basePoints,
                isCoopSession,
                patronMatchesFaction
            });
            return await _api.SendJsonAsync(HttpMethod.Post, "/api/v1/factions/contribute", body, true, cancellationToken)
                .ConfigureAwait(false);
        }

        /// <summary>
        /// Puente receptor para eventos push emitidos por el hub Socket.io del servidor.
        /// </summary>
        public void HandleRealtimeSocketEvent(string eventName, string rawJsonPayload)
        {
            if (string.IsNullOrWhiteSpace(rawJsonPayload)) return;

            using var doc = JsonDocument.Parse(rawJsonPayload);
            var root = doc.RootElement;

            switch (eventName)
            {
                case "coop:lobby:updated":
                case "coop:matchmaking:found":
                    if (root.TryGetProperty("lobby", out var lobbyElem))
                    {
                        var lobby = JsonSerializer.Deserialize<CoopLobbyDto>(lobbyElem.GetRawText(), _jsonOptions);
                        if (lobby != null)
                        {
                            PublishLobbyEvents(lobby);
                        }
                    }
                    break;

                case "coop:ngo:session_ready":
                    var code = root.GetProperty("lobbyCode").GetString() ?? string.Empty;
                    var ngo = root.GetProperty("ngoSession");
                    _eventBus.Publish(new CoopNgoSessionReadyEvent
                    {
                        LobbyCode = code,
                        RelayJoinCode = ngo.TryGetProperty("relayJoinCode", out var rj) ? rj.GetString() : null,
                        HostEndpoint = ngo.TryGetProperty("hostEndpoint", out var he) ? he.GetString() : null,
                        TickRateHz = ngo.GetProperty("tickRateHz").GetInt32(),
                        BossHpMultiplier = (float)ngo.GetProperty("bossHpMultiplier").GetDouble()
                    });
                    break;

                case "factions:standings_updated":
                    var seasonCode = root.GetProperty("season").GetProperty("seasonCode").GetString() ?? string.Empty;
                    var totalPts = root.GetProperty("totalGlobalPoints").GetInt32();
                    string? leadingGod = null;
                    if (root.TryGetProperty("standings", out var st) && st.GetArrayLength() > 0)
                    {
                        leadingGod = st[0].GetProperty("godId").GetString();
                    }

                    _eventBus.Publish(new FactionStandingsUpdatedEvent
                    {
                        SeasonCode = seasonCode,
                        LeadingGodId = leadingGod,
                        TotalGlobalPoints = totalPts
                    });
                    break;
            }
        }

        private CoopLobbyDto? ParseLobbyEnvelope(string rawJson)
        {
            using var doc = JsonDocument.Parse(rawJson);
            if (!doc.RootElement.TryGetProperty("lobby", out var lobbyElem))
                return null;

            var lobby = JsonSerializer.Deserialize<CoopLobbyDto>(lobbyElem.GetRawText(), _jsonOptions);
            if (lobby != null)
            {
                PublishLobbyEvents(lobby);
            }
            return lobby;
        }

        private void PublishLobbyEvents(CoopLobbyDto lobby)
        {
            _eventBus.Publish(new CoopLobbyUpdatedEvent
            {
                LobbyCode = lobby.LobbyCode,
                Status = lobby.Status,
                MemberCount = lobby.Members.Count
            });

            if (lobby.Status == "in_combat" && lobby.NgoSession != null)
            {
                _eventBus.Publish(new CoopNgoSessionReadyEvent
                {
                    LobbyCode = lobby.LobbyCode,
                    RelayJoinCode = lobby.NgoSession.RelayJoinCode,
                    HostEndpoint = lobby.NgoSession.HostEndpoint,
                    TickRateHz = lobby.NgoSession.TickRateHz,
                    BossHpMultiplier = lobby.NgoSession.BossHpMultiplier
                });
            }
        }
    }
}
