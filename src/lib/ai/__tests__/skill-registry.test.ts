import { describe, it, expect, beforeEach } from 'vitest';
import {
  registerSkill,
  getSkill,
  getAllSkills,
  matchSkills,
  getBestSkill,
} from '../skills/registry';
import type { SkillDefinition } from '../skills/types';

// Side-effect imports — trigger built-in skill registration at module load
import '../skills/preventive-maintenance/workflow';
import '../skills/failure-analysis/workflow';
import '../skills/equipment-analysis/workflow';
import '../skills/biomedical-reporting/workflow';

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeMockSkill(id: string, overrides?: Partial<SkillDefinition>): SkillDefinition {
  return {
    id,
    name: `Mock Skill: ${id}`,
    description: `A test skill: ${id}`,
    triggerKeywords: ['test keyword'],
    relevantContextTypes: ['device'],
    requiredTools: ['device.search'],
    systemPromptAddition: `Test prompt for ${id}`,
    ...overrides,
  };
}

// ── Skill Registry ────────────────────────────────────────────────────────────

describe('Skill Registry', () => {
  it('registers a skill and retrieves it by ID', () => {
    const skill = makeMockSkill('test.register-skill');
    registerSkill(skill);

    const retrieved = getSkill('test.register-skill');
    expect(retrieved).toBeDefined();
    expect(retrieved!.id).toBe('test.register-skill');
    expect(retrieved!.name).toBe('Mock Skill: test.register-skill');
  });

  it('returns undefined for unregistered skill', () => {
    expect(getSkill('nonexistent.skill')).toBeUndefined();
  });

  it('getAllSkills returns all registered skills', () => {
    registerSkill(makeMockSkill('test.getAll-s1'));
    registerSkill(makeMockSkill('test.getAll-s2'));

    const all = getAllSkills();
    const ids = all.map((s) => s.id);
    expect(ids).toContain('test.getAll-s1');
    expect(ids).toContain('test.getAll-s2');
  });

  it('overwrites skill with same ID', () => {
    registerSkill(makeMockSkill('test.overwrite-skill'));
    registerSkill(makeMockSkill('test.overwrite-skill', { name: 'Updated' }));

    const retrieved = getSkill('test.overwrite-skill');
    expect(retrieved!.name).toBe('Updated');
  });
});

// ── Skill Matching ────────────────────────────────────────────────────────────

describe('Skill Matching', () => {
  it('matches by keyword', () => {
    registerSkill(makeMockSkill('test.match-kw', {
      triggerKeywords: ['ventilator battery', 'power failure'],
    }));

    const matches = matchSkills('The ventilator battery keeps failing');
    const match = matches.find((m) => m.skill.id === 'test.match-kw');
    expect(match).toBeDefined();
    expect(match!.matchedKeywords).toContain('ventilator battery');
  });

  it('matches multiple keywords and scores higher', () => {
    registerSkill(makeMockSkill('test.multi-kw', {
      triggerKeywords: ['preventive maintenance', 'pm schedule', 'pm overdue'],
    }));

    const matches = matchSkills('Show me the pm schedule and pm overdue items');
    const match = matches.find((m) => m.skill.id === 'test.multi-kw');
    expect(match).toBeDefined();
    expect(match!.matchedKeywords.length).toBeGreaterThanOrEqual(2);
    expect(match!.score).toBeGreaterThanOrEqual(2);
  });

  it('adds context relevance bonus', () => {
    registerSkill(makeMockSkill('test.ctx-match', {
      triggerKeywords: ['device details'],
      relevantContextTypes: ['device'],
    }));

    const withContext = matchSkills('Show device details', 'device');
    const withoutContext = matchSkills('Show device details', 'general');

    const matchWith = withContext.find((m) => m.skill.id === 'test.ctx-match');
    const matchWithout = withoutContext.find((m) => m.skill.id === 'test.ctx-match');

    expect(matchWith!.contextRelevant).toBe(true);
    expect(matchWith!.score).toBeGreaterThan(matchWithout!.score);
  });

  it('returns empty for no match', () => {
    registerSkill(makeMockSkill('test.no-match', {
      triggerKeywords: ['zzz-unique-keyword-zzz'],
      relevantContextTypes: [],
    }));

    const matches = matchSkills('something completely unrelated');
    const match = matches.find((m) => m.skill.id === 'test.no-match');
    expect(match).toBeUndefined();
  });

  it('sorts by score descending', () => {
    registerSkill(makeMockSkill('test.sort-low', {
      triggerKeywords: ['maintenance-sort-test'],
    }));
    registerSkill(makeMockSkill('test.sort-high', {
      triggerKeywords: ['maintenance-sort-test', 'overdue-sort-test'],
    }));

    const matches = matchSkills('maintenance-sort-test overdue-sort-test');
    const lowIdx = matches.findIndex((m) => m.skill.id === 'test.sort-low');
    const highIdx = matches.findIndex((m) => m.skill.id === 'test.sort-high');
    expect(highIdx).toBeLessThan(lowIdx);
  });
});

