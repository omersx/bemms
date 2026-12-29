'use client';

/**
 * BEMMS AI — Copilot Sources
 *
 * Renders source citations as clickable links navigating to BEMMS records.
 */

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ExternalLink } from 'lucide-react';
import type { CopilotSource } from '@/lib/ai/orchestrator/types';

interface CopilotSourcesProps {
  sources: CopilotSource[];
}

export function CopilotSources({ sources }: CopilotSourcesProps) {
  const t = useTranslations('copilot');
  if (!sources || sources.length === 0) return null;

  return (
    <div className="mt-2 space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{t('message.sources')}</p>
      <div className="flex flex-wrap gap-1.5">
        {sources.map((source, index) => (
          <Link
            key={`${source.type}-${source.id}-${index}`}
            href={source.url}
            className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-2 py-0.5 text-xs text-primary hover:bg-muted hover:underline transition-colors"
          >
            <SourceIcon type={source.type} />
            <span className="max-w-[200px] truncate">{source.label}</span>
            <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
          </Link>
        ))}
      </div>
    </div>
  );
}

function SourceIcon({ type }: { type: CopilotSource['type'] }) {
  switch (type) {
    case 'maintenance_record':
      return <span className="text-[10px]">🔧</span>;
    case 'ticket':
      return <span className="text-[10px]">🎫</span>;
    case 'device':
      return <span className="text-[10px]">🏥</span>;
    default:
      return <span className="text-[10px]">📄</span>;
  }
}
