import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { mockRequireAuth, mockRequirePermission, mockGetInventoryReport } = vi.hoisted(() => ({
  mockRequireAuth: vi.fn(),
  mockRequirePermission: vi.fn(),
  mockGetInventoryReport: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  auth: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: { query: {} },
}));

vi.mock('@/lib/auth/rbac', () => {
  class AuthorizationError extends Error {
    statusCode: number;
    constructor(message: string = 'Unauthorized', statusCode: number = 403) {
      super(message);
      this.name = 'AuthorizationError';
      this.statusCode = statusCode;
    }
  }
  return {
    AuthorizationError,
    getHttpStatusForError: (error: unknown) =>
      error instanceof AuthorizationError ? error.statusCode : 500,
    requireAuth: mockRequireAuth,
    requirePermission: mockRequirePermission,
  };
});

vi.mock('@/lib/actions/reports', () => ({
  getInventoryReport: mockGetInventoryReport,
  getTicketPerformanceReport: vi.fn(),
  getCostReport: vi.fn(),
  getWorkloadReport: vi.fn(),
}));

vi.mock('@/lib/actions/report-history', () => ({
  saveReportToHistory: vi.fn().mockResolvedValue({ id: 'hist-1' }),
}));

import { AuthorizationError } from '@/lib/auth/rbac';
import { GET } from '../route';

describe('ISS-18: GET /api/reports/export authorization status codes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({
      id: 'user-1',
      email: 'mgr@bemms.local',
      fullName: 'Dept Manager',
      roles: ['DEPT_MGR'],
    });
  });

  it('returns HTTP 403 when user lacks REPORTS:VIEW permission (never HTTP 500)', async () => {
    mockRequirePermission.mockRejectedValue(new AuthorizationError('Missing permission: REPORTS:VIEW', 403));

    const req = new NextRequest('http://localhost:3000/api/reports/export?type=inventory');
    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(403);
    expect(json.error).toContain('Missing permission: REPORTS:VIEW');
  });

  it('returns HTTP 401 when request is unauthenticated', async () => {
    mockRequireAuth.mockRejectedValue(new AuthorizationError('Authentication required', 401));

    const req = new NextRequest('http://localhost:3000/api/reports/export?type=inventory');
    const res = await GET(req);

    expect(res.status).toBe(401);
  });

  it('returns HTTP 200 CSV when authorized', async () => {
    mockRequirePermission.mockResolvedValue({ id: 'admin-1', roles: ['SYS_ADMIN'] });
    mockGetInventoryReport.mockResolvedValue([
      {
        groupId: 'dept-1',
        groupName: 'Intensive Care Unit (ICU)',
        totalCount: 5,
        operationalCount: 4,
        maintenanceCount: 1,
        outOfServiceCount: 0,
        decommissionedCount: 0,
      },
    ]);

    const req = new NextRequest('http://localhost:3000/api/reports/export?type=inventory');
    const res = await GET(req);
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/csv');
    expect(text).toContain('Intensive Care Unit (ICU)');
    expect(text).not.toContain('"dept-1"');
  });
});
