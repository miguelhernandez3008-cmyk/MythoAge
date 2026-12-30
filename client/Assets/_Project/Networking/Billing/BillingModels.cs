using System;
using System.Collections.Generic;

namespace OlympusReborn.Networking.Billing
{
    public enum BillingStore
    {
        GooglePlay,
        AppleStoreKit,
        Steam
    }

    public static class BillingStoreExtensions
    {
        public static string ToApiValue(this BillingStore store) => store switch
        {
            BillingStore.GooglePlay => "google_play",
            BillingStore.AppleStoreKit => "apple_storekit",
            BillingStore.Steam => "steam",
            _ => throw new ArgumentOutOfRangeException(nameof(store), store, null)
        };
    }

    public sealed class StoreProductDto
    {
        public string ProductId { get; set; } = string.Empty;
        public string Category { get; set; } = string.Empty;
        public int PriceCentsUsd { get; set; }
        public string? GrantsDlcId { get; set; }
        public string? GrantsAchievementId { get; set; }
        public Dictionary<string, string> StoreSkus { get; set; } = new();
        public Dictionary<string, string> Title { get; set; } = new();
        public Dictionary<string, string> Description { get; set; } = new();
    }

    public sealed class BillingCatalogDto
    {
        public string CatalogVersion { get; set; } = string.Empty;
        public string Currency { get; set; } = "USD";
        public List<StoreProductDto> Products { get; set; } = new();
    }

    public sealed class ParentalStatusDto
    {
        public bool HasParentalPin { get; set; }
        public int? MonthlySpendLimitCents { get; set; }
        public int CurrentMonthSpendCents { get; set; }
        public int? RemainingMonthCents { get; set; }
        public string PeriodUtc { get; set; } = string.Empty;
    }

    public sealed class BillingTransactionDto
    {
        public string Id { get; set; } = string.Empty;
        public string Store { get; set; } = string.Empty;
        public string ExternalTransactionId { get; set; } = string.Empty;
        public string ProductId { get; set; } = string.Empty;
        public string Status { get; set; } = string.Empty;
        public int AmountCents { get; set; }
        public string Currency { get; set; } = "USD";
        public string? GrantedDlcId { get; set; }
        public string? VerifiedAt { get; set; }
        public string CreatedAt { get; set; } = string.Empty;
    }

    public sealed class EntitlementsSnapshotDto
    {
        public List<string> UnlockedDlcs { get; set; } = new();
        public List<string> DiscoveredEndings { get; set; } = new();
        public List<string> Achievements { get; set; } = new();
    }

    public sealed class VerifyPurchaseResponseDto
    {
        public bool IdempotentReplay { get; set; }
        public BillingTransactionDto Transaction { get; set; } = new();
        public EntitlementsSnapshotDto Entitlements { get; set; } = new();
        public ParentalStatusDto ParentalStatus { get; set; } = new();
    }

    public sealed class BillingOperationResult<T>
    {
        public bool IsSuccess { get; init; }
        public T? Data { get; init; }
        public string? ErrorCode { get; init; }
        public string? ErrorMessage { get; init; }
    }
}
