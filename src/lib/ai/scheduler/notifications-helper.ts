/**
 * BEMMS AI — Background Agent Notification Helper
 *
 * Shared helper for resolving scoped recipients within an organization and
 * delivering notifications via the existing BEMMS createNotification() system.
 */

import { db } from '@/lib/db';
import { roles, userRoleAssignments, users } from '@/lib/db/schema';
import { eq, and, inArray, or, isNull } from 'drizzle-orm';
import { createNotification } from '@/lib/notifications/create';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:scheduler:notify');

export type BackgroundNotificationType = 'pm_due_soon' | 'pm_overdue' | 'system_alert';

export interface NotifyOrgTeamParams {
  organizationId: string;
  roleCodes: string[];
  notificationType: BackgroundNotificationType;
  title: string;
  body: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  actionUrl?: string;
}

/**
 * Find active user IDs in `organizationId` that hold any of `roleCodes`.
 */
export async function findOrgRecipientIdsByRole(
  organizationId: string,
  roleCodes: string[],
): Promise<string[]> {
  if (roleCodes.length === 0) return [];

  // Match case-insensitively across standard uppercase/lowercase role codes
  const normalizedVariants = Array.from(
    new Set(roleCodes.flatMap((c) => [c.toUpperCase(), c.toLowerCase(), c])),
  );

  const matchedRoles = await db.query.roles.findMany({
    where: inArray(roles.code, normalizedVariants),
    columns: { id: true },
  });

  if (matchedRoles.length === 0) return [];

  const assignments = await db.query.userRoleAssignments.findMany({
    where: and(
      inArray(userRoleAssignments.roleId, matchedRoles.map((r) => r.id)),
      or(eq(userRoleAssignments.status, 'active'), isNull(userRoleAssignments.status)),
    ),
    columns: { userId: true, organizationId: true },
  });

  const candidateIds = Array.from(
    new Set(
      assignments
        .filter((a) => !a.organizationId || a.organizationId === organizationId)
        .map((a) => a.userId),
    ),
  );

  if (candidateIds.length === 0) return [];

  const activeOrgUsers = await db.query.users.findMany({
    where: and(
      inArray(users.id, candidateIds),
      eq(users.organizationId, organizationId),
      eq(users.accountStatus, 'active'),
    ),
    columns: { id: true },
  });

  return activeOrgUsers.map((u) => u.id);
}

/**
 * Send a notification to all matching active team members in an organization
 * using BEMMS's existing createNotification() + push dispatcher.
 */
export async function notifyOrgTeam(params: NotifyOrgTeamParams): Promise<number> {
  const recipientIds = await findOrgRecipientIdsByRole(params.organizationId, params.roleCodes);
  if (recipientIds.length === 0) {
    log.debug('No matching recipients found for background notification', {
      organizationId: params.organizationId,
      roleCodes: params.roleCodes,
    });
    return 0;
  }

  let sentCount = 0;
  for (const recipientUserId of recipientIds) {
    try {
      await createNotification({
        organizationId: params.organizationId,
        recipientUserId,
        notificationType: params.notificationType,
        title: params.title,
        body: params.body,
        relatedEntityType: params.relatedEntityType,
        relatedEntityId: params.relatedEntityId,
        actionUrl: params.actionUrl,
      });
      sentCount += 1;
    } catch (err: unknown) {
      log.warn('Failed to send background agent notification to recipient', {
        recipientUserId,
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  }

  return sentCount;
}
