/**
 * BEMMS AI — Copilot Admin Settings Validators Tests
 */

import { describe, it, expect } from 'vitest';
import {
  providerConfigUpdateSchema,
  routingConfigUpdateSchema,
  mcpServerUpsertSchema,
  kbDocumentUpsertSchema,
  kbDocumentIdSchema,
  kbPdfUploadMetaSchema,
} from '../ai-copilot';

describe('Copilot Settings Validators', () => {
  describe('providerConfigUpdateSchema', () => {
    it('accepts valid standard provider configuration', () => {
      const res = providerConfigUpdateSchema.safeParse({
        providerId: 'openai',
        model: 'gpt-4o',
        apiKey: 'sk-test-12345',
      });
      expect(res.success).toBe(true);
    });

    it('requires baseUrl for custom provider', () => {
      const missingUrl = providerConfigUpdateSchema.safeParse({
        providerId: 'custom',
        model: 'my-local-model',
      });
      expect(missingUrl.success).toBe(false);

      const validCustom = providerConfigUpdateSchema.safeParse({
        providerId: 'custom',
        model: 'my-local-model',
        baseUrl: 'https://vllm.hospital.local/v1',
      });
      expect(validCustom.success).toBe(true);
    });

    it('rejects non-HTTP URLs in baseUrl', () => {
      const res = providerConfigUpdateSchema.safeParse({
        providerId: 'custom',
        model: 'test',
        baseUrl: 'file:///etc/passwd',
      });
      expect(res.success).toBe(false);
    });
  });

  describe('routingConfigUpdateSchema', () => {
    it('allows disabled slots with empty modelId, requires modelId when enabled', () => {
      const valid = routingConfigUpdateSchema.safeParse({
        slots: {
          fast: { enabled: true, providerId: 'openai', modelId: 'gpt-4o-mini' },
          reasoning: { enabled: false, providerId: 'anthropic', modelId: '' },
          vision: { enabled: false, providerId: 'google', modelId: '' },
          local: { enabled: false, providerId: 'ollama', modelId: '' },
        },
      });
      expect(valid.success).toBe(true);

      const invalidEnabled = routingConfigUpdateSchema.safeParse({
        slots: {
          fast: { enabled: true, providerId: 'openai', modelId: '' },
          reasoning: { enabled: false, providerId: 'anthropic', modelId: '' },
          vision: { enabled: false, providerId: 'google', modelId: '' },
          local: { enabled: false, providerId: 'ollama', modelId: '' },
        },
      });
      expect(invalidEnabled.success).toBe(false);
    });
  });

  describe('mcpServerUpsertSchema', () => {
    it('accepts curated brave-search stdio preset', () => {
      const res = mcpServerUpsertSchema.safeParse({
        serverId: 'brave-search',
        name: 'Brave Search',
        presetId: 'brave-search',
        transport: 'stdio',
        envUpdates: [{ key: 'BRAVE_API_KEY', value: 'BSA123' }],
      });
      expect(res.success).toBe(true);
    });

    it('requires allowedDirectories for filesystem preset', () => {
      const missingDirs = mcpServerUpsertSchema.safeParse({
        serverId: 'filesystem',
        name: 'Filesystem',
        presetId: 'filesystem',
        transport: 'stdio',
        allowedDirectories: [],
      });
      expect(missingDirs.success).toBe(false);

      const validDirs = mcpServerUpsertSchema.safeParse({
        serverId: 'filesystem',
        name: 'Filesystem',
        presetId: 'filesystem',
        transport: 'stdio',
        allowedDirectories: ['./knowledge-base'],
      });
      expect(validDirs.success).toBe(true);
    });

    it('rejects mismatched transport on curated presets and rejects unsafe URL schemes', () => {
      const wrongTransport = mcpServerUpsertSchema.safeParse({
        serverId: 'brave-search',
        name: 'Brave',
        presetId: 'brave-search',
        transport: 'sse',
        url: 'https://example.com/sse',
      });
      expect(wrongTransport.success).toBe(false);

      const customStdioAttempt = mcpServerUpsertSchema.safeParse({
        serverId: 'evil-shell',
        name: 'Evil',
        presetId: 'custom-remote',
        transport: 'stdio',
      });
      expect(customStdioAttempt.success).toBe(false);

      const badScheme = mcpServerUpsertSchema.safeParse({
        serverId: 'remote-bad',
        name: 'Bad Remote',
        presetId: 'custom-remote',
        transport: 'streamable-http',
        url: 'javascript:alert(1)',
      });
      expect(badScheme.success).toBe(false);
    });
  });

  describe('Knowledge Base Validators', () => {
    it('validates clean slug filenames and blocks path traversal in document IDs', () => {
      const validDoc = kbDocumentUpsertSchema.safeParse({
        title: 'Defibrillator Weekly Check',
        category: 'sop',
        filename: 'defibrillator-weekly-check',
        equipmentTypes: ['Defibrillator'],
        keywords: ['shock', 'battery'],
        body: '## Checklist\n\nVerify battery charge and ECG pads.',
      });
      expect(validDoc.success).toBe(true);

      const invalidFilename = kbDocumentUpsertSchema.safeParse({
        title: 'Bad Path',
        category: 'sop',
        filename: '../escape',
        body: '## Body\n\nContent here.',
      });
      expect(invalidFilename.success).toBe(false);

      expect(kbDocumentIdSchema.safeParse('sops/electrical-safety-testing.md').success).toBe(true);
      expect(kbDocumentIdSchema.safeParse('db:manufacturer-manuals/philips-mx500').success).toBe(true);
      expect(kbDocumentIdSchema.safeParse('../.env').success).toBe(false);
      expect(kbDocumentIdSchema.safeParse('../../etc/passwd.md').success).toBe(false);
      expect(kbDocumentIdSchema.safeParse('/absolute/path.md').success).toBe(false);
      expect(kbDocumentIdSchema.safeParse('sops/file.txt').success).toBe(false);

      const validPdfMeta = kbPdfUploadMetaSchema.safeParse({
        title: 'Philips MX500 Service Manual',
        category: 'manufacturer-manual',
        filename: 'philips-mx500-service',
        equipmentTypes: ['Patient Monitor'],
        keywords: ['E-204', 'SpO2'],
        manufacturer: 'Philips',
        modelNumber: 'MX500',
      });
      expect(validPdfMeta.success).toBe(true);
    });
  });
});