// ── getBestSkill ──────────────────────────────────────────────────────────────

describe('getBestSkill', () => {
  it('returns the best matching skill', () => {
    registerSkill(makeMockSkill('test.best-match', {
      triggerKeywords: ['unique-best-match-keyword'],
    }));

    const best = getBestSkill('Tell me about unique-best-match-keyword');
    expect(best).toBeDefined();
    expect(best!.id).toBe('test.best-match');
  });

  it('returns undefined when no match meets threshold', () => {
    const best = getBestSkill('xyzzy-no-match-at-all', 'general', 5);
    expect(best).toBeUndefined();
  });

  it('respects minimum score', () => {
    registerSkill(makeMockSkill('test.min-score', {
      triggerKeywords: ['min-score-kw'],
    }));

    // With minScore=1, should match (1 keyword = score 1)
    const match1 = getBestSkill('min-score-kw', undefined, 1);
    expect(match1).toBeDefined();

    // With minScore=5, should not match
    const match5 = getBestSkill('min-score-kw', undefined, 5);
    expect(match5).toBeUndefined();
  });
});

// ── Built-in Skills ───────────────────────────────────────────────────────────

describe('Built-in Skills', () => {
  it('has preventive-maintenance skill registered', () => {
    const skill = getSkill('preventive-maintenance');
    expect(skill).toBeDefined();
    expect(skill!.triggerKeywords.length).toBeGreaterThan(0);
    expect(skill!.requiredTools.length).toBeGreaterThan(0);
    expect(skill!.systemPromptAddition).toContain('Preventive Maintenance');
  });

  it('has failure-analysis skill registered', () => {
    const skill = getSkill('failure-analysis');
    expect(skill).toBeDefined();
    expect(skill!.triggerKeywords).toContain('failure');
    expect(skill!.relevantContextTypes).toContain('device');
  });

  it('has equipment-analysis skill registered', () => {
    const skill = getSkill('equipment-analysis');
    expect(skill).toBeDefined();
    expect(skill!.triggerKeywords).toContain('equipment status');
  });

  it('has biomedical-reporting skill registered', () => {
    const skill = getSkill('biomedical-reporting');
    expect(skill).toBeDefined();
    expect(skill!.triggerKeywords).toContain('report');
  });

  it('PM skill matches PM-related queries', () => {
    const best = getBestSkill('What is the preventive maintenance schedule for this device?', 'device');
    expect(best).toBeDefined();
    expect(best!.id).toBe('preventive-maintenance');
  });

  it('failure skill matches failure-related queries', () => {
    const matches = matchSkills('Why does this device keep failing?', 'device');
    const failureMatch = matches.find((m) => m.skill.id === 'failure-analysis');
    expect(failureMatch).toBeDefined();
    expect(failureMatch!.matchedKeywords.length).toBeGreaterThan(0);
  });
});
