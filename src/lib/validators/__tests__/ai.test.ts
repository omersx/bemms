import { describe, it, expect } from 'vitest';
import {
  knowledgeSearchContextSchema,
  knowledgeSearchQuerySchema,
  knowledgeSearchSchema,
  copilotMessageSchema,
  memoryCreateSchema,
  memorySearchSchema,
  memoryDeleteSchema,
  backgroundAgentTypeSchema,
  scheduleUpsertSchema,
  scheduleToggleSchema,
  scheduleRunSchema,
} from '../ai';

// ── Knowledge Search Context ──────────────────────────────────────────────────

describe('knowledgeSearchContextSchema', () => {
  it('accepts empty object and defaults', () => {
    const result = knowledgeSearchContextSchema.safeParse({});
    expect(result.success).toBe(true);
  });

  it('accepts valid device context UUID', () => {
    const result = knowledgeSearchContextSchema.safeParse({
      currentDeviceId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.currentDeviceId).toBe('550e8400-e29b-41d4-a716-446655440000');
    }
  });

  it('accepts all three context IDs together', () => {
    const result = knowledgeSearchContextSchema.safeParse({
      currentDeviceId: '550e8400-e29b-41d4-a716-446655440000',
      currentTicketId: '660e8400-e29b-41d4-a716-446655440001',
      currentMaintenanceTaskId: '770e8400-e29b-41d4-a716-446655440002',
    });
    expect(result.success).toBe(true);
  });

  it('rejects non-UUID device ID', () => {
    const result = knowledgeSearchContextSchema.safeParse({
      currentDeviceId: 'not-a-uuid',
    });
    expect(result.success).toBe(false);
  });

  it('rejects non-UUID ticket ID', () => {
    const result = knowledgeSearchContextSchema.safeParse({
      currentTicketId: 'invalid',
    });
    expect(result.success).toBe(false);
  });
});

// ── Knowledge Search Query ────────────────────────────────────────────────────

