/**
 * BEMMS AI — Background Scheduler Public Exports
 */

export type {
  BackgroundAgentType,
  ScheduleRunStatus,
  ScheduleTriggerSource,
  ScheduleConfiguration,
  AgentScheduleRecord,
  UpsertScheduleInput,
  BackgroundAgentContext,
  FindingSeverity,
  BackgroundAgentFinding,
  BackgroundAgentRunResult,
  BackgroundAgentDefinition,
} from './types';

export {
  parseCronExpression,
  isValidCronExpression,
  computeNextRunAt,
  isScheduleDue,
} from './cron';

export {
  registerBackgroundAgent,
  getBackgroundAgent,
  getAllBackgroundAgents,
} from './registry';

export {
  isOrganizationBackgroundAgentsAllowed,
  resolveBackgroundServiceActor,
} from './service-account';

export {
  listSchedules,
  getSchedule,
  upsertSchedule,
  toggleSchedule,
  deleteSchedule,
  ensureDefaultSchedules,
  runScheduleById,
  runDueSchedules,
  triggerFailureMonitorOnRecordFinalized,
} from './service';

// Side-effect register built-in background monitoring agents
import './agents/daily-pm-monitor';
import './agents/failure-monitor';
import './agents/asset-risk';
