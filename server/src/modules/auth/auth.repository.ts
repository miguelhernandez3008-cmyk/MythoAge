import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

export type Locale = 'es' | 'en' | 'pt';

export interface PlayerRecord {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  locale: Locale;
  deletionRequestedAt: string | null;
  createdAt: string;
}

export interface CreatePlayerInput {
  email: string;
  passwordHash: string;
  displayName: string;
  locale: Locale;
}

export interface IPlayerRepository {
  findByEmail(email: string): Promise<PlayerRecord | null>;
  findById(id: string): Promise<PlayerRecord | null>;
  create(input: CreatePlayerInput): Promise<PlayerRecord>;
  requestDeletion(id: string, requestedAtIso: string): Promise<PlayerRecord | null>;
}

export class InMemoryPlayerRepository implements IPlayerRepository {
  private readonly byId = new Map<string, PlayerRecord>();
  private readonly byEmail = new Map<string, string>();

  async findByEmail(email: string): Promise<PlayerRecord | null> {
    const id = this.byEmail.get(email.toLowerCase());
    return id ? (this.byId.get(id) ?? null) : null;
  }

  async findById(id: string): Promise<PlayerRecord | null> {
    return this.byId.get(id) ?? null;
  }

  async create(input: CreatePlayerInput): Promise<PlayerRecord> {
    const normalizedEmail = input.email.toLowerCase();
    const record: PlayerRecord = {
      id: randomUUID(),
      email: normalizedEmail,
      passwordHash: input.passwordHash,
      displayName: input.displayName,
      locale: input.locale,
      deletionRequestedAt: null,
      createdAt: new Date().toISOString()
    };
    this.byId.set(record.id, record);
    this.byEmail.set(normalizedEmail, record.id);
    return record;
  }

  async requestDeletion(id: string, requestedAtIso: string): Promise<PlayerRecord | null> {
    const existing = this.byId.get(id);
    if (!existing) return null;
    const updated: PlayerRecord = { ...existing, deletionRequestedAt: requestedAtIso };
    this.byId.set(id, updated);
    return updated;
  }
}

export class PostgresPlayerRepository implements IPlayerRepository {
  constructor(private readonly pool: Pool) {}

  async findByEmail(email: string): Promise<PlayerRecord | null> {
    const res = await this.pool.query(
      `SELECT id, email, password_hash, display_name, locale, deletion_requested_at, created_at
       FROM players WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email]
    );
    const row = res.rows[0];
    return row ? this.mapRow(row) : null;
  }

  async findById(id: string): Promise<PlayerRecord | null> {
    const res = await this.pool.query(
      `SELECT id, email, password_hash, display_name, locale, deletion_requested_at, created_at
       FROM players WHERE id = $1 LIMIT 1`,
      [id]
    );
    const row = res.rows[0];
    return row ? this.mapRow(row) : null;
  }

  async create(input: CreatePlayerInput): Promise<PlayerRecord> {
    const res = await this.pool.query(
      `INSERT INTO players (email, password_hash, display_name, locale)
       VALUES (LOWER($1), $2, $3, $4)
       RETURNING id, email, password_hash, display_name, locale, deletion_requested_at, created_at`,
      [input.email, input.passwordHash, input.displayName, input.locale]
    );
    return this.mapRow(res.rows[0]);
  }

  async requestDeletion(id: string, requestedAtIso: string): Promise<PlayerRecord | null> {
    const res = await this.pool.query(
      `UPDATE players SET deletion_requested_at = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id, email, password_hash, display_name, locale, deletion_requested_at, created_at`,
      [id, requestedAtIso]
    );
    const row = res.rows[0];
    return row ? this.mapRow(row) : null;
  }

  private mapRow(row: Record<string, unknown>): PlayerRecord {
    return {
      id: String(row.id),
      email: String(row.email),
      passwordHash: String(row.password_hash),
      displayName: String(row.display_name),
      locale: row.locale as Locale,
      deletionRequestedAt: row.deletion_requested_at
        ? new Date(String(row.deletion_requested_at)).toISOString()
        : null,
      createdAt: new Date(String(row.created_at)).toISOString()
    };
  }
}
