import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type {
  BillingStore,
  BillingTransactionRecord,
  BillingTransactionStatus,
  PlayerParentalRecord
} from './billing.types.js';

export interface CreateBillingTransactionInput {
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
}

export interface UpdateParentalControlsInput {
  parentalPinHash: string | null;
  monthlySpendLimitCents: number | null;
}

export interface IBillingRepository {
  findTransactionByExternalId(
    store: BillingStore,
    externalTransactionId: string
  ): Promise<BillingTransactionRecord | null>;
  findTransactionById(transactionId: string): Promise<BillingTransactionRecord | null>;
  createTransaction(input: CreateBillingTransactionInput): Promise<BillingTransactionRecord>;
  markTransactionRefunded(
    transactionId: string,
    refundedAtIso: string
  ): Promise<BillingTransactionRecord | null>;
  listPlayerTransactions(playerId: string): Promise<BillingTransactionRecord[]>;
  getMonthlyVerifiedSpendCents(playerId: string, yearMonthUtc: string): Promise<number>;
  getParentalControls(playerId: string): Promise<PlayerParentalRecord>;
  updateParentalControls(
    playerId: string,
    input: UpdateParentalControlsInput
  ): Promise<PlayerParentalRecord>;
}

export class InMemoryBillingRepository implements IBillingRepository {
  private readonly transactions = new Map<string, BillingTransactionRecord>();
  private readonly byExternalKey = new Map<string, string>();
  private readonly parentalByPlayer = new Map<string, PlayerParentalRecord>();

  private externalKey(store: BillingStore, externalTransactionId: string): string {
    return `${store}::${externalTransactionId}`;
  }

  async findTransactionByExternalId(
    store: BillingStore,
    externalTransactionId: string
  ): Promise<BillingTransactionRecord | null> {
    const id = this.byExternalKey.get(this.externalKey(store, externalTransactionId));
    return id ? (this.transactions.get(id) ?? null) : null;
  }

  async findTransactionById(transactionId: string): Promise<BillingTransactionRecord | null> {
    return this.transactions.get(transactionId) ?? null;
  }

  async createTransaction(input: CreateBillingTransactionInput): Promise<BillingTransactionRecord> {
    const record: BillingTransactionRecord = {
      id: randomUUID(),
      playerId: input.playerId,
      store: input.store,
      externalTransactionId: input.externalTransactionId,
      productId: input.productId,
      status: input.status,
      amountCents: input.amountCents,
      currency: input.currency,
      grantedDlcId: input.grantedDlcId,
      receiptPayload: input.receiptPayload,
      verifiedAt: input.verifiedAt,
      refundedAt: null,
      createdAt: new Date().toISOString()
    };
    this.transactions.set(record.id, record);
    this.byExternalKey.set(this.externalKey(record.store, record.externalTransactionId), record.id);
    return record;
  }

  async markTransactionRefunded(
    transactionId: string,
    refundedAtIso: string
  ): Promise<BillingTransactionRecord | null> {
    const existing = this.transactions.get(transactionId);
    if (!existing) return null;
    const updated: BillingTransactionRecord = {
      ...existing,
      status: 'refunded',
      refundedAt: refundedAtIso
    };
    this.transactions.set(transactionId, updated);
    return updated;
  }

  async listPlayerTransactions(playerId: string): Promise<BillingTransactionRecord[]> {
    const results: BillingTransactionRecord[] = [];
    for (const tx of this.transactions.values()) {
      if (tx.playerId === playerId) results.push(tx);
    }
    return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getMonthlyVerifiedSpendCents(playerId: string, yearMonthUtc: string): Promise<number> {
    let total = 0;
    for (const tx of this.transactions.values()) {
      if (
        tx.playerId === playerId &&
        tx.status === 'verified' &&
        tx.verifiedAt &&
        tx.verifiedAt.slice(0, 7) === yearMonthUtc
      ) {
        total += tx.amountCents;
      }
    }
    return total;
  }

  async getParentalControls(playerId: string): Promise<PlayerParentalRecord> {
    return (
      this.parentalByPlayer.get(playerId) ?? {
        playerId,
        parentalPinHash: null,
        monthlySpendLimitCents: null
      }
    );
  }

  async updateParentalControls(
    playerId: string,
    input: UpdateParentalControlsInput
  ): Promise<PlayerParentalRecord> {
    const record: PlayerParentalRecord = {
      playerId,
      parentalPinHash: input.parentalPinHash,
      monthlySpendLimitCents: input.monthlySpendLimitCents
    };
    this.parentalByPlayer.set(playerId, record);
    return record;
  }
}

export class PostgresBillingRepository implements IBillingRepository {
  constructor(private readonly pool: Pool) {}

  async findTransactionByExternalId(
    store: BillingStore,
    externalTransactionId: string
  ): Promise<BillingTransactionRecord | null> {
    const res = await this.pool.query(
      `SELECT id, player_id, store, external_transaction_id, product_id, status,
              amount_cents, currency, granted_dlc_id, receipt_payload,
              verified_at, refunded_at, created_at
       FROM billing_transactions
       WHERE store = $1 AND external_transaction_id = $2
       LIMIT 1`,
      [store, externalTransactionId]
    );
    return res.rows[0] ? this.mapTransactionRow(res.rows[0]) : null;
  }

