'use client';

import { Button } from '@/components/ui/button';
import { Download, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePwaInstall } from '@/components/pwa/install-provider';

export function InstallPrompt() {
  const t = useTranslations('common.pwa');
  const { showBanner, installApp, dismissBanner } = usePwaInstall();

  if (!showBanner) return null;

  return (
    <div className="fixed bottom-20 md:bottom-4 left-4 right-4 md:left-auto md:right-4 md:w-80 z-50 animate-in slide-in-from-bottom-4 duration-300">
      <div className="bg-card border rounded-lg shadow-lg p-4 flex items-center gap-3">
        <div className="bg-primary/10 p-2 rounded-lg shrink-0">
          <Download className="h-5 w-5 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium">{t('installTitle')}</p>
          <p className="text-xs text-muted-foreground">{t('installSubtitle')}</p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Button size="sm" onClick={installApp} className="min-h-[36px]">
            {t('installButton')}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={dismissBanner}
            aria-label={t('dismissLabel')}
            className="h-8 w-8"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

