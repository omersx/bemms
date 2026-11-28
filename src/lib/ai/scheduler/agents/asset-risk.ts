/**
 * BEMMS AI Background Agent — Asset Risk Agent
 *
 * Scheduled weekly (default "0 8 * * 1"):
 * 1. Evaluates active devices using failure frequency, maintenance cost, equipment age, and criticality
 * 2. Computes transparent 0-100 risk scores
 * 3. Flags high-risk equipment and notifies management
 */

import { db } from '@/lib/db';
import {
  devices,
  departments,
  maintenanceRecords,
  maintenanceTasks,
  maintenanceCosts,
} from '@/lib/db/schema';
import { eq, and, gte, inArray, or } from 'drizzle-orm';
import { resolveUserKnowledgeScope } from '../../knowledge/scope';
import { getDefaultProvider } from '../../providers/registry';
import { registerBackgroundAgent } from '../registry';
import { notifyOrgTeam } from '../notifications-helper';
import type {
  BackgroundAgentContext,
  BackgroundAgentDefinition,
  BackgroundAgentFinding,
  BackgroundAgentRunResult,
} from '../types';
import { getLogger } from '@/lib/logger';

const log = getLogger('ai:scheduler:asset-risk');

export interface AssetRiskInput {
  criticalityLevel: string | null;
  failureCount: number;
  totalMaintenanceCost: number;
  purchaseCost?: number | null;
  ageYears: number;
}

export interface AssetRiskBreakdown {
  totalScore: number;
  riskTier: 'low' | 'medium' | 'high' | 'critical';
  components: {
    criticalityScore: number;
    failureScore: number;
    costScore: number;
    ageScore: number;
  };
}

const CRITICALITY_RISK_POINTS: Record<string, number> = {
  critical: 30,
  high: 20,
  medium: 10,
  low: 5,
};

/**
 * Pure deterministic risk scoring formula (0-100 points):
 * - Criticality (max 30): critical=30, high=20, medium=10, low=5
 * - Failure frequency (max 35): 7 points per corrective/failed record in window
 * - Cost ratio (max 20): annual maintenance cost relative to purchase cost (or $5000 baseline)
 * - Age (max 15): 1.5 points per year in service
 */
export function calculateAssetRiskScore(
  input: AssetRiskInput,
  highRiskThreshold = 60,
): AssetRiskBreakdown {
  const criticalityScore = CRITICALITY_RISK_POINTS[input.criticalityLevel || 'medium'] ?? 10;
  const failureScore = Math.min(35, Math.max(0, input.failureCount) * 7);

  const baseline = input.purchaseCost && input.purchaseCost > 0 ? input.purchaseCost * 0.2 : 5000;
  const costRatio = Math.max(0, input.totalMaintenanceCost) / baseline;
  const costScore = Math.min(20, Math.round(costRatio * 20));

  const ageScore = Math.min(15, Math.max(0, Math.floor(input.ageYears * 1.5)));

  const totalScore = Math.min(100, criticalityScore + failureScore + costScore + ageScore);

  let riskTier: AssetRiskBreakdown['riskTier'] = 'low';
  if (totalScore >= 75) riskTier = 'critical';
  else if (totalScore >= highRiskThreshold) riskTier = 'high';
  else if (totalScore >= 35) riskTier = 'medium';

  return {
    totalScore,
    riskTier,
    components: {
      criticalityScore,
      failureScore,
      costScore,
      ageScore,
    },
  };
}

