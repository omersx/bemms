/**
 * BEMMS AI — Credential Encryption Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  encryptSecret,
  decryptSecret,
  maskSecret,
  encryptSecretRecord,
  decryptSecretRecord,
  isEncryptedSecret,
  hasEncryptionKeyConfigured,
  EncryptionKeyError,
} from '../crypto';

describe('AI Credential Encryption', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    delete process.env.AI_ENCRYPTION_KEY;
    delete process.env.AUTH_SECRET;
    delete process.env.NEXTAUTH_SECRET;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('throws EncryptionKeyError when no key env var is set', () => {
    expect(hasEncryptionKeyConfigured()).toBe(false);
    expect(() => encryptSecret('sk-test-1234567890')).toThrow(EncryptionKeyError);
  });

  it('round-trips secrets using AI_ENCRYPTION_KEY', () => {
    process.env.AI_ENCRYPTION_KEY = 'super-secret-encryption-key-for-tests';
    expect(hasEncryptionKeyConfigured()).toBe(true);

    const plaintext = 'sk-proj-abc123def456ghi789';
    const encrypted = encryptSecret(plaintext);

    expect(isEncryptedSecret(encrypted)).toBe(true);
    expect(encrypted).not.toContain(plaintext);
    expect(decryptSecret(encrypted)).toBe(plaintext);
  });

  it('falls back to NEXTAUTH_SECRET when AI_ENCRYPTION_KEY is unset', () => {
    process.env.NEXTAUTH_SECRET = 'nextauth-fallback-secret-value';
    expect(hasEncryptionKeyConfigured()).toBe(true);

    const encrypted = encryptSecret('fc-firecrawl-secret');
    expect(decryptSecret(encrypted)).toBe('fc-firecrawl-secret');
  });

  it('produces unique ciphertexts per encryption call (random IV)', () => {
    process.env.AI_ENCRYPTION_KEY = 'unique-iv-test-key';
    const first = encryptSecret('same-secret-value');
    const second = encryptSecret('same-secret-value');
    expect(first).not.toBe(second);
    expect(decryptSecret(first)).toBe('same-secret-value');
    expect(decryptSecret(second)).toBe('same-secret-value');
  });

  it('rejects tampered ciphertext or auth tag', () => {
    process.env.AI_ENCRYPTION_KEY = 'tamper-test-key';
    const encrypted = encryptSecret('sk-sensitive-key');
    const parts = encrypted.split(':');
    // Flip a character in the ciphertext
    const lastPart = parts[3];
    const tampered = `${parts[0]}:${parts[1]}:${parts[2]}:${lastPart[0] === 'A' ? 'B' : 'A'}${lastPart.slice(1)}`;

    expect(() => decryptSecret(tampered)).toThrow();
  });

  it('fails to decrypt if the key changes', () => {
    process.env.AI_ENCRYPTION_KEY = 'key-one';
    const encrypted = encryptSecret('sk-bound-to-key-one');

    process.env.AI_ENCRYPTION_KEY = 'key-two';
    expect(() => decryptSecret(encrypted)).toThrow();
  });

  it('masks secrets safely without exposing full length or prefixes', () => {
    expect(maskSecret('short')).toBe('••••••••');
    expect(maskSecret('12345678')).toBe('••••••••');
    expect(maskSecret('sk-proj-1234567890abcd')).toBe('••••••••abcd');
  });

  it('round-trips encrypted secret dictionaries with masked hints', () => {
    process.env.AI_ENCRYPTION_KEY = 'dict-encryption-key';
    const { encrypted, hints } = encryptSecretRecord({
      BRAVE_API_KEY: 'BSA_long_key_xyz9',
      EMPTY_VAL: '',
    });

    expect(encrypted).not.toBeNull();
    expect(hints).toEqual({ BRAVE_API_KEY: '••••••••xyz9' });
    expect(decryptSecretRecord(encrypted)).toEqual({
      BRAVE_API_KEY: 'BSA_long_key_xyz9',
    });

    const emptyRes = encryptSecretRecord({});
    expect(emptyRes.encrypted).toBeNull();
    expect(emptyRes.hints).toEqual({});
  });
});
