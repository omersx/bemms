/**
 * BEMMS AI — Orchestrator No-Provider Fallback Tests
 *
 * Ensures that when no AI model provider is configured, the orchestrator
 * gives clear guidance on connecting a provider (tailored by admin vs non-admin role)
 * instead of silently behaving as if chat failed to match.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  db: {},
}));

import { formatStructuredEvidence, isSimpleGreeting } from '../orchestrator/orchestrator';
import type { HistoricalMaintenanceCase } from '../knowledge/types';

const SAMPLE_CASE: HistoricalMaintenanceCase = {
  source: {
    maintenanceRecordId: 'rec-1',
    maintenanceRecordNumber: 'MR-2026-001',
    maintenanceTaskId: 'task-1',
    maintenanceTaskNumber: 'MT-2026-001',
    sourceUrl: '/maintenance/rec-1',
  },
  device: {
    id: 'dev-1',
    name: 'Patient Monitor X1',
    internalCode: 'PM-001',
    assetNumber: 'AST-001',
    manufacturer: 'Philips',
    model: 'MX500',
  },
  engineering: {
    maintenanceType: 'corrective',
    diagnosis: 'Power supply ripple fault',
  },
  verification: {
    checklistResults: [],
    finalResult: 'passed',
    finalDeviceStatus: 'active',
  },
  parts: [],
  quality: {
    state: 'historical_finalized',
    limitations: [],
  },
};

describe('formatStructuredEvidence fallback messaging', () => {
  it('tells admins how to connect a provider when no cases match and no model is configured', () => {
    const text = formatStructuredEvidence([], 'hi', {
      reason: 'no_provider',
      canConfigureProvider: true,
    });

    expect(text).toContain('No AI model provider is connected yet');
    expect(text).toContain('record-search mode');
    expect(text).toContain('No historical maintenance cases matched "hi"');
    expect(text).toContain('/admin/copilot');
  });

  it('tells non-admin users to ask a system administrator when no model is configured', () => {
    const text = formatStructuredEvidence([], 'hi', {
      reason: 'no_provider',
      canConfigureProvider: false,
    });

    expect(text).toContain('No AI model provider is connected yet');
    expect(text).toContain('Ask your system administrator to connect an AI model provider');
    expect(text).not.toContain('(/admin/copilot)');
  });

  it('still includes matching maintenance cases with a clear no-provider banner', () => {
    const text = formatStructuredEvidence([SAMPLE_CASE], 'power supply', {
      reason: 'no_provider',
      canConfigureProvider: true,
    });

    expect(text).toContain('No AI model provider is connected');
    expect(text).toContain('MR-2026-001');
    expect(text).toContain('Patient Monitor X1');
    expect(text).toContain('/admin/copilot');
  });

  it('distinguishes a temporary model call error from an unconfigured provider', () => {
    const text = formatStructuredEvidence([], 'hi', {
      reason: 'model_error',
      canConfigureProvider: true,
    });

    expect(text).toContain('The AI model is temporarily unavailable');
    expect(text).not.toContain('No AI model provider is connected yet');
  });
});

describe('isSimpleGreeting fast-path detection', () => {
  it('detects brief English and Arabic greetings and acknowledgments', () => {
    expect(isSimpleGreeting('hi')).toBe(true);
    expect(isSimpleGreeting('Hello Copilot!')).toBe(true);
    expect(isSimpleGreeting('good morning')).toBe(true);
    expect(isSimpleGreeting('thanks')).toBe(true);
    expect(isSimpleGreeting('مرحبا')).toBe(true);
    expect(isSimpleGreeting('السلام عليكم')).toBe(true);
  });

  it('does not treat real technical or maintenance questions as greetings', () => {
    expect(isSimpleGreeting('hi, check ventilator E-204 error')).toBe(false);
    expect(isSimpleGreeting('Show overdue PM tasks for ICU')).toBe(false);
    expect(isSimpleGreeting('calibration steps for Philips MX500')).toBe(false);
    expect(isSimpleGreeting('What issues has this device had?')).toBe(false);
  });
});