async function runAssetRiskAgent(ctx: BackgroundAgentContext): Promise<BackgroundAgentRunResult> {
  const startTime = Date.now();
  const lookbackDays = ctx.config.riskLookbackDays ?? 365;
  const highRiskThreshold = ctx.config.highRiskScoreThreshold ?? 60;
  const since = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);
  const now = new Date();

  const scope = await resolveUserKnowledgeScope(ctx.actor);
  if (!scope.organizationId) {
    return {
      agentType: 'asset_risk',
      organizationId: ctx.organizationId,
      status: 'failed',
      summary: 'No organization scope resolved',
      findings: [],
      notificationsSent: 0,
      proposalsCreated: 0,
      sourceRecordIds: [],
      durationMs: Date.now() - startTime,
      error: 'No organization scope resolved',
    };
  }

  const deviceConditions = [
    eq(devices.organizationId, scope.organizationId),
    eq(devices.lifecycleStatus, 'active'),
  ];

  if (!scope.isUnrestricted) {
    if (scope.hospitalIds.length > 0) {
      deviceConditions.push(inArray(devices.hospitalId, scope.hospitalIds));
    }
    if (scope.departmentIds.length > 0) {
      deviceConditions.push(inArray(devices.departmentId, scope.departmentIds));
    }
  }

  const activeDevices = await db
    .select({
      id: devices.id,
      name: devices.name,
      internalCode: devices.internalCode,
      criticalityLevel: devices.criticalityLevel,
      purchaseCost: devices.purchaseCost,
      purchaseDate: devices.purchaseDate,
      installationDate: devices.installationDate,
      commissioningDate: devices.commissioningDate,
      departmentName: departments.name,
    })
    .from(devices)
    .leftJoin(departments, eq(devices.departmentId, departments.id))
    .where(and(...deviceConditions))
    .limit(500);

  if (activeDevices.length === 0) {
    return {
      agentType: 'asset_risk',
      organizationId: ctx.organizationId,
      status: 'success',
      summary: 'No active devices in scope for asset risk evaluation.',
      findings: [],
      notificationsSent: 0,
      proposalsCreated: 0,
      sourceRecordIds: [],
      durationMs: Date.now() - startTime,
    };
  }

  const deviceIds = activeDevices.map((d) => d.id);

  // Load finalized failure/corrective records in window
  const failureRows = await db
    .select({
      deviceId: maintenanceRecords.deviceId,
    })
    .from(maintenanceRecords)
    .where(and(
      eq(maintenanceRecords.organizationId, scope.organizationId),
      eq(maintenanceRecords.isFinalized, true),
      gte(maintenanceRecords.completedAt, since),
      inArray(maintenanceRecords.deviceId, deviceIds),
      or(
        eq(maintenanceRecords.maintenanceType, 'corrective_maintenance'),
        eq(maintenanceRecords.maintenanceType, 'troubleshooting'),
        eq(maintenanceRecords.finalResultCode, 'failed'),
      )!,
    ));

  const failureCounts = new Map<string, number>();
  for (const r of failureRows) {
    failureCounts.set(r.deviceId, (failureCounts.get(r.deviceId) || 0) + 1);
  }

  // Load maintenance costs in window via maintenanceTasks -> devices
  const costRows = await db
    .select({
      deviceId: maintenanceTasks.deviceId,
      amount: maintenanceCosts.amount,
    })
    .from(maintenanceCosts)
    .innerJoin(maintenanceTasks, eq(maintenanceCosts.maintenanceTaskId, maintenanceTasks.id))
    .where(and(
      eq(maintenanceTasks.organizationId, scope.organizationId),
      inArray(maintenanceTasks.deviceId, deviceIds),
      gte(maintenanceCosts.recordedAt, since),
    ));

  const costTotals = new Map<string, number>();
  for (const c of costRows) {
    costTotals.set(c.deviceId, (costTotals.get(c.deviceId) || 0) + Number(c.amount || 0));
  }

  const evaluated = activeDevices.map((d) => {
    const startDateStr = d.installationDate || d.commissioningDate || d.purchaseDate;
    const ageYears = startDateStr
      ? Math.max(0, (now.getTime() - new Date(startDateStr).getTime()) / (1000 * 60 * 60 * 24 * 365.25))
      : 0;
    const failureCount = failureCounts.get(d.id) || 0;
    const totalMaintenanceCost = costTotals.get(d.id) || 0;
    const purchaseCost = d.purchaseCost ? Number(d.purchaseCost) : null;

    const breakdown = calculateAssetRiskScore(
      {
        criticalityLevel: d.criticalityLevel,
        failureCount,
        totalMaintenanceCost,
        purchaseCost,
        ageYears,
      },
      highRiskThreshold,
    );

    return {
      ...d,
      failureCount,
      totalMaintenanceCost,
      ageYears: Math.round(ageYears * 10) / 10,
      breakdown,
    };
  });

  const highRiskDevices = evaluated
    .filter((e) => e.breakdown.totalScore >= highRiskThreshold)
    .sort((a, b) => b.breakdown.totalScore - a.breakdown.totalScore);

  const findings: BackgroundAgentFinding[] = highRiskDevices.map((d) => ({
    severity: d.breakdown.riskTier === 'critical' ? 'critical' : 'warning',
    title: `High-risk asset (${d.breakdown.totalScore}/100): ${d.name} (${d.internalCode})`,
    description:
      `Criticality: ${d.criticalityLevel || 'medium'}, Failures (${lookbackDays}d): ${d.failureCount}, ` +
      `Cost: $${d.totalMaintenanceCost}, Age: ${d.ageYears}y` +
      (d.departmentName ? `, Dept: ${d.departmentName}` : ''),
    deviceId: d.id,
    metadata: {
      riskScore: d.breakdown.totalScore,
      riskTier: d.breakdown.riskTier,
      components: d.breakdown.components,
    },
  }));

  let reportSummary =
    highRiskDevices.length > 0
      ? `Asset Risk Report: ${highRiskDevices.length} high-risk asset(s) flagged out of ${activeDevices.length} active devices. Top asset: ${highRiskDevices[0].name} (score ${highRiskDevices[0].breakdown.totalScore}/100).`
      : `Asset Risk Report: 0 high-risk assets flagged across ${activeDevices.length} active devices.`;

  const provider = getDefaultProvider();
  if (provider && highRiskDevices.length > 0) {
    try {
      const digest = highRiskDevices
        .slice(0, 5)
        .map((d) => `- ${d.name} (${d.internalCode}): score ${d.breakdown.totalScore}/100, failures=${d.failureCount}, cost=$${d.totalMaintenanceCost}, age=${d.ageYears}y`)
        .join('\n');

      const response = await provider.generate({
        systemPrompt:
          'You are a biomedical asset risk analyst summarizing flagged hospital equipment concisely for management using ONLY the provided figures.',
        messages: [{ role: 'user', content: digest }],
        temperature: 0.2,
        maxTokens: 350,
      });
      if (response.content.trim()) {
        reportSummary = response.content.trim();
      }
    } catch (err: unknown) {
      log.warn('LLM risk insight failed; using deterministic report', {
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  }

  let notificationsSent = 0;
  if (highRiskDevices.length > 0) {
    const roleCodes = ctx.config.notifyRoles || ['BIOMED_MGR', 'HOSP_ADMIN', 'ORG_ADMIN'];
    notificationsSent = await notifyOrgTeam({
      organizationId: ctx.organizationId,
      roleCodes,
      notificationType: 'system_alert',
      title: `Weekly Asset Risk Report: ${highRiskDevices.length} high-risk device(s)`,
      body: reportSummary.slice(0, 500),
      relatedEntityType: 'device',
      relatedEntityId: highRiskDevices[0].id,
      actionUrl: '/reports',
    });
  }

  return {
    agentType: 'asset_risk',
    organizationId: ctx.organizationId,
    status: 'success',
    summary: `Evaluated ${activeDevices.length} active device(s); ${highRiskDevices.length} flagged as high-risk (score >= ${highRiskThreshold}).`,
    findings,
    notificationsSent,
    proposalsCreated: 0,
    sourceRecordIds: highRiskDevices.map((d) => d.id),
    durationMs: Date.now() - startTime,
  };
}

const assetRiskAgent: BackgroundAgentDefinition = {
  type: 'asset_risk',
  name: 'Asset Risk Agent',
  description:
    'Analyzes active equipment failure frequency, maintenance cost, age, and criticality to flag high-risk medical assets.',
  defaultCron: '0 8 * * 1',
  run: runAssetRiskAgent,
};

registerBackgroundAgent(assetRiskAgent);
export { assetRiskAgent };
