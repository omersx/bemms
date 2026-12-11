import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockGetUserLocale,
  mockSendPushToUser,
  mockInsertedValues,
  mockOrgSettings,
  mockUserFindFirst,
} = vi.hoisted(() => {
  const insertedValues: Array<Record<string, unknown>> = [];
  const orgSettings = { value: null as { localization?: { language?: string } } | null };
  const userFindFirst = vi.fn().mockResolvedValue({
    notificationPreferences: {
      pushEnabled: true,
      categories: { tickets: true, maintenance: true, devices: true, system: true },
    },
  });

  return {
    mockGetUserLocale: vi.fn<() => Promise<'en' | 'ar'>>().mockResolvedValue('en'),
    mockSendPushToUser: vi.fn().mockResolvedValue(1),
    mockInsertedValues: insertedValues,
    mockOrgSettings: orgSettings,
    mockUserFindFirst: userFindFirst,
  };
});

vi.mock('@/i18n/locale', () => ({
  getUserLocale: mockGetUserLocale,
}));

vi.mock('../push-sender', () => ({
  sendPushToUser: mockSendPushToUser,
}));

vi.mock('@/lib/db', () => ({
  db: {
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockImplementation(async (val: Record<string, unknown>) => {
        mockInsertedValues.push(val);
        return [val];
      }),
    }),
    query: {
      organizations: {
        findFirst: vi.fn().mockImplementation(async () => ({ settings: mockOrgSettings.value })),
      },
      users: {
        findFirst: mockUserFindFirst,
        findMany: vi.fn().mockResolvedValue([]),
      },
      roles: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      userRoleAssignments: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      userAccessScopes: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    },
  },
}));

import {
  notifyReporterOnAccept,
  notifyReporterOnStatusChange,
  notifyEngineerOnAssign,
  notifyOnNewComment,
} from '../dispatcher';

describe('Notification Dispatcher Localization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsertedValues.length = 0;
    mockOrgSettings.value = null;
    mockGetUserLocale.mockResolvedValue('en');
  });

  it('sends Arabic notifications on accept, status change, resolve, assign, and comment when active locale is ar', async () => {
    mockGetUserLocale.mockResolvedValue('ar');

    await notifyReporterOnAccept({
      ticketId: 't-1',
      ticketNumber: 'TCK-100',
      title: 'Monitor dark screen',
      organizationId: 'org-1',
      reporterUserId: 'rep-1',
      engineerName: 'Eng. Ahmed',
      engineerUserId: 'eng-1',
    });

    await notifyReporterOnStatusChange({
      ticketId: 't-1',
      ticketNumber: 'TCK-100',
      title: 'Monitor dark screen',
      organizationId: 'org-1',
      reporterUserId: 'rep-1',
      newStatus: 'resolved',
      actorName: 'Eng. Ahmed',
    });

    await notifyEngineerOnAssign({
      ticketId: 't-1',
      ticketNumber: 'TCK-100',
      title: 'Monitor dark screen',
      organizationId: 'org-1',
      assignedEngineerUserId: 'eng-1',
      assignerName: 'Admin',
    });

    await notifyOnNewComment({
      ticketId: 't-1',
      ticketNumber: 'TCK-100',
      title: 'Monitor dark screen',
      organizationId: 'org-1',
      commentAuthorUserId: 'eng-1',
      commentAuthorName: 'Eng. Ahmed',
      reporterUserId: 'rep-1',
      assignedEngineerUserId: 'eng-1',
      commentPreview: 'Power supply replaced',
    });

    expect(mockInsertedValues).toHaveLength(4);
    expect(mockInsertedValues[0].title).toContain('تم قبول تذكرتك');
    expect(mockInsertedValues[0].body).toContain('Eng. Ahmed');
    expect(mockInsertedValues[1].title).toContain('تم حل التذكرة: TCK-100');
    expect(mockInsertedValues[1].body).toContain('تم حلّها');
    expect(mockInsertedValues[2].title).toContain('تم إسناد تذكرة إليك: TCK-100');
    expect(mockInsertedValues[3].title).toContain('رسالة جديدة على التذكرة TCK-100');
    expect(mockSendPushToUser).toHaveBeenCalledTimes(4);
  });

  it('falls back to organization localization setting when cookie locale throws or is en', async () => {
    mockGetUserLocale.mockRejectedValue(new Error('No request context'));
    mockOrgSettings.value = { localization: { language: 'ar' } };

    await notifyReporterOnStatusChange({
      ticketId: 't-2',
      ticketNumber: 'TCK-200',
      title: 'Pump alarm',
      organizationId: 'org-ar',
      reporterUserId: 'rep-2',
      newStatus: 'waiting_parts_vendor',
      actorName: 'Eng. Sara',
    });

    expect(mockInsertedValues).toHaveLength(1);
    expect(mockInsertedValues[0].title).toContain('تحديث التذكرة: TCK-200');
    expect(mockInsertedValues[0].body).toContain('قطع الغيار');
  });

  it('uses English strings when both cookie locale and org language are en', async () => {
    mockGetUserLocale.mockResolvedValue('en');
    mockOrgSettings.value = { localization: { language: 'en' } };

    await notifyReporterOnStatusChange({
      ticketId: 't-3',
      ticketNumber: 'TCK-300',
      title: 'ECG lead issue',
      organizationId: 'org-en',
      reporterUserId: 'rep-3',
      newStatus: 'resolved',
      actorName: 'Eng. John',
    });

    expect(mockInsertedValues).toHaveLength(1);
    expect(mockInsertedValues[0].title).toBe('✅ Ticket Resolved: TCK-300');
    expect(mockInsertedValues[0].body).toContain('has been resolved and repair work is complete');
  });
});
