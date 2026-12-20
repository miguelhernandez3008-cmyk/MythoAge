using System;

namespace OlympusReborn.Core.Domain
{
    /// <summary>
    /// Estadísticas base de progresión hasta nivel 50 (RF-013).
    /// </summary>
    [Serializable]
    public struct HeroStats
    {
        public int ATK;
        public int DEF;
        public int AGI;
        public int INT;
        public int DIV;
    }
}
