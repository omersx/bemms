/**
 * BEMMS AI — Built-In Read-Only Tool Bridge
 *
 * Exposes BEMMS's existing, scope-enforced read-only database and PageIndex
 * knowledge-base tools directly to the LLM tool-calling loop (`runModelWithTools`).
 *
 * Security invariants:
 * - Strictly read-only (`category === 'read' && !requiresApproval`).
 * - Every tool enforces organization / hospital / department RBAC via
 *   `resolveUserKnowledgeScope(actor)` inside its own `execute()`.
 * - Uses provider-safe tool names matching `^[a-zA-Z0-9_-]{1,64}$`.
 */

import type { ModelToolDefinition } from '../providers/types';
import { getTool } from '../tools/registry';
import type { ExtraModelToolEntry } from './tool-loop';

// Ensure all built-in read-only tools are registered even when imported directly
import '../tools/device/search';
import '../tools/device/history';
import '../tools/device/fleet-summary';
import '../tools/ticket/search';
import '../tools/ticket/stats';
import '../tools/department/list';
import '../tools/location/list';
import '../tools/maintenance/search';
import '../tools/maintenance/overdue';
import '../tools/maintenance/records';
import '../tools/engineer/list';
import '../tools/engineer/activity';
import '../tools/knowledge/search-cases';
import '../tools/document/list';
import '../tools/document/search';
import '../tools/document/get';

interface BuiltinToolSpec {
  /** Provider-safe tool name exposed to OpenAI / Anthropic / Gemini */
  llmName: string;
  /** Internal registered tool name in `tools/registry.ts` */
  registryName: string;
  /** JSON Schema passed to the model */
  parameters: Record<string, unknown>;
}

