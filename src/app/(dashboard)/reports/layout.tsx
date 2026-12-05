import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { hasPermission } from '@/lib/auth/rbac';
import { AccessDenied } from '@/components/shared/access-denied';

export default async function ReportsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user) {
    redirect('/login');
  }

  const user = session.user as { id: string; roles?: string[] };
  const allowed = await hasPermission(user.id, user.roles || [], 'REPORTS', 'VIEW');

  if (!allowed) {
    return <AccessDenied requiredPermission="REPORTS:VIEW" />;
  }

  return <>{children}</>;
}
