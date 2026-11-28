'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { AlertCircle, Loader2, Power, Settings, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { useLocale, useTranslations } from 'next-intl';
import { toggleCopilotFeatureFlag } from '@/lib/actions/ai-copilot-settings';

interface CopilotDisabledGateProps {
  canEnable: boolean;
}

export function CopilotDisabledGate({ canEnable }: CopilotDisabledGateProps) {
  const t = useTranslations('admin');
  const locale = useLocale();
  const isArabic = locale === 'ar';
  const router = useRouter();
  const [enabling, setEnabling] = useState(false);

  const handleEnable = async () => {
    setEnabling(true);
    try {
      const res = await toggleCopilotFeatureFlag(true);
      if (res.success) {
        toast.success(
          isArabic
            ? 'تم تفعيل مساعد الذكاء الاصطناعي بنجاح'
            : 'AI Engineering Copilot enabled',
        );
        router.refresh();
      } else {
        toast.error(res.error);
      }
    } catch {
      toast.error(t('unexpectedError'));
    } finally {
      setEnabling(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Sparkles className="h-6 w-6 text-muted-foreground shrink-0" />
          {t('copilot.title')}
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">{t('copilot.subtitle')}</p>
      </div>

      <Card>
        <CardContent className="pt-8 pb-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-muted flex items-center justify-center">
            <AlertCircle className="h-6 w-6 text-muted-foreground" />
          </div>

          <div className="space-y-1.5 max-w-md mx-auto">
            <h3 className="font-semibold text-base">
              {isArabic
                ? 'ميزة مساعد الذكاء الاصطناعي معطلة حالياً'
                : 'AI Engineering Copilot Is Disabled'}
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              {isArabic
                ? 'تم إخفاء أدوات المساعد الطبي وإعدادات المزودين وخوادم MCP لحين تفعيل الميزة على مستوى المؤسسة.'
                : 'Copilot chat widgets, model providers, knowledge indexing tools, and MCP servers are hidden while this feature is disabled.'}
            </p>
          </div>

          <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
            {canEnable && (
              <Button onClick={handleEnable} disabled={enabling} className="gap-2">
                {enabling ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Power className="h-4 w-4" />
                )}
                {t('copilot.status.enableNow')}
              </Button>
            )}

            <Button variant="outline" asChild className="gap-2">
              <Link href="/admin/settings">
                <Settings className="h-4 w-4" />
                {isArabic ? 'الذهاب إلى إعدادات النظام' : 'System Settings → Features'}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
