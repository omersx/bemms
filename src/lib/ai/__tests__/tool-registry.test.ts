import { describe, it, expect, beforeEach } from 'vitest';
import { z } from 'zod';
import { registerTool, getTool, getAllTools, getReadTools, getToolDefinitionsForModel } from '../tools/registry';
import type { ToolDefinition, ToolResult } from '../tools/types';

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeMockTool(
  name: string,
  category: 'read' | 'write' = 'read',
  requiresApproval = false,
): ToolDefinition<{ query: string }, { items: string[] }> {
  return {
    name,
    description: `Mock tool: ${name}`,
    category,
    inputSchema: z.object({ query: z.string() }),
    requiresApproval,
    execute: async (input) => ({
      success: true,
      data: { items: [`result for ${input.query}`] },
      sourceRecordIds: ['test-id-1'],
    }),
  };
}

// ── Tool Registry ─────────────────────────────────────────────────────────────

describe('Tool Registry', () => {
  // Note: Since the registry is a module-level singleton, tools registered
  // in one test persist to the next. Tests are written to account for this.

  it('registers a tool and retrieves it by name', () => {
    const tool = makeMockTool('test.register');
    registerTool(tool);

    const retrieved = getTool('test.register');
    expect(retrieved).toBeDefined();
    expect(retrieved!.name).toBe('test.register');
    expect(retrieved!.description).toBe('Mock tool: test.register');
  });

  it('returns undefined for unregistered tool', () => {
    const result = getTool('nonexistent.tool');
    expect(result).toBeUndefined();
  });

  it('overwrites tool with same name on re-registration', () => {
    const toolV1 = makeMockTool('test.overwrite');
    const toolV2: ToolDefinition = {
      ...makeMockTool('test.overwrite'),
      description: 'Updated description',
    };

    registerTool(toolV1);
    registerTool(toolV2);

    const retrieved = getTool('test.overwrite');
    expect(retrieved!.description).toBe('Updated description');
  });

  it('getAllTools returns all registered tools', () => {
    registerTool(makeMockTool('test.getAll1'));
    registerTool(makeMockTool('test.getAll2'));

    const all = getAllTools();
    expect(all.length).toBeGreaterThanOrEqual(2);

    const names = all.map((t) => t.name);
    expect(names).toContain('test.getAll1');
    expect(names).toContain('test.getAll2');
  });

  it('getReadTools returns only read category tools', () => {
    registerTool(makeMockTool('test.readOnly', 'read'));
    registerTool(makeMockTool('test.writeOnly', 'write'));

    const readTools = getReadTools();
    const readNames = readTools.map((t) => t.name);

    expect(readNames).toContain('test.readOnly');
    expect(readNames).not.toContain('test.writeOnly');
  });

  it('getToolDefinitionsForModel returns name, description, parameters', () => {
    registerTool(makeMockTool('test.modelDef'));

    const defs = getToolDefinitionsForModel();
    const def = defs.find((d) => d.name === 'test.modelDef');

    expect(def).toBeDefined();
    expect(def!.name).toBe('test.modelDef');
    expect(def!.description).toBe('Mock tool: test.modelDef');
    expect(def!.parameters).toBeDefined();
  });

  it('tool execution returns expected result shape', async () => {
    const tool = makeMockTool('test.execute');
    registerTool(tool);

    const retrieved = getTool('test.execute')!;
    const result: ToolResult = await retrieved.execute(
      { query: 'ventilator' },
      { id: 'user-1', email: 'test@example.com', fullName: 'Test User', organizationId: 'org-1', roles: ['BIOMED_ENG'], avatarUrl: null } as any,
    );

    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();
    expect(result.data!.items).toContain('result for ventilator');
    expect(result.sourceRecordIds).toContain('test-id-1');
  });

  it('write tool has requiresApproval = true', () => {
    const writeTool = makeMockTool('test.writeApproval', 'write', true);
    registerTool(writeTool);

    const retrieved = getTool('test.writeApproval')!;
    expect(retrieved.category).toBe('write');
    expect(retrieved.requiresApproval).toBe(true);
  });

  it('tool input schema validates correctly', () => {
    const tool = makeMockTool('test.schemaValidation');
    registerTool(tool);

    const retrieved = getTool('test.schemaValidation')!;

    // Valid input
    const validResult = retrieved.inputSchema.safeParse({ query: 'test' });
    expect(validResult.success).toBe(true);

    // Invalid input — missing required field
    const invalidResult = retrieved.inputSchema.safeParse({});
    expect(invalidResult.success).toBe(false);

    // Invalid input — wrong type
    const wrongTypeResult = retrieved.inputSchema.safeParse({ query: 123 });
    expect(wrongTypeResult.success).toBe(false);
  });
});
