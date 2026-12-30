using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;

namespace OlympusReborn.Networking.Billing
{
    public sealed class StoreCheckoutResult
    {
        public bool Succeeded { get; init; }
        public BillingStore Store { get; init; }
        public string ExternalTransactionId { get; init; } = string.Empty;
        public Dictionary<string, object?> ReceiptPayload { get; init; } = new();
        public string? FailureReason { get; init; }
    }

    /// <summary>
    /// Abstracción del puente nativo con Unity IAP (Google Play Billing v6, Apple StoreKit 2, Steam).
    /// Permite inyectar IStoreListener real en Unity 6 y mocks deterministas en pruebas unitarias.
    /// </summary>
    public interface IUnityStorePurchaseBridge
    {
        BillingStore ActiveStore { get; }
        Task<StoreCheckoutResult> InitiateNativePurchaseAsync(
            string storeSku,
            CancellationToken cancellationToken = default);
        Task ConfirmPendingPurchaseAsync(
            string externalTransactionId,
            CancellationToken cancellationToken = default);
    }

    /// <summary>
    /// Coordina el flujo completo de compra IAP en cliente:
    /// 1) Pre-validación de control parental (PIN + límite mensual de gasto).
    /// 2) Ejecución de checkout nativo vía Unity IAP.
    /// 3) Validación server-side en /api/v1/billing/verify y acreditación de entitlements.
    /// 4) Confirmación (acknowledge / finishTransaction) en la tienda nativa solo tras verificación exitosa.
    /// </summary>
    public sealed class UnityIapPurchaseCoordinator
    {
        private readonly BillingParentalApiClient _billingApi;
        private readonly IUnityStorePurchaseBridge _storeBridge;

        public UnityIapPurchaseCoordinator(
            BillingParentalApiClient billingApi,
            IUnityStorePurchaseBridge storeBridge)
        {
            _billingApi = billingApi ?? throw new ArgumentNullException(nameof(billingApi));
            _storeBridge = storeBridge ?? throw new ArgumentNullException(nameof(storeBridge));
        }

        public async Task<BillingOperationResult<VerifyPurchaseResponseDto>> PurchaseProductAsync(
            StoreProductDto product,
            string? parentalPin = null,
            CancellationToken cancellationToken = default)
        {
            if (product == null) throw new ArgumentNullException(nameof(product));

            var storeKey = _storeBridge.ActiveStore.ToApiValue();
            if (!product.StoreSkus.TryGetValue(storeKey, out var storeSku) || string.IsNullOrWhiteSpace(storeSku))
            {
                return new BillingOperationResult<VerifyPurchaseResponseDto>
                {
                    IsSuccess = false,
                    ErrorCode = "STORE_SKU_MISSING",
                    ErrorMessage = $"El producto {product.ProductId} no tiene SKU configurado para {storeKey}."
                };
            }

            // 1. Pre-flight parental: evitar abrir checkout nativo si el PIN o presupuesto mensual bloquea la compra
            var parental = await _billingApi.GetParentalStatusAsync(cancellationToken).ConfigureAwait(false);
            if (parental != null)
            {
                if (parental.HasParentalPin)
                {
                    if (string.IsNullOrWhiteSpace(parentalPin))
                    {
                        return new BillingOperationResult<VerifyPurchaseResponseDto>
                        {
                            IsSuccess = false,
                            ErrorCode = "PARENTAL_PIN_REQUIRED",
                            ErrorMessage = "Se requiere PIN parental antes de iniciar la compra."
                        };
                    }

                    var pinOk = await _billingApi.VerifyParentalPinAsync(parentalPin, cancellationToken)
                        .ConfigureAwait(false);
                    if (!pinOk)
                    {
                        return new BillingOperationResult<VerifyPurchaseResponseDto>
                        {
                            IsSuccess = false,
                            ErrorCode = "PARENTAL_PIN_INVALID",
                            ErrorMessage = "PIN parental incorrecto."
                        };
                    }
                }

                if (parental.MonthlySpendLimitCents.HasValue &&
                    parental.RemainingMonthCents.HasValue &&
                    product.PriceCentsUsd > parental.RemainingMonthCents.Value)
                {
                    return new BillingOperationResult<VerifyPurchaseResponseDto>
                    {
                        IsSuccess = false,
                        ErrorCode = "MONTHLY_SPEND_LIMIT_EXCEEDED",
                        ErrorMessage = "La compra supera el presupuesto mensual restante del control parental."
                    };
                }
            }

            // 2. Checkout nativo (Google Play Billing v6 / Apple StoreKit 2 / Steam)
            var checkout = await _storeBridge.InitiateNativePurchaseAsync(storeSku, cancellationToken)
                .ConfigureAwait(false);
            if (!checkout.Succeeded)
            {
                return new BillingOperationResult<VerifyPurchaseResponseDto>
                {
                    IsSuccess = false,
                    ErrorCode = "STORE_CHECKOUT_CANCELLED",
                    ErrorMessage = checkout.FailureReason ?? "Compra cancelada en la tienda nativa."
                };
            }

            // 3. Validación server-side y acreditación automática de player_entitlements
            var verifyResult = await _billingApi.VerifyReceiptAsync(
                checkout.Store,
                product.ProductId,
                checkout.ExternalTransactionId,
                checkout.ReceiptPayload,
                parentalPin,
                cancellationToken).ConfigureAwait(false);

            // 4. Confirmar transacción pendiente en Unity IAP solo si el backend validó y acreditó
            if (verifyResult.IsSuccess)
            {
                await _storeBridge.ConfirmPendingPurchaseAsync(checkout.ExternalTransactionId, cancellationToken)
                    .ConfigureAwait(false);
            }

            return verifyResult;
        }
    }
}
