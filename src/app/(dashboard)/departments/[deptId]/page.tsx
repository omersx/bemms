import { auth } from '@/lib/auth';
import { redirect, notFound } from 'next/navigation';
import { getDepartmentDetails } from '@/lib/actions/departments';
import { DepartmentDetailView } from '@/components/departments/department-detail-view';
import { hasRole } from '@/lib/auth/rbac';

export const dynamic = 'force-dynamic';

export default async function DepartmentPage({
  params,
}: {
  params: Promise<{ deptId: string }>;
}) {
  const session = await auth();
  if (!session?.user) redirect('/login');

  const { deptId } = await params;
  const result = await getDepartmentDetails(deptId);

  if (!result.success || !result.data) {
    notFound();
  }

  const user = session.user as { roles?: string[] };
  const roles = user.roles || [];
  const isAdmin = hasRole(roles, 'SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN');
  const canAddDevice = hasRole(roles, 'SYS_ADMIN', 'ORG_ADMIN', 'BIOMED_MGR', 'BIOMED_ENG');
  // User-approved rule: ONLY Admins + Biomedical Manager may manage Rooms & Beds
  const canManageLocations = hasRole(roles, 'SYS_ADMIN', 'ORG_ADMIN', 'HOSP_ADMIN', 'BIOMED_MGR');

  const { department, devices, tickets, locations, stats } = result.data;

  return (
    <DepartmentDetailView
      department={department}
      devices={devices}
      tickets={tickets}
      locations={locations}
      stats={stats}
      isAdmin={isAdmin}
      canAddDevice={canAddDevice}
      canManageLocations={canManageLocations}
    />
  );
}
