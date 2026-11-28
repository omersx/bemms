import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { hasRole, requireRole } from '@/lib/auth/rbac';
import { isCopilotEnabled } from '@/lib/actions/ai-knowledge';
import {
  getCopilotAuditEventsAction,
  getCopilotSettings,
} from '@/lib/actions/ai-copilot-settings';
import { getAgentSchedulesAction } from '@/lib/actions/ai-scheduler';
import { CopilotSettingsTabs } from '@/components/admin/copilot/copilot-settings-tabs';
import { CopilotDisabledGate } from '@/components/admin/copilot/copilot-disabled-gate';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { AlertCircle } from 'lucide-react';

export const dynamic = 'force-dynamic';

export default async function AdminCopilotPage() {
  const session = await auth();
  if (!session?.user) {
    redirect('/login');
  }

  let actorRoles: string[] = [];
  try {
    const actor = await requireRole('SYS_ADMIN', 'ORG_ADMIN');
    actorRoles = actor.roles;
  } catch {
    redirect('/dashboard');
  }

  const copilotEnabled = await isCopilotEnabled();
  if (!copilotEnabled) {
    return (
      <CopilotDisabledGate
        canEnable={hasRole(actorRoles, 'SYS_ADMIN', 'ORG_ADMIN')}
      />
    );
  }

  const [settingsRes, schedulesRes, auditRes] = await Promise.all([
    getCopilotSettings(),
    getAgentSchedulesAction(),
    getCopilotAuditEventsAction({ eventType: 'all', limit: 40 }),
  ]);

  if (!settingsRes.success) {
    return (
      <div className="p-6">
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="h-5 w-5" />
              Unable to Load AI Copilot Configuration
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">{settingsRes.error}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const schedules = schedulesRes.success ? schedulesRes.data : [];
  const auditEvents = auditRes.success ? auditRes.data : [];

  return (
    <div className="space-y-6">
      <CopilotSettingsTabs
        initialSettings={settingsRes.data}
        initialSchedules={schedules}
        initialAuditEvents={auditEvents}
      />
    </div>
  );
}
