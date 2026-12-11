import { db } from '@/lib/db';
import { organizations } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';
import { getUserLocale } from '@/i18n/locale';

export type NotificationLocale = 'en' | 'ar';

/**
 * Resolve notification language ('ar' | 'en').
 * Prefers the active user request's locale cookie when running inside a Next.js request,
 * then falls back to the organization's configured localization language.
 */
export async function resolveNotificationLocale(
  organizationId?: string,
): Promise<NotificationLocale> {
  try {
    const cookieLocale = await getUserLocale();
    if (cookieLocale === 'ar') return 'ar';
  } catch {
    // Running outside a Next.js request context (background task, script, or unit test)
  }

  if (organizationId) {
    try {
      const org = await db.query.organizations.findFirst({
        where: eq(organizations.id, organizationId),
        columns: { settings: true },
      });
      const lang = (org?.settings as { localization?: { language?: string } } | null)?.localization?.language;
      if (lang === 'ar') return 'ar';
    } catch {
      // Ignore fallback lookup failures so notifications still send
    }
  }

  return 'en';
}