  async findTransactionById(transactionId: string): Promise<BillingTransactionRecord | null> {
    const res = await this.pool.query(
      `SELECT id, player_id, store, external_transaction_id, product_id, status,
              amount_cents, currency, granted_dlc_id, receipt_payload,
              verified_at, refunded_at, created_at
       FROM billing_transactions
       WHERE id = $1
       LIMIT 1`,
      [transactionId]
    );
    return res.rows[0] ? this.mapTransactionRow(res.rows[0]) : null;
  }

  async createTransaction(input: CreateBillingTransactionInput): Promise<BillingTransactionRecord> {
    const res = await this.pool.query(
      `INSERT INTO billing_transactions (
         player_id, store, external_transaction_id, product_id, status,
         amount_cents, currency, granted_dlc_id, receipt_payload, verified_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
       RETURNING id, player_id, store, external_transaction_id, product_id, status,
                 amount_cents, currency, granted_dlc_id, receipt_payload,
                 verified_at, refunded_at, created_at`,
      [
        input.playerId,
        input.store,
        input.externalTransactionId,
        input.productId,
        input.status,
        input.amountCents,
        input.currency,
        input.grantedDlcId,
        JSON.stringify(input.receiptPayload),
        input.verifiedAt
      ]
    );
    return this.mapTransactionRow(res.rows[0]);
  }

  async markTransactionRefunded(
    transactionId: string,
    refundedAtIso: string
  ): Promise<BillingTransactionRecord | null> {
    const res = await this.pool.query(
      `UPDATE billing_transactions
       SET status = 'refunded', refunded_at = $2
       WHERE id = $1
       RETURNING id, player_id, store, external_transaction_id, product_id, status,
                 amount_cents, currency, granted_dlc_id, receipt_payload,
                 verified_at, refunded_at, created_at`,
      [transactionId, refundedAtIso]
    );
    return res.rows[0] ? this.mapTransactionRow(res.rows[0]) : null;
  }

  async listPlayerTransactions(playerId: string): Promise<BillingTransactionRecord[]> {
    const res = await this.pool.query(
      `SELECT id, player_id, store, external_transaction_id, product_id, status,
              amount_cents, currency, granted_dlc_id, receipt_payload,
              verified_at, refunded_at, created_at
       FROM billing_transactions
       WHERE player_id = $1
       ORDER BY created_at DESC`,
      [playerId]
    );
    return res.rows.map((r) => this.mapTransactionRow(r));
  }

  async getMonthlyVerifiedSpendCents(playerId: string, yearMonthUtc: string): Promise<number> {
    const monthStart = `${yearMonthUtc}-01T00:00:00.000Z`;
    const res = await this.pool.query(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total_cents
       FROM billing_transactions
       WHERE player_id = $1
         AND status = 'verified'
         AND verified_at >= $2::timestamptz
         AND verified_at < ($2::timestamptz + INTERVAL '1 month')`,
      [playerId, monthStart]
    );
    return Number(res.rows[0]?.total_cents ?? 0);
  }

  async getParentalControls(playerId: string): Promise<PlayerParentalRecord> {
    const res = await this.pool.query(
      `SELECT id, parental_pin_hash, monthly_spend_limit_cents
       FROM players
       WHERE id = $1
       LIMIT 1`,
      [playerId]
    );
    const row = res.rows[0];
    return {
      playerId,
      parentalPinHash: row?.parental_pin_hash ? String(row.parental_pin_hash) : null,
      monthlySpendLimitCents:
        row?.monthly_spend_limit_cents !== null && row?.monthly_spend_limit_cents !== undefined
          ? Number(row.monthly_spend_limit_cents)
          : null
    };
  }

  async updateParentalControls(
    playerId: string,
    input: UpdateParentalControlsInput
  ): Promise<PlayerParentalRecord> {
    await this.pool.query(
      `UPDATE players
       SET parental_pin_hash = $2,
           monthly_spend_limit_cents = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [playerId, input.parentalPinHash, input.monthlySpendLimitCents]
    );
    return {
      playerId,
      parentalPinHash: input.parentalPinHash,
      monthlySpendLimitCents: input.monthlySpendLimitCents
    };
  }

  private mapTransactionRow(row: Record<string, unknown>): BillingTransactionRecord {
    return {
      id: String(row.id),
      playerId: String(row.player_id),
      store: row.store as BillingStore,
      externalTransactionId: String(row.external_transaction_id),
      productId: String(row.product_id),
      status: row.status as BillingTransactionStatus,
      amountCents: Number(row.amount_cents ?? 0),
      currency: String(row.currency ?? 'USD'),
      grantedDlcId: row.granted_dlc_id ? String(row.granted_dlc_id) : null,
      receiptPayload: (row.receipt_payload as Record<string, unknown>) ?? {},
      verifiedAt: row.verified_at ? new Date(String(row.verified_at)).toISOString() : null,
      refundedAt: row.refunded_at ? new Date(String(row.refunded_at)).toISOString() : null,
      createdAt: new Date(String(row.created_at)).toISOString()
    };
  }
}
