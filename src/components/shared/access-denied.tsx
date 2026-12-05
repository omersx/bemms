import Link from 'next/link';
import { ShieldAlert, ArrowLeft, LayoutDashboard } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { getLocale } from 'next-intl/server';

interface AccessDeniedProps {
  title?: string;
  description?: string;
  requiredPermission?: string;
}

export async function AccessDenied({
  title,
  description,
  requiredPermission,
}: AccessDeniedProps) {
  const locale = await getLocale();
  const isArabic = locale === 'ar';

  const heading = title || (isArabic ? 'غير مصرح بالوصول (403)' : 'Access Denied (403)');
  const message =
    description ||
    (isArabic
      ? 'ليست لديك الصلاحية المطلوبة للوصول إلى هذه الصفحة أو تنفيذ هذا الإجراء.'
      : 'You do not have permission to access this page or perform this action.');

  return (
    <div className="min-h-[60vh] flex items-center justify-center p-4">
      <Card className="max-w-md w-full text-center border-destructive/30">
        <CardContent className="pt-8 pb-8 space-y-4">
          <div className="h-12 w-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-mono uppercase tracking-wider text-destructive">
              HTTP 403 · Forbidden
            </p>
            <h1 className="text-2xl font-bold tracking-tight">{heading}</h1>
            <p className="text-sm text-muted-foreground leading-relaxed">{message}</p>
            {requiredPermission && (
              <p className="text-xs font-mono text-muted-foreground bg-muted px-2.5 py-1 rounded inline-block mt-2">
                {requiredPermission}
              </p>
            )}
          </div>
          <div className="flex items-center justify-center gap-2 pt-2 flex-wrap">
            <Button asChild variant="default" className="min-h-[44px] gap-2">
              <Link href="/dashboard">
                <LayoutDashboard className="h-4 w-4" />
                {isArabic ? 'العودة إلى لوحة التحكم' : 'Back to Dashboard'}
              </Link>
            </Button>
            <Button asChild variant="outline" className="min-h-[44px] gap-2">
              <Link href="/tickets">
                <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
                {isArabic ? 'التذاكر' : 'My Tickets'}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
