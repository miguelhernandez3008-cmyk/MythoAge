using System.Collections.Generic;

namespace OlympusReborn.Core.Localization
{
    public enum SupportedLocale
    {
        Es,
        En,
        Pt
    }

    /// <summary>
    /// Tabla de localización trilingüe (ES, EN, PT) en memoria para textos de UI y Moiras Engine.
    /// </summary>
    public sealed class LocalizationTable
    {
        private readonly Dictionary<string, Dictionary<SupportedLocale, string>> _entries = new();

        public SupportedLocale ActiveLocale { get; set; } = SupportedLocale.Es;

        public void RegisterEntry(string key, string es, string en, string pt)
        {
            _entries[key] = new Dictionary<SupportedLocale, string>
            {
                [SupportedLocale.Es] = es,
                [SupportedLocale.En] = en,
                [SupportedLocale.Pt] = pt
            };
        }

        public string Get(string key, SupportedLocale? localeOverride = null)
        {
            var locale = localeOverride ?? ActiveLocale;
            if (_entries.TryGetValue(key, out var translations))
            {
                if (translations.TryGetValue(locale, out var localized) && !string.IsNullOrEmpty(localized))
                    return localized;

                if (translations.TryGetValue(SupportedLocale.Es, out var fallbackEs))
                    return fallbackEs;
            }

            return $"[{key}]";
        }
    }
}
