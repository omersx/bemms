'use client';

/**
 * BEMMS AI — Copilot Toggle
 *
 * Floating action button (FAB) in the bottom-right corner to open/close
 * the copilot panel. Only visible when the copilot feature is enabled.
 */

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Sparkles, X } from 'lucide-react';
import { useCopilot } from './CopilotProvider';

export function CopilotToggle() {
  const { isOpen, togglePanel } = useCopilot();
  const t = useTranslations('copilot');
  const label = isOpen ? t('toggle.close') : t('toggle.open');

  return (
    <Button
      onClick={togglePanel}
      size="icon"
      className="fixed bottom-20 end-4 z-40 h-12 w-12 rounded-full shadow-lg md:bottom-6 hover:scale-105 transition-transform"
      title={label}
      aria-label={label}
    >
      {isOpen ? (
        <X className="h-5 w-5" />
      ) : (
        <Sparkles className="h-5 w-5" />
      )}
    </Button>
  );
}
