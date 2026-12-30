import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  BillingStore,
  StoreProduct,
  StoreVerificationOutcome
} from './billing.types.js';

export interface StoreReceiptVerificationContext {
  store: BillingStore;
  product: StoreProduct;
  externalTransactionId: string;
  receiptPayload: Record<string, unknown>;
}

export interface IStoreReceiptVerifier {
  readonly store: BillingStore;
  verify(ctx: StoreReceiptVerificationContext): Promise<StoreVerificationOutcome>;
}

export interface StoreVerifierSecrets {
  googlePlayPackageName: string;
  googlePlayWebhookSecret: string;
  appleBundleId: string;
  appleStoreKitSecret: string;
  steamAppId: number;
  steamWebApiKey: string;
}

function timingSafeHexEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Helper determinista para firmar receipts en entornos de prueba/sandbox
 * o validar firmas HMAC de pasarelas proxy en Google Play / Steam.
 */
export function signStorePayload(secret: string, canonicalString: string): string {
  return createHmac('sha256', secret).update(canonicalString).digest('hex');
}

/**
 * Verificador para Google Play Billing v6 (Android).
 * Valida packageName, SKU, purchaseToken, orderId, purchaseState === 0 (PURCHASED)
 * y firma HMAC de integridad sobre el token verificado.
 */
export class GooglePlayReceiptVerifier implements IStoreReceiptVerifier {
  readonly store: BillingStore = 'google_play';

  constructor(
    private readonly packageName: string,
    private readonly verificationSecret: string
  ) {}

  async verify(ctx: StoreReceiptVerificationContext): Promise<StoreVerificationOutcome> {
    const payload = ctx.receiptPayload;
    const packageName = typeof payload.packageName === 'string' ? payload.packageName : '';
    const storeSku = typeof payload.productId === 'string' ? payload.productId : '';
    const purchaseToken = typeof payload.purchaseToken === 'string' ? payload.purchaseToken : '';
    const orderId = typeof payload.orderId === 'string' ? payload.orderId : '';
    const purchaseState = typeof payload.purchaseState === 'number' ? payload.purchaseState : -1;
    const signature = typeof payload.signature === 'string' ? payload.signature : '';

    if (packageName !== this.packageName) {
      return { valid: false, reason: 'Google Play: packageName no coincide con la aplicación oficial.' };
    }
    if (storeSku !== ctx.product.storeSkus.google_play) {
      return { valid: false, reason: 'Google Play: SKU del recibo no coincide con el producto solicitado.' };
    }
    if (purchaseToken.length < 16) {
      return { valid: false, reason: 'Google Play: purchaseToken inválido.' };
    }
    if (orderId !== ctx.externalTransactionId) {
      return { valid: false, reason: 'Google Play: orderId no coincide con externalTransactionId.' };
    }
    if (purchaseState !== 0) {
      return { valid: false, reason: 'Google Play: la compra no está en estado PURCHASED (0).' };
    }

    const expectedSig = signStorePayload(
      this.verificationSecret,
      `google_play:${packageName}:${storeSku}:${orderId}:${purchaseToken}:${purchaseState}`
    );
    if (!signature || !timingSafeHexEquals(signature, expectedSig)) {
      return { valid: false, reason: 'Google Play: firma de verificación del recibo inválida.' };
    }

    return {
      valid: true,
      storeEnvironment: payload.purchaseType === 0 ? 'sandbox' : 'production',
      normalizedReceipt: {
        packageName,
        storeSku,
        orderId,
        purchaseState,
        acknowledged: Boolean(payload.acknowledged ?? true)
      }
    };
  }
}

/**
 * Verificador para Apple StoreKit 2 (iOS).
 * Valida el token JWS `signedTransactionInfo` (header.payload.signature),
 * bundleId, transactionId, productId, ausencia de revocationDate y firma.
 */
export class AppleStoreKit2ReceiptVerifier implements IStoreReceiptVerifier {
  readonly store: BillingStore = 'apple_storekit';

  constructor(
    private readonly bundleId: string,
    private readonly verificationSecret: string
  ) {}

  async verify(ctx: StoreReceiptVerificationContext): Promise<StoreVerificationOutcome> {
    const jws =
      typeof ctx.receiptPayload.signedTransactionInfo === 'string'
        ? ctx.receiptPayload.signedTransactionInfo
        : '';

    const parts = jws.split('.');
    if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
      return { valid: false, reason: 'Apple StoreKit 2: signedTransactionInfo debe ser un JWS válido.' };
    }

