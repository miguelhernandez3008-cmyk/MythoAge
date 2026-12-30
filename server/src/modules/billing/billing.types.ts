export const BILLING_STORES = ['google_play', 'apple_storekit', 'steam'] as const;
export type BillingStore = (typeof BILLING_STORES)[number];

export type BillingTransactionStatus = 'pending' | 'verified' | 'rejected' | 'refunded';

export type ProductCategory = 'dlc' | 'cosmetic_bundle' | 'season_pass' | 'currency_pack';

export interface LocalizedText {
  es: string;
  en: string;
  pt: string;
}

export interface StoreProduct {
  productId: string;
  category: ProductCategory;
  priceCentsUsd: number;
  grantsDlcId: string | null;
  grantsAchievementId: string | null;
  storeSkus: Record<BillingStore, string>;
  title: LocalizedText;
  description: LocalizedText;
}

export interface BillingCatalog {
  catalogVersion: string;
  currency: string;
  products: StoreProduct[];
}

export interface BillingTransactionRecord {
  id: string;
  playerId: string;
  store: BillingStore;
  externalTransactionId: string;
  productId: string;
  status: BillingTransactionStatus;
  amountCents: number;
  currency: string;
  grantedDlcId: string | null;
  receiptPayload: Record<string, unknown>;
  verifiedAt: string | null;
  refundedAt: string | null;
  createdAt: string;
}

export interface PlayerParentalRecord {
  playerId: string;
  parentalPinHash: string | null;
  monthlySpendLimitCents: number | null;
}

export interface ParentalStatusView {
  hasParentalPin: boolean;
  monthlySpendLimitCents: number | null;
  currentMonthSpendCents: number;
  remainingMonthCents: number | null;
  periodUtc: string;
}

export interface VerifyReceiptInput {
  store: BillingStore;
  productId: string;
  externalTransactionId: string;
  receiptPayload: Record<string, unknown>;
  parentalPin?: string;
}

export interface StoreVerificationOutcome {
  valid: boolean;
  reason?: string;
  normalizedReceipt?: Record<string, unknown>;
  storeEnvironment?: 'production' | 'sandbox';
}
