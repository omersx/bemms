import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { isCopilotEnabled } from '@/lib/actions/ai-knowledge';
import { CopilotWorkspace } from '@/components/ai/CopilotWorkspace';

export const dynamic = 'force-dynamic';

export default async function CopilotPage() {
  const session = await auth();
  if (!session?.user) {
    redirect('/login');
  }

  const orgId = (session.user as { organizationId?: string | null }).organizationId ?? undefined;
  const enabled = await isCopilotEnabled(orgId);
  if (!enabled) {
    redirect('/dashboard');
  }

  return <CopilotWorkspace />;
}
