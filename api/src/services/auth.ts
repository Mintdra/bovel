import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../lib/errors';

export const SESSION_COOKIE_NAME = 'bovel_session';
const SESSION_TTL_DAYS = 30;
const BCRYPT_ROUNDS = 10;

export interface AuthUser {
  id: string;
  email: string | null;
  displayName: string;
}

export interface AuthResult {
  user: AuthUser;
  token: string;
}

export interface AuthService {
  register(email: string, password: string): Promise<AuthResult>;
  login(email: string, password: string): Promise<AuthResult>;
  logout(token: string | undefined): Promise<void>;
  authenticate(token: string | undefined): Promise<AuthUser | null>;
  getRegistrationEnabled(): Promise<boolean>;
  setRegistrationEnabled(enabled: boolean): Promise<boolean>;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function toAuthUser(row: { id: string; email: string | null; display_name: string }): AuthUser {
  return { id: row.id, email: row.email, displayName: row.display_name };
}

export function createAuthService({
  pool,
  registrationEnv = process.env.ALLOW_REGISTRATION,
}: {
  pool: Pool;
  registrationEnv?: string;
}): AuthService {
  async function insertSession(queryable: Pool | PoolClient, userId: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await queryable.query(
      `INSERT INTO sessions (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + ($3 || ' days')::interval)`,
      [userId, hashToken(token), String(SESSION_TTL_DAYS)],
    );
    return token;
  }

  async function authenticate(token: string | undefined): Promise<AuthUser | null> {
    if (!token) {
      return null;
    }
    const result = await pool.query<{ id: string; email: string | null; display_name: string }>(
      `SELECT u.id, u.email, u.display_name
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now() AND u.disabled_at IS NULL`,
      [hashToken(token)],
    );
    const row = result.rows[0];
    return row ? toAuthUser(row) : null;
  }

  async function getRegistrationEnabled(): Promise<boolean> {
    if (registrationEnv === 'false' || registrationEnv === '0') {
      return false;
    }
    if (registrationEnv === 'true' || registrationEnv === '1') {
      return true;
    }
    const result = await pool.query<{ value: string }>(
      "SELECT value FROM app_settings WHERE key = 'allow_registration'",
    );
    const value = result.rows[0]?.value;
    return value === undefined ? true : value === 'true';
  }

  async function setRegistrationEnabled(enabled: boolean): Promise<boolean> {
    await pool.query(
      `INSERT INTO app_settings (key, value)
       VALUES ('allow_registration', $1)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      [enabled ? 'true' : 'false'],
    );
    return getRegistrationEnabled();
  }

  async function register(email: string, password: string): Promise<AuthResult> {
    if (!(await getRegistrationEnabled())) {
      throw new AppError('REGISTRATION_DISABLED', 'Registration is currently disabled.');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existing = await pool.query('SELECT 1 FROM users WHERE email = $1', [normalizedEmail]);
    if (existing.rows.length > 0) {
      throw new AppError('EMAIL_IN_USE', 'An account with this email already exists.');
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const userId = randomUUID();
    const displayName = normalizedEmail.split('@')[0] || 'Reader';
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const inserted = await client.query<{ id: string; email: string; display_name: string }>(
        `INSERT INTO users (id, email, password_hash, display_name, is_default)
         VALUES ($1, $2, $3, $4, false)
         RETURNING id, email, display_name`,
        [userId, normalizedEmail, passwordHash, displayName],
      );

      const otherUsers = await client.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM users WHERE is_default = false AND id <> $1',
        [userId],
      );

      if ((otherUsers.rows[0]?.count ?? 0) === 0) {
        const defaultUser = await client.query<{ id: string }>(
          'SELECT id FROM users WHERE is_default = true AND disabled_at IS NULL LIMIT 1',
        );
        const defaultId = defaultUser.rows[0]?.id;
        if (defaultId) {
          await client.query('UPDATE books SET user_id = $1 WHERE user_id = $2', [
            userId,
            defaultId,
          ]);
          await client.query('UPDATE reading_progress SET user_id = $1 WHERE user_id = $2', [
            userId,
            defaultId,
          ]);
          await client.query('UPDATE users SET disabled_at = now() WHERE id = $1', [defaultId]);
        }
      }

      const token = await insertSession(client, userId);
      await client.query('COMMIT');
      return { user: toAuthUser(inserted.rows[0]), token };
    } catch (error) {
      await client.query('ROLLBACK');
      if ((error as { code?: string }).code === '23505') {
        throw new AppError('EMAIL_IN_USE', 'An account with this email already exists.');
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async function login(email: string, password: string): Promise<AuthResult> {
    const normalizedEmail = email.trim().toLowerCase();
    const result = await pool.query<{
      id: string;
      email: string | null;
      display_name: string;
      password_hash: string | null;
      disabled_at: Date | null;
    }>(
      `SELECT id, email, display_name, password_hash, disabled_at
       FROM users WHERE email = $1`,
      [normalizedEmail],
    );
    const row = result.rows[0];
    if (
      !row ||
      !row.password_hash ||
      row.disabled_at ||
      !(await bcrypt.compare(password, row.password_hash))
    ) {
      throw new AppError('INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    const token = await insertSession(pool, row.id);
    return { user: toAuthUser(row), token };
  }

  async function logout(token: string | undefined): Promise<void> {
    if (!token) {
      return;
    }
    await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  }

  return { register, login, logout, authenticate, getRegistrationEnabled, setRegistrationEnabled };
}