const BUILTIN_READ_TOOL_SPECS: BuiltinToolSpec[] = [
  {
    llmName: 'device_search',
    registryName: 'device.search',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description:
            'Optional search text matched against device name, internal code, asset number, serial number, ' +
            'brand/manufacturer, model, category, or room/bed/location (e.g., "ICU Bed 01", "MX750", "Mindray"). ' +
            'Omit to list devices by filters or all active devices.',
        },
        statusCode: {
          type: 'string',
          description:
            'Optional device status filter (e.g., "operational", "waiting_for_parts", "under_maintenance", "out_of_service").',
        },
        criticalityLevel: {
          type: 'string',
          description: 'Optional criticality level filter (e.g., "critical", "high", "medium", "low").',
        },
        departmentId: {
          type: 'string',
          description: 'Optional department UUID filter.',
        },
        hospitalId: {
          type: 'string',
          description: 'Optional hospital UUID filter.',
        },
        locationId: {
          type: 'string',
          description: 'Optional room/bay/bed location UUID filter (get IDs from location_list).',
        },
        manufacturerId: {
          type: 'string',
          description: 'Optional manufacturer UUID filter.',
        },
        deviceModelId: {
          type: 'string',
          description: 'Optional catalog device model UUID filter.',
        },
        deviceCategoryId: {
          type: 'string',
          description: 'Optional device category UUID filter.',
        },
        offset: {
          type: 'integer',
          minimum: 0,
          maximum: 10000,
          description: 'Number of matching devices to skip for pagination (default 0).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum number of devices to return (default 10, max 50).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'device_history',
    registryName: 'device.history',
    parameters: {
      type: 'object',
      properties: {
        deviceId: {
          type: 'string',
          description: 'UUID of the device whose status and location history should be retrieved.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum number of history records per list (default 20, max 50).',
        },
      },
      required: ['deviceId'],
      additionalProperties: false,
    },
  },
  {
    llmName: 'ticket_search',
    registryName: 'ticket.search',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description:
            'Optional search text matched against ticket number, title, or description. Omit to list recent/filtered tickets.',
        },
        statusCode: {
          type: 'string',
          description:
            'Optional ticket status filter (e.g., "new", "acknowledged", "in_triage", "in_progress", "waiting_requester", "waiting_parts_vendor", "resolved", "closed", "cancelled").',
        },
        priorityCode: {
          type: 'string',
          description: 'Optional priority filter ("p1_critical", "p2_high", "p3_normal", "p4_low").',
        },
        ticketType: {
          type: 'string',
          description:
            'Optional ticket type filter ("device_problem", "urgent_equipment_concern", "maintenance_request", "inspection_request", "calibration_request", "pm_followup").',
        },
        deviceId: {
          type: 'string',
          description: 'Optional device UUID filter.',
        },
        departmentId: {
          type: 'string',
          description: 'Optional department UUID filter.',
        },
        assignedEngineerId: {
          type: 'string',
          description: 'Optional assigned engineer UUID filter.',
        },
        dateFrom: {
          type: 'string',
          description: 'Optional inclusive lower bound on reportedAt (YYYY-MM-DD or ISO 8601 timestamp).',
        },
        dateTo: {
          type: 'string',
          description: 'Optional inclusive upper bound on reportedAt (YYYY-MM-DD or ISO 8601 timestamp).',
        },
        sortBy: {
          type: 'string',
          enum: ['newest', 'oldest'],
          description: 'Sort order by reportedAt (default "newest").',
        },
        offset: {
          type: 'integer',
          minimum: 0,
          maximum: 10000,
          description: 'Number of matching tickets to skip for pagination (default 0).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum number of tickets to return (default 10, max 50).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'ticket_stats',
    registryName: 'ticket.stats',
    parameters: {
      type: 'object',
      properties: {
        groupBy: {
          type: 'string',
          enum: ['device', 'department', 'status', 'priority', 'problem_category'],
          description:
            'Dimension to group ticket counts by (default "device"). Use "device" for most frequent devices, "department" for busiest departments.',
        },
        departmentId: {
          type: 'string',
          description: 'Optional department UUID filter.',
        },
        deviceId: {
          type: 'string',
          description: 'Optional device UUID filter.',
        },
        statusCode: {
          type: 'string',
          description: 'Optional ticket status filter.',
        },
        priorityCode: {
          type: 'string',
          description: 'Optional priority filter ("p1_critical", "p2_high", "p3_normal", "p4_low").',
        },
        ticketType: {
          type: 'string',
          description: 'Optional ticket type filter.',
        },
        dateFrom: {
          type: 'string',
          description: 'Optional inclusive lower bound on reportedAt (YYYY-MM-DD or ISO 8601 timestamp).',
        },
        dateTo: {
          type: 'string',
          description: 'Optional inclusive upper bound on reportedAt (YYYY-MM-DD or ISO 8601 timestamp).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum number of ranked groups to return (default 10, max 50).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'device_fleet_summary',
    registryName: 'device.fleet_summary',
    parameters: {
      type: 'object',
      properties: {
        groupBy: {
          type: 'string',
          enum: ['model', 'category', 'brand', 'location'],
          description:
            'Grouping dimension: "model" (identical multi-unit fleets), "category" (mixed-brand device types), ' +
            '"brand" (manufacturer share), or "location" (bed/bay/room load). Default "model".',
        },
        hospitalId: {
          type: 'string',
          description: 'Optional hospital UUID filter.',
        },
        departmentId: {
          type: 'string',
          description: 'Optional department UUID filter.',
        },
        deviceCategoryId: {
          type: 'string',
          description: 'Optional device category UUID filter.',
        },
        manufacturerId: {
          type: 'string',
          description: 'Optional manufacturer UUID filter.',
        },
        deviceModelId: {
          type: 'string',
          description: 'Optional device model UUID filter.',
        },
        locationId: {
          type: 'string',
          description: 'Optional room/bay/bed location UUID filter.',
        },
        statusCode: {
          type: 'string',
          description: 'Optional device status filter.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum number of groups to return (default 20, max 50).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'department_list',
    registryName: 'department.list',
    parameters: {
      type: 'object',
      properties: {
        hospitalId: {
          type: 'string',
          description: 'Optional hospital UUID filter.',
        },
        status: {
          type: 'string',
          enum: ['active', 'inactive', 'archived'],
          description: 'Department status filter (default "active").',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum number of departments to return (default 50).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'location_list',
    registryName: 'location.list',
    parameters: {
      type: 'object',
      properties: {
        hospitalId: {
          type: 'string',
          description: 'Optional hospital UUID filter.',
        },
        departmentId: {
          type: 'string',
          description: 'Optional department UUID filter.',
        },
        locationType: {
          type: 'string',
          enum: ['building', 'floor', 'room', 'bay', 'bed', 'area', 'workshop', 'store', 'other'],
          description: 'Optional location type filter (e.g., "bed", "bay", "room").',
        },
        text: {
          type: 'string',
          description: 'Optional name or code search text (e.g., "Bed 01").',
        },
        status: {
          type: 'string',
          enum: ['active', 'inactive', 'archived'],
          description: 'Location status filter (default "active").',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 100,
          description: 'Maximum number of locations to return (default 50, max 100).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'maintenance_search',
    registryName: 'maintenance.search',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Optional search text for maintenance task number, title, or description.',
        },
        statusCode: {
          type: 'string',
          description: 'Optional maintenance task status filter.',
        },
        maintenanceType: {
          type: 'string',
          description: 'Optional maintenance type filter (e.g., "corrective", "preventive", "calibration").',
        },
        priorityCode: {
          type: 'string',
          description: 'Optional priority filter.',
        },
        deviceId: {
          type: 'string',
          description: 'Optional device UUID filter.',
        },
        departmentId: {
          type: 'string',
          description: 'Optional department UUID filter.',
        },
        assignedEngineerId: {
          type: 'string',
          description: 'Optional assigned engineer UUID filter.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          description: 'Maximum number of tasks to return (default 10, max 20).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'maintenance_overdue',
    registryName: 'maintenance.overdue',
    parameters: {
      type: 'object',
      properties: {
        departmentId: {
          type: 'string',
          description: 'Optional department UUID filter.',
        },
        deviceId: {
          type: 'string',
          description: 'Optional device UUID filter.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum number of overdue tasks to return (default 20).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'maintenance_records',
    registryName: 'maintenance.records',
    parameters: {
      type: 'object',
      properties: {
        deviceId: {
          type: 'string',
          description: 'Optional device UUID filter.',
        },
        serviceTicketId: {
          type: 'string',
          description: 'Optional linked service ticket UUID filter.',
        },
        performedByUserId: {
          type: 'string',
          description: 'Optional engineer user UUID who created/performed the record.',
        },
        dateFrom: {
          type: 'string',
          description: 'Optional inclusive lower bound on completedAt (YYYY-MM-DD or ISO 8601 timestamp).',
        },
        dateTo: {
          type: 'string',
          description: 'Optional inclusive upper bound on completedAt (YYYY-MM-DD or ISO 8601 timestamp).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 30,
          description: 'Maximum number of records to return (default 10, max 30).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'engineer_list',
    registryName: 'engineer.list',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Optional name, employee ID, job title, or specialization search text.',
        },
        dutyStatus: {
          type: 'string',
          enum: ['on_duty', 'on_call', 'in_maintenance', 'off_duty'],
          description: 'Optional engineer duty status filter.',
        },
        hospitalId: {
          type: 'string',
          description: 'Optional hospital UUID filter.',
        },
        onlyWithEngineerProfile: {
          type: 'boolean',
          description: 'Set true to return only users with an engineer profile row (default false).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum number of matching users/engineers to return (default 20, max 50).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'engineer_activity',
    registryName: 'engineer.activity',
    parameters: {
      type: 'object',
      properties: {
        engineerId: {
          type: 'string',
          description: 'User UUID of the engineer (get this from engineer_list first when given a name).',
        },
        types: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['ticket', 'maintenance_task', 'maintenance_record', 'device_change', 'round', 'signature'],
          },
          description: 'Optional subset of activity types to include.',
        },
        dateFrom: {
          type: 'string',
          description: 'Optional inclusive lower bound date (YYYY-MM-DD or ISO 8601 timestamp).',
        },
        dateTo: {
          type: 'string',
          description: 'Optional inclusive upper bound date (YYYY-MM-DD or ISO 8601 timestamp).',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 50,
          description: 'Maximum number of timeline entries to return (default 15, max 50).',
        },
      },
      required: ['engineerId'],
      additionalProperties: false,
    },
  },
  {
    llmName: 'knowledge_search_cases',
    registryName: 'knowledge.searchCases',
    parameters: {
      type: 'object',
      properties: {
        context: {
          type: 'object',
          properties: {
            currentDeviceId: { type: 'string' },
            currentTicketId: { type: 'string' },
            currentMaintenanceTaskId: { type: 'string' },
          },
          additionalProperties: false,
        },
        query: {
          type: 'object',
          properties: {
            text: { type: 'string', description: 'Search text for past maintenance cases.' },
            manufacturerId: { type: 'string' },
            modelId: { type: 'string' },
            deviceCategoryId: { type: 'string' },
            technicalCategory: { type: 'string' },
            maintenanceType: { type: 'string' },
            limit: { type: 'integer', minimum: 1, maximum: 10 },
          },
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'document_list',
    registryName: 'document.list',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          enum: ['manufacturer-manual', 'sop', 'troubleshooting', 'training', 'regulatory', 'reference'],
          description: 'Optional document category filter.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    llmName: 'document_search',
    registryName: 'document.search',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Search query to find relevant manual, SOP, or troubleshooting sections.',
        },
        category: {
          type: 'string',
          enum: ['manufacturer-manual', 'sop', 'troubleshooting', 'training', 'regulatory', 'reference'],
          description: 'Optional category filter.',
        },
        equipmentType: {
          type: 'string',
          description: 'Optional equipment type filter (e.g., "infusion-pump", "ventilator", "patient-monitor").',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 20,
          description: 'Maximum sections to return (default 5).',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    llmName: 'document_get',
    registryName: 'document.get',
    parameters: {
      type: 'object',
      properties: {
        documentId: {
          type: 'string',
          description: 'Document ID from document_list or document_search.',
        },
        nodeId: {
          type: 'string',
          description: 'Optional PageIndex node ID to read full content. Omit both nodeId and sectionIndex to view the tree outline.',
        },
        sectionIndex: {
          type: 'integer',
          minimum: 0,
          description: 'Optional 0-based section index (alternative to nodeId).',
        },
        includeChildren: {
          type: 'boolean',
          description: 'Include immediate child sections when reading a parent nodeId.',
        },
      },
      required: ['documentId'],
      additionalProperties: false,
    },
  },
];

export const BUILTIN_READ_TOOL_NAMES = BUILTIN_READ_TOOL_SPECS.map((s) => s.llmName);

/**
 * Prepare all registered, strictly read-only BEMMS database and knowledge-base
 * tools for direct invocation by the LLM inside `runModelWithTools()`.
 */
export function prepareBuiltinReadTools(): ExtraModelToolEntry[] {
  const entries: ExtraModelToolEntry[] = [];

  for (const spec of BUILTIN_READ_TOOL_SPECS) {
    const toolDef = getTool(spec.registryName);
    if (!toolDef) continue;
    // Defense-in-depth: never expose write or approval-gated tools via this helper
    if (toolDef.category !== 'read' || toolDef.requiresApproval) continue;

    const llmTool: ModelToolDefinition = {
      name: spec.llmName,
      description: toolDef.description,
      parameters: spec.parameters,
    };

    entries.push({ llmTool, toolDef });
  }

  return entries;
}

/**
 * Build a concise system-prompt section teaching the model when to use the
 * live BEMMS database and PageIndex documentation tools.
 */
export function buildBuiltinToolsSystemPromptSection(entries: ExtraModelToolEntry[]): string {
  if (entries.length === 0) return '';

  const toolLines = entries.map(
    (entry) => `- \`${entry.llmTool.name}\` — ${entry.toolDef.description.split('.')[0]}.`,
  );

  return [
    '## Live BEMMS Database & Knowledge Base Tools',
    'You have direct read-only access to the user\'s authorized BEMMS records and PageIndex documentation:',
    ...toolLines,
    '',
    'Guidelines:',
    '- Always call the relevant tool when asked about devices, statuses, tickets, departments, maintenance tasks, overdue PM, or manuals/SOPs — never guess or say you cannot access the database.',
    '- For broad listings (e.g., "list devices", "show tickets", "devices waiting for parts"), omit `text` or pass only a specific filter like `statusCode`.',
    '- For latest ticket across the hospital: call `ticket_search({ limit: 1, sortBy: "newest" })`.',
    '- For latest or all tickets in a specific department (e.g. Emergency, Radiology): call `department_list` first to find the department UUID, then call `ticket_search({ departmentId, limit: 1 })` (for latest) or `ticket_search({ departmentId, limit: 50 })` (for all). If `truncated` is true, state `"Showing X of Y total tickets"` and offer to load more with `offset`.',
    '- For rooms/beds/stations ("what beds are in ICU?", "what is on ICU Bed 01?"): call `location_list` to list stations and device counts, or `device_search({ text: "ICU Bed 01" })` / `device_search({ locationId })` to inspect exact units at a bed.',
    '- For fleet counts and identical vs. mixed-brand breakdowns ("how many Patient Monitors?", "group ICU devices by model/brand/category/bed"): ALWAYS call `device_fleet_summary` (`groupBy: "model" | "category" | "brand" | "location"`). Never estimate counts from paginated `device_search` rows.',
    '- When reporting tickets or devices where multiple units share the same name/model, always include `assetNumber`, `serialNumber`, `model`, and `location` (bed/room) so units are never confused.',
    '- For a specific device\'s latest ticket, maintenance, or history: call `device_search` first to get its UUID, then call `ticket_search({ deviceId })`, `maintenance_search({ deviceId })`, `maintenance_records({ deviceId })`, and/or `device_history({ deviceId })`.',
    '- For who made, triaged, was assigned, resolved, or closed a ticket: call `ticket_search` and report `reportedBy`, `triagedBy`, `assignedEngineer`, `resolvedBy`, and `closedBy` distinctly (never conflate assignee with resolver).',
    '- For who performed or signed maintenance on a device: call `device_search` → `maintenance_records({ deviceId })` (plus `maintenance_search({ deviceId })` for assigned tasks).',
    '- For an engineer\'s latest activity by name: call `engineer_list({ text: name })` first to resolve their UUID, then call `engineer_activity({ engineerId, limit: 10 })`. If multiple engineers match, ask or clarify before summarizing.',
    '- For frequency / ranking questions ("which device has the most tickets?", "which department has the most frequent issues?", status/priority/category breakdowns): ALWAYS call `ticket_stats` (`groupBy: "device" | "department" | "status" | "priority" | "problem_category"`). Never estimate frequency from `ticket_search` rows.',
    '- For time-bounded questions ("this month", "last 90 days"), pass `dateFrom` / `dateTo` (YYYY-MM-DD) to `ticket_stats` and `ticket_search`.',
    '- For multi-section manuals, call `document_search` / `document_list`, then `document_get` without `nodeId` for the outline, and then `document_get` with `nodeId` for exact section content.',
  ].join('\n');
}
