import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import {
  getRoundHistory,
  getRoundCalendarData,
  getTeamRoundCompliance,
  isEngineerRoundEnabled,
} from '@/lib/actions/engineer-rounds';
import { hasRole } from '@/lib/auth/rbac';
import { PageHeader } from '@/components/shared/page-header';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { RoundHistoryClient, EngineerOption } from '@/components/rounds/round-history-client';
import { ArrowLeft, AlertCircle, Download } from 'lucide-react';
import Link from 'next/link';
import { db } from '@/lib/db';
import { engineerProfiles } from '@/lib/db/schema';
import { eq, asc } from 'drizzle-orm';

export const dynamic = 'force-dynamic';

export default async function RoundHistoryPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const user = session.user as any;
  const enabled = await isEngineerRoundEnabled();

  if (!enabled) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto">
        <PageHeader title="Round History" />
        <Card>
          <CardContent className="pt-6 text-center space-y-3">
            <AlertCircle className="h-10 w-10 mx-auto text-muted-foreground" />
            <h3 className="font-semibold">Feature Not Enabled</h3>
            <p className="text-sm text-muted-foreground">
              The Engineer&apos;s Round feature is not enabled for your organization.
              An administrator can enable it in Organization Settings → Features.
            </p>
            <Button asChild variant="outline" className="mt-2">
              <Link href="/dashboard">Back to Dashboard</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isManager = hasRole(user.roles || [], 'BIOMED_MGR', 'HOSP_ADMIN', 'ORG_ADMIN', 'SYS_ADMIN');
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();

  // Check if current user has an engineer profile
  const userProfile = await db.query.engineerProfiles.findFirst({
    where: eq(engineerProfiles.userId, user.id),
  });

  let engineersList: EngineerOption[] = [];
  let selectedEngineerId = user.id;

  if (isManager) {
    const allProfiles = await db.query.engineerProfiles.findMany({
      where: user.organizationId
        ? eq(engineerProfiles.organizationId, user.organizationId)
        : undefined,
      with: {
        user: { columns: { id: true, fullName: true, accountStatus: true } },
        hospital: { columns: { id: true, name: true } },
      },
      orderBy: [asc(engineerProfiles.createdAt)],
    });

    engineersList = allProfiles
      .filter((p) => p.user?.accountStatus === 'active')
      .map((p) => ({
        id: p.userId,
        name: p.user?.fullName || 'Biomedical Engineer',
        hospitalName: p.hospital?.name || '',
      }));

    // For managers/admins, default to 'all' to show team overview across all engineers
    selectedEngineerId = 'all';
  }

  // Fetch initial data
  const [historyResult, calendarResult, complianceResult] = await Promise.all([
    getRoundHistory({ pageSize: 30 }),
    getRoundCalendarData({
      engineerId: selectedEngineerId,
      month: currentMonth,
      year: currentYear,
    }),
    isManager ? getTeamRoundCompliance() : Promise.resolve(null),
  ]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <PageHeader
        title="Round History & Compliance"
        description="View past biomedical inspection rounds, calendar activity, and team compliance."
      >
        <div className="flex items-center gap-2">
          <a
            href="/api/admin/data/export?entities=rounds&format=xlsx"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Button variant="outline" size="sm" className="gap-1.5 text-xs">
              <Download className="h-4 w-4" />
              Export
            </Button>
          </a>
          <Link href="/rounds">
            <Button variant="outline" size="sm" className="gap-1.5 text-xs">
              <ArrowLeft className="h-4 w-4" />
              Today&apos;s Round
            </Button>
          </Link>
        </div>
      </PageHeader>

      <RoundHistoryClient
        initialHistory={historyResult.success ? historyResult.data || [] : []}
        initialCalendar={calendarResult.success ? calendarResult.data : null}
        initialCompliance={complianceResult?.success ? complianceResult.data : null}
        isManager={isManager}
        currentUserId={user.id}
        pagination={historyResult.success ? (historyResult as any).pagination : null}
        engineersList={engineersList}
        selectedEngineerId={selectedEngineerId}
      />
    </div>
  );
}
