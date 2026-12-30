using System;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;
using OlympusReborn.Core.Events;
using OlympusReborn.Core.Localization;
using OlympusReborn.Networking;
using OlympusReborn.Networking.Billing;
using OlympusReborn.Networking.Coop;
using OlympusReborn.Persistence;

namespace OlympusReborn.Runtime
{
    /// <summary>
    /// Abstracción de audio dinámico para integrar FMOD for Unity en escenas URP.
    /// </summary>
    public interface IFmodAudioService
    {
        void PlayOneShot(string eventPath);
        void SetMusicIntensity(float normalizedIntensity);
    }

    /// <summary>
    /// Abstracción de carga bajo demanda para Unity Addressables (DLCs y escenas < 150 MB APK).
    /// </summary>
    public interface IAddressablesContentLoader
    {
        Task<bool> PreloadActBundleAsync(int actNumber, CancellationToken cancellationToken = default);
    }

    /// <summary>
    /// Abstracción de transporte Unity Netcode for GameObjects (NGO) + Unity Relay UDP.
    /// </summary>
    public interface INgoRelayTransportAdapter
    {
        Task<string> StartHostWithRelayAsync(int maxConnections, CancellationToken cancellationToken = default);
        Task<bool> JoinClientWithRelayAsync(string relayJoinCode, CancellationToken cancellationToken = default);
        void ShutdownSession();
    }

    /// <summary>
    /// Composition Root de Olympus Reborn para inicializar servicios modulares en la escena 00_Boot.
    /// </summary>
    public sealed class OlympusGameRuntime
    {
        public EventBus EventBus { get; }
        public LocalizationTable Localization { get; }
        public ISaveRepository SaveRepository { get; }
        public OfflineSyncQueue SyncQueue { get; }
        public OlympusApiClient ApiClient { get; }
        public SaveSyncCoordinator SyncCoordinator { get; }
        public CoopFactionsApiClient CoopFactionsClient { get; }
        public BillingParentalApiClient BillingClient { get; }
        public UnityIapPurchaseCoordinator? IapCoordinator { get; }

        public OlympusGameRuntime(
            Uri apiBaseUri,
            string saveDirectory,
            string devicePassphrase,
            HttpClient? httpClient = null,
            IUnityStorePurchaseBridge? storeBridge = null)
        {
            EventBus = new EventBus();
            Localization = new LocalizationTable();
            SaveRepository = new EncryptedFileSaveRepository(saveDirectory, devicePassphrase);
            SyncQueue = new OfflineSyncQueue();
            ApiClient = new OlympusApiClient(httpClient ?? new HttpClient(), apiBaseUri);
            SyncCoordinator = new SaveSyncCoordinator(SaveRepository, SyncQueue, ApiClient, EventBus);
            CoopFactionsClient = new CoopFactionsApiClient(ApiClient, EventBus);
            BillingClient = new BillingParentalApiClient(ApiClient, EventBus);
            if (storeBridge != null)
            {
                IapCoordinator = new UnityIapPurchaseCoordinator(BillingClient, storeBridge);
            }
        }
    }
}
