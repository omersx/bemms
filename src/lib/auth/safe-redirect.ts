/**
 * Validates a post-login callbackUrl so only safe internal app routes are followed.
 */
export function getSafeCallbackUrl(
  rawCallbackUrl?: string | null,
  fallback: string = '/dashboard'
): string {
  if (!rawCallbackUrl || typeof rawCallbackUrl !== 'string') {
    return fallback;
  }

  const trimmed = rawCallbackUrl.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }

  if (trimmed === '/login' || trimmed.startsWith('/login?')) {
    return fallback;
  }

  return trimmed;
}
