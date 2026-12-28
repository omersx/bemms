import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { DashboardShell } from '@/components/layout/dashboard-shell';
import { MobileNav } from '@/components/layout/mobile-nav';
import { Header } from '@/components/layout/header';
import { NavCountsProvider } from '@/components/providers/nav-counts-provider';
import { CopilotShell } from '@/components/ai/CopilotShell';
import { hasConfiguredCopilotProvider, isCopilotEnabled } from '@/lib/actions/ai-knowledge';
import { isEngineerRoundEnabled } from '@/lib/actions/engineer-rounds';
import { hasPermission } from '@/lib/auth/rbac';

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) {
    redirect('/login');
  }

  const sessionUser = session.user as
    | { id?: string; name?: string; fullName?: string; email?: string; roles?: string[]; organizationId?: string | null }
    | undefined;

  const [copilotEnabled, engineerRoundEnabled] = await Promise.all([
    isCopilotEnabled(sessionUser?.organizationId ?? undefined),
    isEngineerRoundEnabled(sessionUser?.organizationId ?? undefined),
  ]);
  const roles = sessionUser?.roles || [];
  const canViewReports = sessionUser?.id
    ? await hasPermission(sessionUser.id, roles, 'REPORTS', 'VIEW')
    : false;
  const modelConfigured = copilotEnabled ? await hasConfiguredCopilotProvider() : false;
  const canConfigureCopilot = roles.includes('SYS_ADMIN') || roles.includes('ORG_ADMIN');

  const user = {
    name: sessionUser?.fullName || sessionUser?.name || 'Administrator',
    role: roles[0] ? roles[0].replace(/_/g, ' ') : 'Admin',
    email: sessionUser?.email || 'admin@hospital.org',
    roles,
    canViewReports,
    engineerRoundEnabled,
    copilotEnabled,
  };

  return (
    <NavCountsProvider>
      <DashboardShell
        user={user}
        header={<Header user={user} />}
        footer={<MobileNav roles={roles} engineerRoundEnabled={engineerRoundEnabled} />}
      >
        <CopilotShell
          enabled={copilotEnabled}
          modelConfigured={modelConfigured}
          canConfigure={canConfigureCopilot}
        >
          {children}
        </CopilotShell>
      </DashboardShell>
    </NavCountsProvider>
  );
}