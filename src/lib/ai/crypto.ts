/**
 * BEMMS AI — Credential Encryption Helpers
 *
 * Encrypts sensitive AI provider API keys and MCP server credentials at rest
 * in PostgreSQL using AES-256-GCM.
 *
 * Key resolution order:
 *   1. AI_ENCRYPTION_KEY (recommended dedicated 32-byte hex or passphrase)
 *   2. AUTH_SECRET / NEXTAUTH_SECRET (domain-separated via SHA-256)
 *
 * Ciphertext wire format:
 *   v1:<12-byte iv base64>:<16-byte authTag base64>:<ciphertext base64>
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';

const CIPHER_PREFIX = 'v1:';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const KEY_DOMAIN_SALT = 'bemms:ai:settings:encryption:v1';

export class EncryptionKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EncryptionKeyError';
  }
}

function resolveRawSecretMaterial(): string | null {
  const dedicated = process.env.AI_ENCRYPTION_KEY?.trim();
  if (dedicated) return dedicated;

  const authSecret = (process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET)?.trim();
  if (authSecret) return authSecret;

  return null;
}

/**
 * Returns true if a server-side encryption key source is available.
 */
export function hasEncryptionKeyConfigured(): boolean {
  return resolveRawSecretMaterial() !== null;
}

/**
 * Derive a 32-byte AES-256 key from environment configuration.
 * Throws EncryptionKeyError if no key source is configured.
 */
function deriveAesKey(): Buffer {
  const material = resolveRawSecretMaterial();
  if (!material) {
    throw new EncryptionKeyError(
      'AI_ENCRYPTION_KEY or NEXTAUTH_SECRET must be configured on the server to encrypt AI credentials.',
    );
  }

  // If AI_ENCRYPTION_KEY is an explicit 64-char hex string (32 raw bytes), apply domain separation hash
  // so keys are always uniform 256-bit and isolated from auth JWT signing.
  return createHash('sha256')
    .update(`${KEY_DOMAIN_SALT}:${material}`, 'utf8')
    .digest();
}

/**
 * Check whether a string uses the encrypted payload wire format.
 */
export function isEncryptedSecret(value: string | null | undefined): boolean {
  return typeof value === 'string' && value.startsWith(CIPHER_PREFIX);
}

/**
 * Encrypt a plaintext secret string with AES-256-GCM.
 */
export function encryptSecret(plaintext: string): string {
  if (!plaintext) {
    throw new Error('Cannot encrypt empty secret');
  }

  const key = deriveAesKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${CIPHER_PREFIX}${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypt a v1 AES-256-GCM secret string.
 * Throws if tampered, malformed, or if encryption key changed/missing.
 */
export function decryptSecret(payload: string): string {
  if (!isEncryptedSecret(payload)) {
    throw new Error('Invalid encrypted secret format');
  }

  const withoutPrefix = payload.slice(CIPHER_PREFIX.length);
  const parts = withoutPrefix.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted secret payload');
  }

  const [ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(cipherB64, 'base64');

  if (iv.length !== IV_BYTES || authTag.length !== 16) {
    throw new Error('Malformed encrypted secret metadata');
  }

  const key = deriveAesKey();
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Mask a secret for UI display (never exposes full key).
 * Only reveals the last 4 characters when long enough.
 */
export function maskSecret(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (trimmed.length <= 8) {
    return '••••••••';
  }
  return `••••••••${trimmed.slice(-4)}`;
}

/**
 * Encrypt a string dictionary (e.g., MCP env vars or HTTP headers) into
 * an encrypted JSON payload plus a non-sensitive masked hints map.
 */
export function encryptSecretRecord(
  record: Record<string, string>,
): { encrypted: string | null; hints: Record<string, string> } {
  const entries = Object.entries(record).filter(([, v]) => typeof v === 'string' && v.length > 0);
  if (entries.length === 0) {
    return { encrypted: null, hints: {} };
  }

  const cleanObj: Record<string, string> = {};
  const hints: Record<string, string> = {};

  for (const [k, v] of entries) {
    cleanObj[k] = v;
    hints[k] = maskSecret(v);
  }

  return {
    encrypted: encryptSecret(JSON.stringify(cleanObj)),
    hints,
  };
}

/**
 * Decrypt an encrypted dictionary back to plaintext key/value pairs.
 */
export function decryptSecretRecord(encryptedPayload: string | null | undefined): Record<string, string> {
  if (!encryptedPayload) return {};
  const json = decryptSecret(encryptedPayload);
  const parsed = JSON.parse(json) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    if (typeof v === 'string') {
      result[k] = v;
    }
  }
  return result;
}
