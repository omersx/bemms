/**
 * BEMMS AI — Background Agent & Scheduler Types
 *
 * Defines interfaces for background monitoring agents, cron schedules,
 * service-account execution contexts, findings, and run summaries.
 *
 * Safety rules:
 * - Background agents run within an org-scoped system service account
 * - Background agents NEVER execute direct writes — only create pending proposals
 * - Every run is fully audited in agent_audit_events
 */

import type { SessionUser } from '@/lib/auth/types';

// ── Agent & schedule types ────────────────────────────────────────────────────

export type BackgroundAgentType = 'pm_monitor' | 'failure_monitor' | 'asset_risk';

export type ScheduleRunStatus = 'success' | 'failed' | 'skipped';

export type ScheduleTriggerSource = 'cron' | 'manual' | 'event';

export interface ScheduleConfiguration {
  /** Days ahead to warn about upcoming PM tasks (pm_monitor, default: 7) */
  pmLeadDays?: number;
  /** Whether to notify when 0 overdue/upcoming PM tasks exist (default: false) */
  notifyWhenEmpty?: boolean;

  /** Days of finalized records to scan for repeated failures (failure_monitor, default: 90) */
  failureLookbackDays?: number;
  /** Minimum repeat failure count on a device to trigger alert (failure_monitor, default: 3) */
  repeatFailureThreshold?: number;
  /** Create a pending approval draft maintenance task when pattern found (failure_monitor, default: false) */
  autoProposeTask?: boolean;

  /** Days of maintenance/cost data for asset risk calculation (asset_risk, default: 365) */
  riskLookbackDays?: number;
  /** Minimum 0-100 risk score to flag device as high-risk (asset_risk, default: 60) */
  highRiskScoreThreshold?: number;

  /** Optional role codes to notify instead of agent defaults */
  notifyRoles?: string[];
}

export interface AgentScheduleRecord {
  id: string;
  organizationId: string;
  agentType: BackgroundAgentType;
  schedule: string;
  enabled: boolean;
  configuration: ScheduleConfiguration | null;
  serviceAccountUserId: string | null;
  lastRunAt: Date | null;
  nextRunAt: Date | null;
  lastRunStatus: ScheduleRunStatus | null;
  lastRunSummary: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertScheduleInput {
  agentType: BackgroundAgentType;
  schedule?: string;
  enabled?: boolean;
  configuration?: ScheduleConfiguration;
  serviceAccountUserId?: string | null;
}

// ── Execution context & findings ──────────────────────────────────────────────

export interface BackgroundAgentContext {
  /** Scoped service account user executing this run (no SYS_ADMIN bypass) */
  actor: SessionUser;
  /** Target organization ID */
  organizationId: string;
  /** Schedule record if executed from a configured schedule */
  schedule?: AgentScheduleRecord;
  /** Merged schedule configuration */
  config: ScheduleConfiguration;
  /** How this run was initiated */
  triggerSource: ScheduleTriggerSource;
  /** Optional event payload (e.g., finalized maintenance record ID) */
  eventPayload?: {
    maintenanceRecordId?: string;
  };
}

export type FindingSeverity = 'info' | 'warning' | 'critical';

export interface BackgroundAgentFinding {
  severity: FindingSeverity;
  title: string;
  description: string;
  deviceId?: string;
  taskId?: string;
  recordId?: string;
  metadata?: Record<string, unknown>;
}

export interface BackgroundAgentRunResult {
  agentType: BackgroundAgentType;
  organizationId: string;
  status: ScheduleRunStatus;
  summary: string;
  findings: BackgroundAgentFinding[];
  notificationsSent: number;
  proposalsCreated: number;
  sourceRecordIds: string[];
  durationMs: number;
  error?: string;
}

// ── Background agent definition ───────────────────────────────────────────────

export interface BackgroundAgentDefinition {
  type: BackgroundAgentType;
  name: string;
  description: string;
  defaultCron: string;
  run: (ctx: BackgroundAgentContext) => Promise<BackgroundAgentRunResult>;
}
