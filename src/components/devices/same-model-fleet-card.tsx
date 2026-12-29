import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DeviceStatusBadge } from '@/components/devices/device-badges';
import { Layers, MapPin, QrCode, ChevronRight } from 'lucide-react';

interface SameModelFleetCardProps {
  currentDeviceId: string;
  modelLabel: string;
  siblings: any[];
}

export function SameModelFleetCard({
  currentDeviceId,
  modelLabel,
  siblings,
}: SameModelFleetCardProps) {
  if (!siblings || siblings.length <= 1) return null;

  const operationalCount = siblings.filter((s) => s.currentStatusCode === 'operational').length;
  const attentionCount = siblings.length - operationalCount;
  const batchQrHref = `/devices/qr-batch?ids=${siblings.map((s) => s.id).join(',')}`;

  return (
    <Card className="md:col-span-2">
      <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="space-y-0.5">
          <CardTitle className="text-base flex items-center gap-2">
            <Layers className="w-4 h-4 text-primary" />
            <span>Same Model Fleet</span>
            <Badge variant="secondary" className="text-xs font-medium">
              {siblings.length} units
            </Badge>
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {modelLabel} · {operationalCount} Operational
            {attentionCount > 0 ? ` · ${attentionCount} Need Attention` : ''}
          </p>
        </div>
        <Button asChild variant="outline" size="sm" className="gap-1.5 self-start sm:self-auto">
          <Link href={batchQrHref}>
            <QrCode className="w-3.5 h-3.5" />
            Print All QR Labels
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="pt-0">
        <div className="divide-y rounded-lg border overflow-hidden">
          {siblings.map((unit) => {
            const isCurrent = unit.id === currentDeviceId;
            const locLabel = unit.location?.name || unit.exactLocationDescription || unit.department?.name || '—';
            return (
              <Link
                key={unit.id}
                href={`/devices/${unit.id}`}
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 text-xs transition-colors ${
                  isCurrent ? 'bg-primary/5 font-medium' : 'hover:bg-muted/50'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-mono font-semibold text-primary">
                    {unit.assetNumber || unit.internalCode}
                  </span>
                  {isCurrent && (
                    <Badge variant="outline" className="text-[10px] py-0 px-1.5 border-primary/40 text-primary">
                      Current
                    </Badge>
                  )}
                  <span className="text-muted-foreground flex items-center gap-1 truncate">
                    <MapPin className="w-3 h-3 shrink-0" />
                    {unit.department?.name ? `${unit.department.name} · ` : ''}{locLabel}
                  </span>
                  {unit.serialNumber && (
                    <span className="font-mono text-muted-foreground/80">
                      S/N: {unit.serialNumber}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <DeviceStatusBadge status={unit.currentStatusCode} />
                  {!isCurrent && <ChevronRight className="w-3.5 h-3.5 text-muted-foreground rtl:rotate-180" />}
                </div>
              </Link>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
