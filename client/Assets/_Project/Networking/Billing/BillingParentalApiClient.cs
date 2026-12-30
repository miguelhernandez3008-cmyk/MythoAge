using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using OlympusReborn.Core.Events;

namespace OlympusReborn.Networking.Billing
{
    /// <summary>
    /// Cliente C# para la API unificada de Billing/IAP (Google Play Billing v6, Apple StoreKit 2, Steam)
    /// y Control Parental (PIN numérico y límite mensual de gasto).
    /// </summary>
    public sealed class BillingParentalApiClient
    {
        private readonly OlympusApiClient _api;
        private readonly EventBus _eventBus;
        private readonly JsonSerializerOptions _jsonOptions = new()
        {
            PropertyNameCaseInsensitive = true,
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase
        };

        public BillingParentalApiClient(OlympusApiClient api, EventBus eventBus)
        {
            _api = api ?? throw new ArgumentNullException(nameof(api));
            _eventBus = eventBus ?? throw new ArgumentNullException(nameof(eventBus));
        }

        public async Task<BillingCatalogDto?> GetCatalogAsync(CancellationToken cancellationToken = default)
        {
            var res = await _api.SendJsonAsync(HttpMethod.Get, "/api/v1/billing/products", null, false, cancellationToken)
                .ConfigureAwait(false);
            if (!res.IsSuccess) return null;
            return JsonSerializer.Deserialize<BillingCatalogDto>(res.RawBody, _jsonOptions);
        }

        public async Task<ParentalStatusDto?> GetParentalStatusAsync(CancellationToken cancellationToken = default)
        {
            var res = await _api.SendJsonAsync(HttpMethod.Get, "/api/v1/billing/parental", null, true, cancellationToken)
                .ConfigureAwait(false);
            if (!res.IsSuccess) return null;

            var status = JsonSerializer.Deserialize<ParentalStatusDto>(res.RawBody, _jsonOptions);
            if (status != null) PublishParentalEvent(status);
            return status;
        }

        public async Task<BillingOperationResult<ParentalStatusDto>> ConfigureParentalControlsAsync(
            string? currentPin,
            string? newPin,
            bool updatePin,
            int? monthlySpendLimitCents,
            bool updateLimit,
            CancellationToken cancellationToken = default)
        {
            var payload = new Dictionary<string, object?>();
            if (!string.IsNullOrEmpty(currentPin)) payload["currentPin"] = currentPin;
            if (updatePin) payload["newPin"] = newPin;
            if (updateLimit) payload["monthlySpendLimitCents"] = monthlySpendLimitCents;

            var json = JsonSerializer.Serialize(payload, _jsonOptions);
            var res = await _api.SendJsonAsync(HttpMethod.Put, "/api/v1/billing/parental", json, true, cancellationToken)
                .ConfigureAwait(false);

            if (!res.IsSuccess)
            {
                return ParseError<ParentalStatusDto>(res.RawBody);
            }

            var status = JsonSerializer.Deserialize<ParentalStatusDto>(res.RawBody, _jsonOptions);
            if (status != null) PublishParentalEvent(status);
            return new BillingOperationResult<ParentalStatusDto> { IsSuccess = true, Data = status };
        }

        public async Task<bool> VerifyParentalPinAsync(string pin, CancellationToken cancellationToken = default)
        {
            var body = JsonSerializer.Serialize(new { pin }, _jsonOptions);
            var res = await _api.SendJsonAsync(HttpMethod.Post, "/api/v1/billing/parental/verify-pin", body, true, cancellationToken)
                .ConfigureAwait(false);
            return res.IsSuccess;
        }

        public async Task<BillingOperationResult<VerifyPurchaseResponseDto>> VerifyReceiptAsync(
            BillingStore store,
            string productId,
            string externalTransactionId,
            Dictionary<string, object?> receiptPayload,
            string? parentalPin = null,
            CancellationToken cancellationToken = default)
        {
            var requestObj = new Dictionary<string, object?>
            {
                ["store"] = store.ToApiValue(),
                ["productId"] = productId,
                ["externalTransactionId"] = externalTransactionId,
                ["receiptPayload"] = receiptPayload
            };
            if (!string.IsNullOrEmpty(parentalPin))
            {
                requestObj["parentalPin"] = parentalPin;
            }

            var json = JsonSerializer.Serialize(requestObj, _jsonOptions);
            var res = await _api.SendJsonAsync(HttpMethod.Post, "/api/v1/billing/verify", json, true, cancellationToken)
                .ConfigureAwait(false);

            if (!res.IsSuccess)
            {
                return ParseError<VerifyPurchaseResponseDto>(res.RawBody);
            }

            var verified = JsonSerializer.Deserialize<VerifyPurchaseResponseDto>(res.RawBody, _jsonOptions);
            if (verified != null)
            {
                _eventBus.Publish(new BillingPurchaseVerifiedEvent
                {
                    TransactionId = verified.Transaction.Id,
                    ProductId = verified.Transaction.ProductId,
                    Store = verified.Transaction.Store,
                    GrantedDlcId = verified.Transaction.GrantedDlcId,
                    IdempotentReplay = verified.IdempotentReplay
                });
                PublishParentalEvent(verified.ParentalStatus);
            }

            return new BillingOperationResult<VerifyPurchaseResponseDto>
            {
                IsSuccess = true,
                Data = verified
            };
        }

        public async Task<List<BillingTransactionDto>> GetTransactionsAsync(CancellationToken cancellationToken = default)
        {
            var res = await _api.SendJsonAsync(HttpMethod.Get, "/api/v1/billing/transactions", null, true, cancellationToken)
                .ConfigureAwait(false);
            if (!res.IsSuccess) return new List<BillingTransactionDto>();

            using var doc = JsonDocument.Parse(res.RawBody);
            if (!doc.RootElement.TryGetProperty("transactions", out var txElem))
                return new List<BillingTransactionDto>();

            return JsonSerializer.Deserialize<List<BillingTransactionDto>>(txElem.GetRawText(), _jsonOptions)
                   ?? new List<BillingTransactionDto>();
        }

        private void PublishParentalEvent(ParentalStatusDto status)
        {
            _eventBus.Publish(new ParentalControlsUpdatedEvent
            {
                HasParentalPin = status.HasParentalPin,
                MonthlySpendLimitCents = status.MonthlySpendLimitCents,
                CurrentMonthSpendCents = status.CurrentMonthSpendCents,
                RemainingMonthCents = status.RemainingMonthCents
            });
        }

        private static BillingOperationResult<T> ParseError<T>(string rawBody)
        {
            try
            {
                using var doc = JsonDocument.Parse(rawBody);
                var root = doc.RootElement;
                return new BillingOperationResult<T>
                {
                    IsSuccess = false,
                    ErrorCode = root.TryGetProperty("code", out var c) ? c.GetString() : null,
                    ErrorMessage = root.TryGetProperty("error", out var e) ? e.GetString() : rawBody
                };
            }
            catch
            {
                return new BillingOperationResult<T>
                {
                    IsSuccess = false,
                    ErrorMessage = rawBody
                };
            }
        }
    }
}
