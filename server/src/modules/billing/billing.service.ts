import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashPassword, verifyPassword } from '../auth/auth.crypto.js';
import type { ISaveSyncRepository } from '../sync/sync.repository.js';
import type { PlayerEntitlements } from '../sync/sync.schema.js';
import type { IBillingRepository } from './billing.repository.js';
import type {
  BillingCatalog,
  BillingStore,
  BillingTransactionRecord,
  ParentalStatusView,
  StoreProduct,
  VerifyReceiptInput
} from './billing.types.js';
import type { IStoreReceiptVerifier } from './billing.validators.js';

export class BillingError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>
  ) {
    super(message);
  }
}

export interface ConfigureParentalControlsInput {
  currentPin?: string;
  newPin?: string | null;
  monthlySpendLimitCents?: number | null;
}

export interface VerifyAndGrantResult {
  idempotentReplay: boolean;
  transaction: BillingTransactionRecord;
  entitlements: PlayerEntitlements;
  parentalStatus: ParentalStatusView;
}

const PIN_REGEX = /^\d{4,8}$/;

function loadBillingCatalog(): BillingCatalog {
  const dataPath = resolve(import.meta.dirname, '../../../../docs/data/billing-products.json');
  return JSON.parse(readFileSync(join(dataPath), 'utf8')) as BillingCatalog;
}

function getCurrentYearMonthUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7);
}

function mergeUnique(existing: string[], added: string | null): string[] {
  if (!added) return existing;
  return Array.from(new Set([...existing, added]));
}

export class BillingService {
  private readonly catalog: BillingCatalog;
  private readonly productsById: Map<string, StoreProduct>;

  constructor(
    private readonly billingRepo: IBillingRepository,
    private readonly saveSyncRepo: ISaveSyncRepository,
    private readonly verifiers: Record<BillingStore, IStoreReceiptVerifier>,
    catalogOverride?: BillingCatalog
  ) {
    this.catalog = catalogOverride ?? loadBillingCatalog();
    this.productsById = new Map(this.catalog.products.map((p) => [p.productId, p]));
  }

  getCatalog(): BillingCatalog {
    return this.catalog;
  }

  async getParentalStatus(playerId: string): Promise<ParentalStatusView> {
    const periodUtc = getCurrentYearMonthUtc();
    const [controls, currentMonthSpendCents] = await Promise.all([
      this.billingRepo.getParentalControls(playerId),
      this.billingRepo.getMonthlyVerifiedSpendCents(playerId, periodUtc)
    ]);

    const limit = controls.monthlySpendLimitCents;
    const remainingMonthCents = limit !== null ? Math.max(0, limit - currentMonthSpendCents) : null;

    return {
      hasParentalPin: Boolean(controls.parentalPinHash),
      monthlySpendLimitCents: limit,
      currentMonthSpendCents,
      remainingMonthCents,
      periodUtc
    };
  }

  async verifyParentalPin(playerId: string, pin: string): Promise<{ valid: boolean; hasPin: boolean }> {
    const controls = await this.billingRepo.getParentalControls(playerId);
    if (!controls.parentalPinHash) {
      return { valid: true, hasPin: false };
    }
    return {
      valid: verifyPassword(pin, controls.parentalPinHash),
      hasPin: true
    };
  }

  async configureParentalControls(
    playerId: string,
    input: ConfigureParentalControlsInput
  ): Promise<ParentalStatusView> {
    const existing = await this.billingRepo.getParentalControls(playerId);

    // Si ya hay un PIN configurado, se exige currentPin válido para modificar o desactivar controles
    if (existing.parentalPinHash) {
      if (!input.currentPin) {
        throw new BillingError(
          403,
          'PARENTAL_PIN_REQUIRED',
          'Se requiere el PIN parental actual para modificar los controles.'
        );
      }
      if (!verifyPassword(input.currentPin, existing.parentalPinHash)) {
        throw new BillingError(403, 'PARENTAL_PIN_INVALID', 'El PIN parental actual es incorrecto.');
      }
    }

    let nextPinHash = existing.parentalPinHash;
    if (input.newPin === null) {
      nextPinHash = null;
    } else if (input.newPin !== undefined) {
      if (!PIN_REGEX.test(input.newPin)) {
        throw new BillingError(
          400,
          'INVALID_PIN_FORMAT',
          'El PIN parental debe contener entre 4 y 8 dígitos numéricos.'
        );
      }
      nextPinHash = hashPassword(input.newPin);
    }

    const nextLimit =
      input.monthlySpendLimitCents !== undefined
        ? input.monthlySpendLimitCents
        : existing.monthlySpendLimitCents;

    if (nextLimit !== null && (!Number.isInteger(nextLimit) || nextLimit < 0)) {
      throw new BillingError(
        400,
        'INVALID_SPEND_LIMIT',
        'El límite de gasto mensual debe ser un entero en centavos >= 0 o null.'
      );
    }

    await this.billingRepo.updateParentalControls(playerId, {
      parentalPinHash: nextPinHash,
      monthlySpendLimitCents: nextLimit
    });

    return this.getParentalStatus(playerId);
  }

