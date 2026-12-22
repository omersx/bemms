import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { hasRole } from '@/lib/auth/rbac';
import { listTickets } from "@/lib/actions/tickets";
import { getMyTickets } from "@/lib/actions/dashboard";
import { PageHeader } from "@/components/shared/page-header";
import { TicketCardsView } from "@/components/tickets/ticket-cards-view";
import { StaffTicketsView } from "@/components/tickets/staff-tickets-view";
import { TicketListAutoRefresh } from "@/components/tickets/ticket-list-auto-refresh";
import { TicketsNav } from "@/components/tickets/tickets-nav";
import { getTranslations } from "next-intl/server";

export const dynamic = 'force-dynamic';

export default async function TicketsPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const t = await getTranslations('tickets');
  const user = session.user as { id: string; roles: string[] };
  const roles = user.roles || [];
  const isBiomed = hasRole(roles, 'BIOMED_ENG', 'BIOMED_TECH', 'BIOMED_MGR');
  const isAdmin = hasRole(roles, 'SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  const isStaffOnly = hasRole(roles, 'STAFF', 'DEPT_MGR') && !isBiomed && !isAdmin;

  if (isStaffOnly) {
    // Staff / Dept Manager view: shows own tickets + assigned department tickets
    const isDeptManager = hasRole(roles, 'DEPT_MGR');
    const myTickets = await getMyTickets(50);
    return (
      <>
        <TicketListAutoRefresh />
        <StaffTicketsView tickets={myTickets} isDeptManager={isDeptManager} />
      </>
    );
  }

  // Full view for BME/admin
  const result = await listTickets();
  const tickets = (result?.success && Array.isArray(result.data)) ? result.data : [];

  return (
    <div className="space-y-6">
      <TicketListAutoRefresh />
      <PageHeader
        title={t('title')}
        description={t('subtitle')}
      />

      <TicketsNav />

      <TicketCardsView tickets={tickets as any} />
    </div>
  );
}