    const [headerB64, payloadB64, sigB64] = parts;
    const expectedSig = createHmac('sha256', this.verificationSecret)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    if (!timingSafeHexEquals(sigB64, expectedSig)) {
      return { valid: false, reason: 'Apple StoreKit 2: firma JWS inválida.' };
    }

    let decoded: Record<string, unknown>;
    try {
      decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as Record<
        string,
        unknown
      >;
    } catch {
      return { valid: false, reason: 'Apple StoreKit 2: payload JWS corrupto.' };
    }

    if (decoded.bundleId !== this.bundleId) {
      return { valid: false, reason: 'Apple StoreKit 2: bundleId no coincide.' };
    }
    if (decoded.productId !== ctx.product.storeSkus.apple_storekit) {
      return { valid: false, reason: 'Apple StoreKit 2: productId del JWS no coincide.' };
    }
    if (String(decoded.transactionId ?? '') !== ctx.externalTransactionId) {
      return { valid: false, reason: 'Apple StoreKit 2: transactionId no coincide.' };
    }
    if (decoded.revocationDate !== undefined && decoded.revocationDate !== null) {
      return { valid: false, reason: 'Apple StoreKit 2: la transacción fue revocada por Apple.' };
    }

    const envRaw = String(decoded.environment ?? 'Production').toLowerCase();
    return {
      valid: true,
      storeEnvironment: envRaw === 'sandbox' ? 'sandbox' : 'production',
      normalizedReceipt: {
        bundleId: decoded.bundleId,
        transactionId: decoded.transactionId,
        originalTransactionId: decoded.originalTransactionId ?? decoded.transactionId,
        productId: decoded.productId,
        environment: decoded.environment ?? 'Production'
      }
    };
  }
}

/**
 * Verificador para Steam Microtransactions / DLC Ownership (PC).
 * Valida appId, steamId (64-bit), orderId, itemSku, status === 'Succeeded' y firma.
 */
export class SteamReceiptVerifier implements IStoreReceiptVerifier {
  readonly store: BillingStore = 'steam';

  constructor(
    private readonly appId: number,
    private readonly steamWebApiKey: string
  ) {}

  async verify(ctx: StoreReceiptVerificationContext): Promise<StoreVerificationOutcome> {
    const payload = ctx.receiptPayload;
    const appId = Number(payload.appId);
    const steamId = typeof payload.steamId === 'string' ? payload.steamId : '';
    const orderId = typeof payload.orderId === 'string' ? payload.orderId : '';
    const itemSku = typeof payload.itemSku === 'string' ? payload.itemSku : '';
    const status = typeof payload.status === 'string' ? payload.status : '';
    const signature = typeof payload.signature === 'string' ? payload.signature : '';

    if (appId !== this.appId) {
      return { valid: false, reason: 'Steam: appId no coincide con Olympus Reborn.' };
    }
    if (!/^\d{17}$/.test(steamId)) {
      return { valid: false, reason: 'Steam: steamId64 inválido.' };
    }
    if (orderId !== ctx.externalTransactionId) {
      return { valid: false, reason: 'Steam: orderId no coincide con externalTransactionId.' };
    }
    if (itemSku !== ctx.product.storeSkus.steam) {
      return { valid: false, reason: 'Steam: itemSku no coincide con el producto solicitado.' };
    }
    if (status !== 'Succeeded') {
      return { valid: false, reason: `Steam: estado de orden no completado (${status || 'desconocido'}).` };
    }

    const expectedSig = signStorePayload(
      this.steamWebApiKey,
      `steam:${appId}:${steamId}:${orderId}:${itemSku}:${status}`
    );
    if (!signature || !timingSafeHexEquals(signature, expectedSig)) {
      return { valid: false, reason: 'Steam: firma de verificación inválida.' };
    }

    return {
      valid: true,
      storeEnvironment: payload.sandbox === true ? 'sandbox' : 'production',
      normalizedReceipt: {
        appId,
        steamId,
        orderId,
        itemSku,
        status
      }
    };
  }
}

export function createDefaultStoreVerifiers(
  secrets: StoreVerifierSecrets
): Record<BillingStore, IStoreReceiptVerifier> {
  return {
    google_play: new GooglePlayReceiptVerifier(
      secrets.googlePlayPackageName,
      secrets.googlePlayWebhookSecret
    ),
    apple_storekit: new AppleStoreKit2ReceiptVerifier(
      secrets.appleBundleId,
      secrets.appleStoreKitSecret
    ),
    steam: new SteamReceiptVerifier(secrets.steamAppId, secrets.steamWebApiKey)
  };
}
