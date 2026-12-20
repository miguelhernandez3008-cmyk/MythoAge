import { env } from '../../config/env.js';
import { hashPassword, signJwt, verifyJwt, verifyPassword } from './auth.crypto.js';
import type { IPlayerRepository, Locale, PlayerRecord } from './auth.repository.js';

const ACCESS_TTL_SECONDS = 15 * 60; // 15 min
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

export interface PublicPlayer {
  id: string;
  email: string;
  displayName: string;
  locale: Locale;
  deletionRequestedAt: string | null;
  createdAt: string;
}

export interface AuthTokensResponse {
  player: PublicPlayer;
  accessToken: string;
  refreshToken: string;
}

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
  }
}

export class AuthService {
  constructor(private readonly players: IPlayerRepository) {}

  private toPublic(player: PlayerRecord): PublicPlayer {
    return {
      id: player.id,
      email: player.email,
      displayName: player.displayName,
      locale: player.locale,
      deletionRequestedAt: player.deletionRequestedAt,
      createdAt: player.createdAt
    };
  }

  private issueTokens(player: PlayerRecord): AuthTokensResponse {
    const accessToken = signJwt(
      { sub: player.id, email: player.email, type: 'access' },
      env.jwtAccessSecret,
      ACCESS_TTL_SECONDS
    );
    const refreshToken = signJwt(
      { sub: player.id, email: player.email, type: 'refresh' },
      env.jwtRefreshSecret,
      REFRESH_TTL_SECONDS
    );
    return { player: this.toPublic(player), accessToken, refreshToken };
  }

  async register(input: {
    email: string;
    password: string;
    displayName: string;
    locale?: Locale;
  }): Promise<AuthTokensResponse> {
    const existing = await this.players.findByEmail(input.email);
    if (existing) {
      throw new AuthError('El correo ya está registrado.', 409);
    }

    const player = await this.players.create({
      email: input.email,
      passwordHash: hashPassword(input.password),
      displayName: input.displayName,
      locale: input.locale ?? 'es'
    });

    return this.issueTokens(player);
  }

  async login(input: { email: string; password: string }): Promise<AuthTokensResponse> {
    const player = await this.players.findByEmail(input.email);
    if (!player || !verifyPassword(input.password, player.passwordHash)) {
      throw new AuthError('Credenciales inválidas.', 401);
    }
    if (player.deletionRequestedAt) {
      throw new AuthError(
        'La cuenta tiene una solicitud de eliminación GDPR activa y el acceso está bloqueado.',
        403
      );
    }
    return this.issueTokens(player);
  }

  async refresh(refreshToken: string): Promise<{ accessToken: string }> {
    const payload = verifyJwt(refreshToken, env.jwtRefreshSecret);
    if (!payload || payload.type !== 'refresh') {
      throw new AuthError('Refresh token inválido o expirado.', 401);
    }
    const player = await this.players.findById(payload.sub);
    if (!player) {
      throw new AuthError('Usuario no encontrado.', 401);
    }
    if (player.deletionRequestedAt) {
      throw new AuthError(
        'La cuenta tiene una solicitud de eliminación GDPR activa y no puede renovar sesión.',
        403
      );
    }
    const accessToken = signJwt(
      { sub: player.id, email: player.email, type: 'access' },
      env.jwtAccessSecret,
      ACCESS_TTL_SECONDS
    );
    return { accessToken };
  }

  async getProfile(playerId: string): Promise<PublicPlayer> {
    const player = await this.players.findById(playerId);
    if (!player) {
      throw new AuthError('Usuario no encontrado.', 404);
    }
    return this.toPublic(player);
  }

  async requestAccountDeletion(playerId: string): Promise<{
    playerId: string;
    deletionRequestedAt: string;
    slaHours: number;
  }> {
    const nowIso = new Date().toISOString();
    const updated = await this.players.requestDeletion(playerId, nowIso);
    if (!updated) {
      throw new AuthError('Usuario no encontrado.', 404);
    }
    return {
      playerId: updated.id,
      deletionRequestedAt: nowIso,
      slaHours: 72
    };
  }
}
