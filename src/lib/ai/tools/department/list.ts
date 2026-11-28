/**
 * BEMMS AI Tool — Department List
 *
 * Lists departments the user can access within their scope.
 */

import { z } from 'zod';
import { eq, and, inArray } from 'drizzle-orm';
import { db } from '@/lib/db';
import { departments, hospitals } from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  hospitalId: z.string().uuid().optional(),
  status: z.enum(['active', 'inactive', 'archived']).default('active'),
  limit: z.number().int().min(1).max(100).default(50),
});

type DepartmentListInput = z.infer<typeof inputSchema>;

interface DepartmentListResult {
  departments: Array<{
    id: string;
    name: string;
    code: string;
    departmentType: string | null;
    status: string | null;
    hospital: string | null;
    hospitalId: string;
  }>;
  totalFound: number;
}

async function executeDepartmentList(
  input: DepartmentListInput,
  actor: SessionUser,
): Promise<ToolResult<DepartmentListResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    const conditions = [
      eq(departments.organizationId, scope.organizationId),
      eq(departments.status, input.status as any),
    ];

    if (!scope.isUnrestricted) {
      if (scope.hospitalIds.length > 0) {
        conditions.push(inArray(departments.hospitalId, scope.hospitalIds));
      }
      if (scope.departmentIds.length > 0) {
        conditions.push(inArray(departments.id, scope.departmentIds));
      }
    }

    if (input.hospitalId) {
      conditions.push(eq(departments.hospitalId, input.hospitalId));
    }

    const rows = await db
      .select({
        id: departments.id,
        name: departments.name,
        code: departments.code,
        departmentType: departments.departmentType,
        status: departments.status,
        hospitalId: departments.hospitalId,
        hospitalName: hospitals.name,
      })
      .from(departments)
      .leftJoin(hospitals, eq(departments.hospitalId, hospitals.id))
      .where(and(...conditions))
      .orderBy(departments.name)
      .limit(input.limit);

    const result: DepartmentListResult = {
      departments: rows.map((r) => ({
        id: r.id,
        name: r.name,
        code: r.code,
        departmentType: r.departmentType,
        status: r.status,
        hospital: r.hospitalName,
        hospitalId: r.hospitalId,
      })),
      totalFound: rows.length,
    };

    return {
      success: true,
      data: result,
      sourceRecordIds: rows.map((r) => r.id),
    };
  } catch (error: any) {
    return { success: false, error: error.message || 'Department list failed' };
  }
}

const departmentListTool: ToolDefinition<DepartmentListInput, DepartmentListResult> = {
  name: 'department.list',
  description:
    'List departments within the user\'s authorized scope. ' +
    'Can filter by hospital and status. Returns department name, code, type, and hospital.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeDepartmentList,
};

registerTool(departmentListTool);
export { departmentListTool };