  async verifyAndGrantPurchase(
    playerId: string,
    input: VerifyReceiptInput
  ): Promise<VerifyAndGrantResult> {
    const product = this.productsById.get(input.productId);
    if (!product) {
      throw new BillingError(
        404,
        'PRODUCT_NOT_FOUND',
        `Producto IAP desconocido: "${input.productId}".`
      );
    }

    // 1. Idempotencia y protección anti-robo de recibos
    const existingTx = await this.billingRepo.findTransactionByExternalId(
      input.store,
      input.externalTransactionId
    );
    if (existingTx) {
      if (existingTx.playerId !== playerId) {
        throw new BillingError(
          409,
          'RECEIPT_ALREADY_CLAIMED',
          'Esta transacción ya fue reclamada por otra cuenta.'
        );
      }
      if (existingTx.status === 'verified') {
        const [entitlements, parentalStatus] = await Promise.all([
          this.saveSyncRepo.getEntitlements(playerId),
          this.getParentalStatus(playerId)
        ]);
        return {
          idempotentReplay: true,
          transaction: existingTx,
          entitlements,
          parentalStatus
        };
      }
      throw new BillingError(
        409,
        'TRANSACTION_NOT_REUSABLE',
        `La transacción ya existe con estado "${existingTx.status}" y no puede reenviarse.`
      );
    }

    // 2. Controles parentales (PIN y límite de gasto mensual)
    const periodUtc = getCurrentYearMonthUtc();
    const [controls, currentMonthSpendCents] = await Promise.all([
      this.billingRepo.getParentalControls(playerId),
      this.billingRepo.getMonthlyVerifiedSpendCents(playerId, periodUtc)
    ]);

    if (controls.parentalPinHash) {
      if (!input.parentalPin) {
        throw new BillingError(
          403,
          'PARENTAL_PIN_REQUIRED',
          'Esta cuenta requiere PIN parental para autorizar compras.'
        );
      }
      if (!verifyPassword(input.parentalPin, controls.parentalPinHash)) {
        throw new BillingError(
          403,
          'PARENTAL_PIN_INVALID',
          'PIN parental incorrecto. Compra bloqueada.'
        );
      }
    }

    if (controls.monthlySpendLimitCents !== null) {
      const projectedSpend = currentMonthSpendCents + product.priceCentsUsd;
      if (projectedSpend > controls.monthlySpendLimitCents) {
        throw new BillingError(
          403,
          'MONTHLY_SPEND_LIMIT_EXCEEDED',
          'La compra excede el límite de gasto mensual configurado en control parental.',
          {
            monthlySpendLimitCents: controls.monthlySpendLimitCents,
            currentMonthSpendCents,
            productPriceCents: product.priceCentsUsd,
            remainingMonthCents: Math.max(0, controls.monthlySpendLimitCents - currentMonthSpendCents)
          }
        );
      }
    }

    // 3. Validación criptográfica/tienda específica (Google Play v6, Apple StoreKit 2, Steam)
    const verifier = this.verifiers[input.store];
    const outcome = await verifier.verify({
      store: input.store,
      product,
      externalTransactionId: input.externalTransactionId,
      receiptPayload: input.receiptPayload
    });

    if (!outcome.valid) {
      // Registro de auditoría de recibo rechazado
      await this.billingRepo.createTransaction({
        playerId,
        store: input.store,
        externalTransactionId: input.externalTransactionId,
        productId: product.productId,
        status: 'rejected',
        amountCents: product.priceCentsUsd,
        currency: this.catalog.currency,
        grantedDlcId: null,
        receiptPayload: {
          rejectedReason: outcome.reason ?? 'Recibo inválido',
          store: input.store
        },
        verifiedAt: null
      });

      throw new BillingError(
        422,
        'RECEIPT_VERIFICATION_FAILED',
        outcome.reason ?? 'No se pudo verificar el recibo con la tienda.'
      );
    }

    // 4. Registrar transacción verificada
    const verifiedAt = new Date().toISOString();
    const transaction = await this.billingRepo.createTransaction({
      playerId,
      store: input.store,
      externalTransactionId: input.externalTransactionId,
      productId: product.productId,
      status: 'verified',
      amountCents: product.priceCentsUsd,
      currency: this.catalog.currency,
      grantedDlcId: product.grantsDlcId,
      receiptPayload: outcome.normalizedReceipt ?? input.receiptPayload,
      verifiedAt
    });

    // 5. Acreditación aditiva automática a player_entitlements (compatible con Offline-First Sync)
    const currentEntitlements = await this.saveSyncRepo.getEntitlements(playerId);
    const updatedEntitlements: PlayerEntitlements = {
      unlockedDlcs: mergeUnique(currentEntitlements.unlockedDlcs, product.grantsDlcId),
      discoveredEndings: currentEntitlements.discoveredEndings,
      achievements: mergeUnique(currentEntitlements.achievements, product.grantsAchievementId)
    };
    await this.saveSyncRepo.upsertEntitlements(playerId, updatedEntitlements);

    const parentalStatus = await this.getParentalStatus(playerId);
    return {
      idempotentReplay: false,
      transaction,
      entitlements: updatedEntitlements,
      parentalStatus
    };
  }

  async listTransactions(playerId: string): Promise<BillingTransactionRecord[]> {
    return this.billingRepo.listPlayerTransactions(playerId);
  }
}
