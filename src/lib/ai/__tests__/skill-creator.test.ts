/**
 * BEMMS AI — Agent Skills Manager & Skill Creator Tests
 *
 * Covers:
 *   1. SKILL.md frontmatter parsing and serialization round-trip
 *   2. Hybrid registry runtime overrides (enable/disable built-ins, add/remove custom skills)
 *   3. `skill.propose_create` tool & SYS_ADMIN-only approval gating inside `runModelWithTools`
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const mockCreateApproval = vi.fn();

vi.mock('../approvals/service', () => ({
  createApproval: (...args: unknown[]) => mockCreateApproval(...args),
}));

vi.mock('@/lib/db', () => ({ db: {} }));

import '../skills/preventive-maintenance/workflow';
import '../tools/device/search';
import '../tools/maintenance/propose-create';
import {
  applyRuntimeSkills,
  getBestSkill,
  getSkill,
  matchSkills,
} from '../skills/registry';
import {
  parseSkillMarkdown,
  serializeSkillMarkdown,
} from '../skills/markdown';
import {
  SKILL_CREATOR_MODEL_TOOL,
  filterSafeSkillTools,
  skillProposeCreateTool,
} from '../tools/skill/propose-create';
import { runModelWithTools } from '../orchestrator/tool-loop';
import type { AgentStep } from '../orchestrator/steps';
import type { ModelProvider } from '../providers/types';
import type { SessionUser } from '@/lib/auth/types';

const SYS_ADMIN: SessionUser = {
  id: 'admin-1',
  organizationId: 'org-1',
  email: 'admin@hospital.org',
  fullName: 'System Admin',
  roles: ['SYS_ADMIN'],
  avatarUrl: null,
};

const ENGINEER: SessionUser = {
  id: 'eng-1',
  organizationId: 'org-1',
  email: 'eng@hospital.org',
  fullName: 'Biomed Engineer',
  roles: ['BIOMED_ENG'],
  avatarUrl: null,
};

describe('SKILL.md Parser & Serializer', () => {
  it('parses YAML frontmatter arrays and round-trips cleanly', () => {
    const raw = `---
id: "mri-quench-safety"
name: "MRI Quench & Helium Safety"
description: "Check helium level, oxygen monitors, and quench vents before MRI work."
enabled: true
trigger_keywords: [mri, helium, quench, cryogen]
relevant_contexts: [device, maintenance_task]
required_tools: [device.search, document.search]
---

## Workflow
1. Verify oxygen sensor alarm status.
2. Check helium compressor pressure in manual.`;

    const parsed = parseSkillMarkdown(raw, 'mri-quench-safety-SKILL.md');
    expect(parsed.id).toBe('mri-quench-safety');
    expect(parsed.name).toBe('MRI Quench & Helium Safety');
    expect(parsed.triggerKeywords).toEqual(['mri', 'helium', 'quench', 'cryogen']);
    expect(parsed.relevantContextTypes).toEqual(['device', 'maintenance_task']);
    expect(parsed.requiredTools).toEqual(['device.search', 'document.search']);
    expect(parsed.systemPromptAddition).toContain('oxygen sensor');

    const serialized = serializeSkillMarkdown(parsed);
    const reparsed = parseSkillMarkdown(serialized);
    expect(reparsed.id).toBe(parsed.id);
    expect(reparsed.triggerKeywords).toEqual(parsed.triggerKeywords);
    expect(reparsed.systemPromptAddition).toBe(parsed.systemPromptAddition);
  });

  it('infers skill ID and name from markdown heading and filename when frontmatter is missing', () => {
    const parsed = parseSkillMarkdown('# Dialysis Conductivity Check\n\nCheck RO water loop.', 'dialysis-check.md');
    expect(parsed.id).toBe('dialysis-check');
    expect(parsed.name).toBe('Dialysis Conductivity Check');
    expect(parsed.relevantContextTypes).toEqual(['device', 'general']);
  });
});

describe('Hybrid Skill Registry Overrides', () => {
  beforeEach(() => {
    applyRuntimeSkills([]);
  });

  it('disables built-in skills via runtime overrides and activates custom skills', () => {
    // Built-in preventive-maintenance matches initially
    expect(getBestSkill('Check preventive maintenance schedule', 'device')?.id).toBe('preventive-maintenance');

    const pmSkill = getSkill('preventive-maintenance')!;
    applyRuntimeSkills([
      { ...pmSkill, enabled: false },
      {
        id: 'xray-dosimetry',
        name: 'X-Ray Dosimetry Audit',
        description: 'Review radiation exposure and collimator calibration.',
        enabled: true,
        source: 'custom',
        triggerKeywords: ['dosimetry', 'x-ray tube', 'collimator'],
        relevantContextTypes: ['device'],
        requiredTools: ['device.search', 'document.search'],
        systemPromptAddition: '## X-Ray Dosimetry\nCheck radiation dose logs and manual limits.',
      },
    ]);

    expect(matchSkills('Check preventive maintenance schedule').some((m) => m.skill.id === 'preventive-maintenance')).toBe(false);
    expect(getBestSkill('Review collimator calibration and x-ray tube', 'device')?.id).toBe('xray-dosimetry');

    // Resetting removes custom skills and re-enables built-ins
    applyRuntimeSkills([]);
    expect(getSkill('xray-dosimetry')).toBeUndefined();
    expect(getSkill('preventive-maintenance')?.enabled).toBe(true);
  });
});

describe('AI Skill Creator (skill.propose_create) Security & Approval Loop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateApproval.mockResolvedValue({
      id: 'approval-skill-1',
      expiresAt: new Date(Date.now() + 30 * 60 * 1000),
    });
  });

  it('blocks non-SYS_ADMIN users from executing skill.propose_create directly', async () => {
    const res = await skillProposeCreateTool.execute(
      {
        skillId: 'unsafe-skill',
        name: 'Unsafe Skill',
        description: 'Should not be permitted by non-admin',
        triggerKeywords: ['unsafe'],
        relevantContextTypes: ['device'],
        requiredTools: ['device.search'],
        systemPromptAddition: 'Do safe biomedical engineering checks with citations.',
        sessionId: '11111111-1111-1111-1111-111111111111',
      },
      ENGINEER,
    );

    expect(res.success).toBe(false);
    expect(res.error).toContain('SYS_ADMIN');
    expect(mockCreateApproval).not.toHaveBeenCalled();
  });

  it('filters out write tools so custom skills can only declare read-only tools', () => {
    const filtered = filterSafeSkillTools([
      'device.search',
      'maintenance.propose_create',
      'document.search',
    ]);
    expect(filtered).toEqual(['device.search', 'document.search']);
  });

  it('queues an approval proposal when SYS_ADMIN calls skill__propose_create in tool-loop', async () => {
    const steps: AgentStep[] = [];
    let callCount = 0;

    const mockProvider: ModelProvider = {
      id: 'mock-openai',
      name: 'Mock OpenAI',
      generate: vi.fn().mockImplementation(async () => {
        callCount++;
        if (callCount === 1) {
          return {
            content: '',
            modelId: 'gpt-4o',
            toolCalls: [
              {
                id: 'tc-skill-1',
                toolName: 'skill__propose_create',
                arguments: {
                  skillId: 'dialysis-water-ro',
                  name: 'Dialysis RO Water Quality',
                  description: 'Inspect reverse osmosis conductivity and endotoxin test logs.',
                  triggerKeywords: ['dialysis', 'ro water', 'conductivity'],
                  relevantContextTypes: ['device', 'maintenance_task'],
                  requiredTools: ['device.search', 'document.search'],
                  systemPromptAddition: '## Dialysis RO Water Skill\n1. Check daily conductivity logs.\n2. Verify AAMI water limits.',
                },
              },
            ],
          };
        }
        return {
          content: 'I drafted the Dialysis RO Water Quality skill for your confirmation.',
          modelId: 'gpt-4o',
        };
      }),
    };

    const result = await runModelWithTools({
      provider: mockProvider,
      modelId: 'gpt-4o',
      messages: [{ role: 'user', content: 'Create a skill for dialysis RO water checks' }],
      systemPrompt: 'System',
      extraModelTools: [{ llmTool: SKILL_CREATOR_MODEL_TOOL, toolDef: skillProposeCreateTool }],
      actor: SYS_ADMIN,
      sessionId: 'session-admin-1',
      emit: (s) => steps.push(s),
    });

    expect(result.approvalsProposed).toBe(1);
    expect(mockCreateApproval).toHaveBeenCalledTimes(1);
    expect(mockCreateApproval.mock.calls[0][0].toolName).toBe('skill.propose_create');

    const approvalStep = steps.find((s) => s.type === 'approval_proposed');
    expect(approvalStep).toBeDefined();
    if (approvalStep?.type === 'approval_proposed') {
      expect(approvalStep.toolName).toBe('skill.propose_create');
      expect(approvalStep.actionLabel).toBe('Create Agent Skill');
    }
  });
});
