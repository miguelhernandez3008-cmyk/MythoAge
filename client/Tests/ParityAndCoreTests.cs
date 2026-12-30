using System;
using System.IO;
using System.Security.Cryptography;
using System.Threading.Tasks;
using OlympusReborn.Combat.Models;
using OlympusReborn.Combat.Progression;
using OlympusReborn.Core.Domain;
using OlympusReborn.MoirasEngine;
using OlympusReborn.Networking.Coop;
using OlympusReborn.Persistence;
using Xunit;

namespace OlympusReborn.Tests
{
    public sealed class ParityAndCoreTests
    {
        private static string GetDocsDataDir()
        {
            var dir = new DirectoryInfo(AppContext.BaseDirectory);
            while (dir != null)
            {
                var candidate = Path.Combine(dir.FullName, "docs", "data");
                if (Directory.Exists(candidate)) return candidate;
                dir = dir.Parent;
            }
            throw new DirectoryNotFoundException("No se encontró docs/data desde el directorio de pruebas.");
        }

        [Fact]
        public void MoirasCSharp_MatchesTypeScriptParity_AcrossActs1To3_AndResolvesChampionEnding()
        {
            var dataDir = GetDocsDataDir();
            var prologue = MoirasTreeJsonLoader.LoadTreeFromJson(
                File.ReadAllText(Path.Combine(dataDir, "sample-act1-prologue.moiras.json")));
            var delphi = MoirasTreeJsonLoader.LoadTreeFromJson(
                File.ReadAllText(Path.Combine(dataDir, "act1-delphi-trials.moiras.json")));
            var aegean = MoirasTreeJsonLoader.LoadTreeFromJson(
                File.ReadAllText(Path.Combine(dataDir, "act2-aegean-labyrinth.moiras.json")));
            var olympus = MoirasTreeJsonLoader.LoadTreeFromJson(
                File.ReadAllText(Path.Combine(dataDir, "act3-olympus-summit.moiras.json")));
            var endings = MoirasTreeJsonLoader.LoadEndingsFromJson(
                File.ReadAllText(Path.Combine(dataDir, "endings.json")));

            var state = MoirasEvaluator.CreateInitialState(prologue.EntryNodeId);

            MoirasEvaluator.ApplyDecision(prologue, state, HeroId.Teseo, "opt_oath_athena");
            MoirasEvaluator.ApplyDecision(prologue, state, HeroId.Teseo, "opt_continue_athena");

            state.CurrentNodeId = delphi.EntryNodeId;
            MoirasEvaluator.ApplyDecision(delphi, state, HeroId.Teseo, "opt_defend_sanctum_shield");
            MoirasEvaluator.ApplyDecision(delphi, state, HeroId.Teseo, "opt_purify_nemea_altar");
            MoirasEvaluator.ApplyDecision(delphi, state, HeroId.Teseo, "opt_finish_act1");

            state.CurrentNodeId = aegean.EntryNodeId;
            MoirasEvaluator.ApplyDecision(aegean, state, HeroId.Teseo, "opt_spare_labyrinth_oracle");
            MoirasEvaluator.ApplyDecision(aegean, state, HeroId.Teseo, "opt_kindle_hephaestus_beacons");
            MoirasEvaluator.ApplyDecision(aegean, state, HeroId.Teseo, "opt_finish_act2");

            state.CurrentNodeId = olympus.EntryNodeId;
            MoirasEvaluator.ApplyDecision(olympus, state, HeroId.Teseo, "opt_seal_olympus_concord");
            MoirasEvaluator.ApplyDecision(olympus, state, HeroId.Teseo, "opt_claim_olympian_apotheosis");
            MoirasEvaluator.ApplyDecision(olympus, state, HeroId.Teseo, "opt_seal_v1_destiny");

            var resolved = MoirasEvaluator.ResolveEnding(state, HeroId.Teseo, endings);
            Assert.Equal("ending_01_champion_of_olympus", resolved);
            Assert.Equal(100, state.GodReputation[GodId.Atenea]);
            Assert.Contains("route_blood_of_ares", state.LockedRoutes);
        }

        [Fact]
        public void ProgressionCalculator_MatchesXpCurveAndDodgeIFrames()
        {
            Assert.Equal(145, ProgressionCalculator.XpRequiredForNextLevel(1));
            Assert.Equal(0, ProgressionCalculator.XpRequiredForNextLevel(50));

            var (level, remainingXp, levelsGained, skillPoints) =
                ProgressionCalculator.ApplyXpGain(1, 0, 145);
            Assert.Equal(2, level);
            Assert.Equal(0, remainingXp);
            Assert.Equal(1, levelsGained);
            Assert.Equal(1, skillPoints);

            var dodged = ProgressionCalculator.CalculateDamage(new DamageRequest
            {
                AttackerStats = new HeroStats { ATK = 50, DEF = 20, AGI = 20, INT = 15, DIV = 15 },
                DefenderStats = new HeroStats { ATK = 20, DEF = 20, AGI = 20, INT = 15, DIV = 15 },
                ScalingStat = StatType.ATK,
                PowerMultiplier = 1.5f,
                DamageType = DamageType.Physical,
                IsDefenderInDodgeIFrames = true
            });
            Assert.True(dodged.WasDodged);
            Assert.Equal(0, dodged.FinalDamage);
        }

        [Fact]
        public void CoopSessionRules_ScalesBossHpAndTracksRttAndRevives()
        {
            Assert.Equal(3960, CoopSessionRules.ScaleBossMaxHp(2400, 2));
            Assert.Equal(2400, CoopSessionRules.ScaleBossMaxHp(2400, 1));

            var rtt = new NgoRttHealthMonitor();
            rtt.RecordRttSample(80f);
            rtt.RecordRttSample(110f);
            Assert.True(rtt.IsWithinLatencyTarget);

            var reviver = new CoopReviveTracker();
            var completed = reviver.TickReviveAttempt(true, true, 1.5f, 1000, 3.0f, out var restoredHp);
            Assert.True(completed);
            Assert.Equal(400, restoredHp);
            Assert.Equal(1, reviver.RemainingRevives);
        }

        [Fact]
        public async Task EncryptedFileSaveRepository_RoundtripsAndDetectsTampering()
        {
            var tempDir = Path.Combine(Path.GetTempPath(), $"olympus-test-{Guid.NewGuid():N}");
            try
            {
                var repo = new EncryptedFileSaveRepository(tempDir, "device-secret-key-test");
                var snapshot = new SaveSlotSnapshot
                {
                    SaveId = "slot_1",
                    HeroId = HeroId.Heracles,
                    Level = 12,
                    Revision = 3,
                    BaseRevision = 3
                };

                await repo.SaveLocalAsync(snapshot);
                var loaded = await repo.LoadAsync("slot_1");
                Assert.NotNull(loaded);
                Assert.Equal(HeroId.Heracles, loaded!.HeroId);
                Assert.Equal(12, loaded.Level);

                // Alterar un byte debe disparar CryptographicException por HMAC-SHA256
                var files = Directory.GetFiles(tempDir);
                Assert.Single(files);
                var raw = await File.ReadAllBytesAsync(files[0]);
                raw[raw.Length - 1] ^= 0xFF;
                await File.WriteAllBytesAsync(files[0], raw);

                await Assert.ThrowsAsync<CryptographicException>(() => repo.LoadAsync("slot_1"));
            }
            finally
            {
                if (Directory.Exists(tempDir)) Directory.Delete(tempDir, recursive: true);
            }
        }
    }
}