describe('knowledgeSearchQuerySchema', () => {
  it('accepts empty object with defaults', () => {
    const result = knowledgeSearchQuerySchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.limit).toBe(5);
    }
  });

  it('accepts valid text search', () => {
    const result = knowledgeSearchQuerySchema.safeParse({
      text: 'ventilator battery failure',
      limit: 3,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.text).toBe('ventilator battery failure');
      expect(result.data.limit).toBe(3);
    }
  });

  it('rejects text exceeding 500 characters', () => {
    const result = knowledgeSearchQuerySchema.safeParse({
      text: 'x'.repeat(501),
    });
    expect(result.success).toBe(false);
  });

  it('rejects limit below 1', () => {
    const result = knowledgeSearchQuerySchema.safeParse({
      limit: 0,
    });
    expect(result.success).toBe(false);
  });

  it('rejects limit above 10', () => {
    const result = knowledgeSearchQuerySchema.safeParse({
      limit: 11,
    });
    expect(result.success).toBe(false);
  });

  it('accepts valid manufacturer UUID', () => {
    const result = knowledgeSearchQuerySchema.safeParse({
      manufacturerId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('rejects non-UUID manufacturer ID', () => {
    const result = knowledgeSearchQuerySchema.safeParse({
      manufacturerId: 'not-valid',
    });
    expect(result.success).toBe(false);
  });

  it('rejects technical category exceeding 100 characters', () => {
    const result = knowledgeSearchQuerySchema.safeParse({
      technicalCategory: 'c'.repeat(101),
    });
    expect(result.success).toBe(false);
  });
});

// ── Knowledge Search (combined) ───────────────────────────────────────────────

describe('knowledgeSearchSchema', () => {
  it('accepts minimal valid request', () => {
    const result = knowledgeSearchSchema.safeParse({
      context: {},
      query: {},
    });
    expect(result.success).toBe(true);
  });

  it('accepts full request with all fields', () => {
    const result = knowledgeSearchSchema.safeParse({
      context: {
        currentDeviceId: '550e8400-e29b-41d4-a716-446655440000',
      },
      query: {
        text: 'battery replacement',
        limit: 5,
        manufacturerId: '660e8400-e29b-41d4-a716-446655440001',
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects if context has invalid UUID', () => {
    const result = knowledgeSearchSchema.safeParse({
      context: { currentDeviceId: 'bad-id' },
      query: {},
    });
    expect(result.success).toBe(false);
  });
});

// ── Copilot Message ───────────────────────────────────────────────────────────

describe('copilotMessageSchema', () => {
  it('accepts minimal valid message', () => {
    const result = copilotMessageSchema.safeParse({
      message: 'What is the maintenance history for this device?',
    });
    expect(result.success).toBe(true);
  });

  it('accepts message with session ID', () => {
    const result = copilotMessageSchema.safeParse({
      message: 'Tell me more',
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('accepts message with full context', () => {
    const result = copilotMessageSchema.safeParse({
      message: 'What repairs has this device had?',
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
      context: {
        type: 'device',
        id: '660e8400-e29b-41d4-a716-446655440001',
        label: 'VENT-003 — Drager Savina 300',
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects empty message', () => {
    const result = copilotMessageSchema.safeParse({
      message: '',
    });
    expect(result.success).toBe(false);
  });

  it('rejects message exceeding 2000 characters', () => {
    const result = copilotMessageSchema.safeParse({
      message: 'a'.repeat(2001),
    });
    expect(result.success).toBe(false);
  });

  it('rejects non-UUID session ID', () => {
    const result = copilotMessageSchema.safeParse({
      message: 'hello',
      sessionId: 'not-a-uuid',
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid context type', () => {
    const result = copilotMessageSchema.safeParse({
      message: 'hello',
      context: { type: 'unknown_type' },
    });
    expect(result.success).toBe(false);
  });

  it('accepts all valid context types', () => {
    const types = ['device', 'ticket', 'maintenance_task', 'department', 'general'] as const;
    for (const type of types) {
      const result = copilotMessageSchema.safeParse({
        message: 'test',
        context: { type },
      });
      expect(result.success).toBe(true);
    }
  });

  it('rejects context label exceeding 200 characters', () => {
    const result = copilotMessageSchema.safeParse({
      message: 'hello',
      context: {
        type: 'device',
        label: 'x'.repeat(201),
      },
    });
    expect(result.success).toBe(false);
  });
});

// ── Memory System Validators ──────────────────────────────────────────────────

describe('memoryCreateSchema', () => {
  it('accepts session memory with sessionId', () => {
    const result = memoryCreateSchema.safeParse({
      memoryType: 'session',
      category: 'investigation_context',
      content: 'Investigating VENT-003 oxygen sensor',
      sessionId: '550e8400-e29b-41d4-a716-446655440000',
    });
    expect(result.success).toBe(true);
  });

  it('rejects session memory without sessionId', () => {
    const result = memoryCreateSchema.safeParse({
      memoryType: 'session',
      category: 'investigation_context',
      content: 'Missing session',
    });
    expect(result.success).toBe(false);
  });

  it('requires explicitConsent for long_term memory', () => {
    const missingConsent = memoryCreateSchema.safeParse({
      memoryType: 'long_term',
      category: 'user_preference',
      content: 'Prefers concise summaries',
    });
    expect(missingConsent.success).toBe(false);

    const withConsent = memoryCreateSchema.safeParse({
      memoryType: 'long_term',
      category: 'user_preference',
      content: 'Prefers concise summaries',
      explicitConsent: true,
    });
    expect(withConsent.success).toBe(true);
  });

  it('blocks operational categories from long_term memory', () => {
    const result = memoryCreateSchema.safeParse({
      memoryType: 'long_term',
      category: 'investigation_context',
      content: 'Sensitive patient ward device incident',
      explicitConsent: true,
    });
    expect(result.success).toBe(false);
  });
});

describe('memorySearchSchema & memoryDeleteSchema', () => {
  it('defaults limit in memorySearchSchema', () => {
    const result = memorySearchSchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.limit).toBe(20);
    }
  });

  it('validates memoryId UUID in memoryDeleteSchema', () => {
    expect(memoryDeleteSchema.safeParse({ memoryId: 'not-a-uuid' }).success).toBe(false);
    expect(memoryDeleteSchema.safeParse({ memoryId: '550e8400-e29b-41d4-a716-446655440000' }).success).toBe(true);
  });
});

// ── Background Agent & Scheduler Validators ───────────────────────────────────

describe('scheduler validators', () => {
  it('validates supported background agent types', () => {
    expect(backgroundAgentTypeSchema.safeParse('pm_monitor').success).toBe(true);
    expect(backgroundAgentTypeSchema.safeParse('failure_monitor').success).toBe(true);
    expect(backgroundAgentTypeSchema.safeParse('asset_risk').success).toBe(true);
    expect(backgroundAgentTypeSchema.safeParse('unknown_agent').success).toBe(false);
  });

  it('validates cron expressions in scheduleUpsertSchema', () => {
    expect(
      scheduleUpsertSchema.safeParse({
        agentType: 'pm_monitor',
        schedule: '0 7 * * *',
        enabled: true,
        configuration: { pmLeadDays: 14 },
      }).success,
    ).toBe(true);

    expect(
      scheduleUpsertSchema.safeParse({
        agentType: 'pm_monitor',
        schedule: '99 99 * * *',
      }).success,
    ).toBe(false);
  });

  it('validates scheduleToggleSchema and scheduleRunSchema UUIDs', () => {
    expect(
      scheduleToggleSchema.safeParse({
        scheduleId: '550e8400-e29b-41d4-a716-446655440000',
        enabled: true,
      }).success,
    ).toBe(true);

    expect(scheduleRunSchema.safeParse({ scheduleId: 'bad-id' }).success).toBe(false);
  });
});
