using System;
using System.Collections.Generic;

namespace OlympusReborn.Networking.Coop
{
    [Serializable]
    public sealed class CoopMemberDto
    {
        public string PlayerId { get; set; } = string.Empty;
        public string DisplayName { get; set; } = string.Empty;
        public string HeroId { get; set; } = string.Empty;
        public int Level { get; set; } = 1;
        public bool IsHost { get; set; }
        public bool IsReady { get; set; }
    }

    [Serializable]
    public sealed class NgoTransportSessionDto
    {
        public string Protocol { get; set; } = "udp_ngo";
        public string? RelayJoinCode { get; set; }
        public string? HostEndpoint { get; set; }
        public int TickRateHz { get; set; } = 60;
        public int MaxTargetRttMs { get; set; } = 150;
        public float BossHpMultiplier { get; set; } = 1.65f;
    }

    [Serializable]
    public sealed class CoopLobbyDto
    {
        public string LobbyCode { get; set; } = string.Empty;
        public int Act { get; set; } = 1;
        public bool IsPrivate { get; set; } = true;
        public string Status { get; set; } = "waiting";
        public List<CoopMemberDto> Members { get; set; } = new();
        public NgoTransportSessionDto? NgoSession { get; set; }
    }

    [Serializable]
    public sealed class GodStandingDto
    {
        public int Rank { get; set; }
        public string GodId { get; set; } = string.Empty;
        public int TotalPoints { get; set; }
        public float SharePercent { get; set; }
        public bool LeadingBlessingActive { get; set; }
    }

    [Serializable]
    public sealed class FactionStandingsDto
    {
        public string SeasonCode { get; set; } = string.Empty;
        public int TotalGlobalPoints { get; set; }
        public List<GodStandingDto> Standings { get; set; } = new();
    }

    /// <summary>
    /// Snapshot binario compacto a 60 Hz para replicación de combate 2P sobre Unity Netcode (NGO / UDP).
    /// </summary>
    public struct NgoHeroTickSnapshot
    {
        public uint Tick;
        public byte PlayerSlot; // 0 = Host, 1 = Guest
        public float PosX;
        public float PosY;
        public float PosZ;
        public float RotYawDegrees;
        public int CurrentHp;
        public byte ComboStep;
        public sbyte ActiveAbilitySlot; // -1 = ninguno, 0..3 = slot
        public bool IsInDodgeIFrames;
        public bool IsDownedAwaitingRevive;
    }
}
