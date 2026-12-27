/**
 * BEMMS AI Tool — Engineer List / Lookup
 *
 * Searches biomedical engineers and organization staff safely so the Copilot
 * can resolve an engineer's name into a userId UUID for `engineer_activity`,
 * `ticket_search`, `maintenance_search`, or `maintenance_records`.
 *
 * Security invariants:
 * - Strictly organization-scoped (and hospital-scoped when restricted).
 * - Never exposes sensitive auth or personal fields (no passwordHash, phone,
 *   mobileNumber, or notificationPreferences).
 */

import { z } from 'zod';
import { and, asc, eq, ilike, inArray, or, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db';
import {
  engineerDutyStatusValues,
  engineerProfiles,
  hospitals,
  users,
} from '@/lib/db/schema';
import { registerTool } from '../registry';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import type { ToolDefinition, ToolResult } from '../types';
import type { SessionUser } from '@/lib/auth/types';

const inputSchema = z.object({
  text: z.string().max(150).optional(),
  dutyStatus: z.enum(engineerDutyStatusValues).optional(),
  hospitalId: z.string().uuid().optional(),
  onlyWithEngineerProfile: z.boolean().default(false),
  limit: z.number().int().min(1).max(50).default(20),
});

export type EngineerListInput = z.infer<typeof inputSchema>;

export interface EngineerListItem {
  id: string;
  fullName: string;
  employeeIdentifier: string | null;
  jobTitle: string | null;
  specialization: string | null;
  dutyStatus: string | null;
  shiftHours: string | null;
  hospitalId: string | null;
  hospital: string | null;
  hasEngineerProfile: boolean;
}

export interface EngineerListResult {
  engineers: EngineerListItem[];
  totalFound: number;
}

async function executeEngineerList(
  input: EngineerListInput,
  actor: SessionUser,
): Promise<ToolResult<EngineerListResult>> {
  try {
    const scope = await resolveUserKnowledgeScope(actor);
    if (!scope.organizationId) {
      return { success: false, error: 'No organization context' };
    }

    const conditions: SQL[] = [
      eq(users.organizationId, scope.organizationId),
      eq(users.accountStatus, 'active'),
    ];

    if (input.hospitalId) {
      conditions.push(eq(engineerProfiles.hospitalId, input.hospitalId));
    } else if (!scope.isUnrestricted && scope.hospitalIds.length > 0) {
      conditions.push(inArray(engineerProfiles.hospitalId, scope.hospitalIds));
    }

    if (input.dutyStatus) {
      conditions.push(eq(engineerProfiles.dutyStatus, input.dutyStatus));
    }

    if (input.text?.trim()) {
      const pattern = `%${input.text.trim()}%`;
      conditions.push(
        or(
          ilike(users.fullName, pattern),
          ilike(users.employeeIdentifier, pattern),
          ilike(users.jobTitle, pattern),
          ilike(engineerProfiles.jobTitle, pattern),
          ilike(engineerProfiles.specialization, pattern),
        )!,
      );
    }

    const baseQuery = db
      .select({
        id: users.id,
        fullName: users.fullName,
        employeeIdentifier: users.employeeIdentifier,
        userJobTitle: users.jobTitle,
        profileId: engineerProfiles.id,
        profileJobTitle: engineerProfiles.jobTitle,
        specialization: engineerProfiles.specialization,
        dutyStatus: engineerProfiles.dutyStatus,
        shiftHours: engineerProfiles.shiftHours,
        hospitalId: engineerProfiles.hospitalId,
        hospitalName: hospitals.name,
      })
      .from(users);

    const joined = input.onlyWithEngineerProfile || input.dutyStatus || input.hospitalId
      ? baseQuery.innerJoin(engineerProfiles, eq(engineerProfiles.userId, users.id))
      : baseQuery.leftJoin(engineerProfiles, eq(engineerProfiles.userId, users.id));

    const rows = await joined
      .leftJoin(hospitals, eq(engineerProfiles.hospitalId, hospitals.id))
      .where(and(...conditions))
      .orderBy(asc(users.fullName))
      .limit(input.limit);

    const engineers: EngineerListItem[] = rows.map((r) => ({
      id: r.id,
      fullName: r.fullName,
      employeeIdentifier: r.employeeIdentifier,
      jobTitle: r.profileJobTitle ?? r.userJobTitle ?? null,
      specialization: r.specialization ?? null,
      dutyStatus: r.dutyStatus ?? null,
      shiftHours: r.shiftHours ?? null,
      hospitalId: r.hospitalId ?? null,
      hospital: r.hospitalName ?? null,
      hasEngineerProfile: Boolean(r.profileId),
    }));

    return {
      success: true,
      data: {
        engineers,
        totalFound: engineers.length,
      },
      sourceRecordIds: engineers.map((e) => e.id),
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Engineer lookup failed';
    return { success: false, error: message };
  }
}

const engineerListTool: ToolDefinition<EngineerListInput, EngineerListResult> = {
  name: 'engineer.list',
  description:
    'Search active biomedical engineers and staff by name, employee ID, job title, specialization, or duty status. ' +
    'Returns safe profile info and userId UUIDs to pass into engineer_activity, ticket_search, maintenance_search, or maintenance_records.',
  category: 'read',
  inputSchema,
  requiresApproval: false,
  execute: executeEngineerList,
};

registerTool(engineerListTool);
export { engineerListTool };
