'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DeviceStatusBadge, CriticalityBadge } from '@/components/devices/device-badges';
import {
  Monitor,
  MapPin,
  ChevronRight,
  Plus,
  QrCode,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const ATTENTION_STATUSES = [
  'out_of_service',
  'under_repair',
  'under_maintenance',
  'waiting_for_parts',
  'awaiting_release',
];

function getModelLabel(device: any): string {
  return device?.deviceModel?.modelName || device?.modelNameFree || '';
}

function getLocationLabel(device: any): string {
  return device?.location?.name || device?.exactLocationDescription || 'Main Dept Area';
}

interface DeviceTypeGroupDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categoryKey: string;
  categoryName: string;
  departmentName: string;
  devices: any[];
  canAddDevice: boolean;
  addDeviceHref: string;
}

export function DeviceTypeGroupDrawer({
  open,
  onOpenChange,
  categoryKey,
  categoryName,
  departmentName,
  devices,
  canAddDevice,
  addDeviceHref,
}: DeviceTypeGroupDrawerProps) {
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'operational' | 'issues'>('all');

  useEffect(() => {
    setBrandFilter('all');
    setStatusFilter('all');
  }, [categoryKey, open]);

  const brandOptions = useMemo(() => {
    const map = new Map<string, { key: string; name: string; count: number }>();
    for (const d of devices) {
      const name = d.manufacturer?.name || 'Unknown Brand';
      const key = d.manufacturer?.id || `name:${name.toLowerCase()}`;
      if (!map.has(key)) map.set(key, { key, name, count: 0 });
      map.get(key)!.count++;
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [devices]);

  const operationalCount = useMemo(
    () => devices.filter((d) => d.currentStatusCode === 'operational').length,
    [devices],
  );
  const issueCount = useMemo(
    () => devices.filter((d) => ATTENTION_STATUSES.includes(d.currentStatusCode)).length,
    [devices],
  );

  const visibleDevices = useMemo(() => {
    return devices.filter((d) => {
      if (brandFilter !== 'all') {
        const name = d.manufacturer?.name || 'Unknown Brand';
        const key = d.manufacturer?.id || `name:${name.toLowerCase()}`;
        if (key !== brandFilter) return false;
      }
      if (statusFilter === 'operational' && d.currentStatusCode !== 'operational') return false;
      if (statusFilter === 'issues' && !ATTENTION_STATUSES.includes(d.currentStatusCode)) return false;
      return true;
    });
  }, [devices, brandFilter, statusFilter]);

  const batchQrHref = `/devices/qr-batch?ids=${devices.map((d) => d.id).join(',')}`;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-lg p-0 flex flex-col gap-0 overflow-hidden"
      >
        {/* Header */}
        <SheetHeader className="px-5 pt-5 pb-4 border-b text-start space-y-3 shrink-0">
          <div className="flex items-start gap-3 pe-6">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary shrink-0">
              <Monitor className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <SheetTitle className="text-base sm:text-lg leading-tight truncate">
                {categoryName}
              </SheetTitle>
              <SheetDescription className="text-xs">
                {departmentName} · {devices.length} {devices.length === 1 ? 'unit' : 'units'}
                {brandOptions.length > 1 ? ` across ${brandOptions.length} brands` : ''}
              </SheetDescription>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="secondary" className="text-[11px] font-medium">
                {devices.length} Total
              </Badge>
              <Badge
                variant="outline"
                className="text-[11px] border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
              >
                {operationalCount} OK
              </Badge>
              {issueCount > 0 && (
                <Badge
                  variant="outline"
                  className="text-[11px] border-amber-500/50 text-amber-600 dark:text-amber-400"
                >
                  {issueCount} Down
                </Badge>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {devices.length > 0 && (
                <Button asChild variant="outline" size="sm" className="h-8 gap-1 text-xs">
                  <Link href={batchQrHref}>
                    <QrCode className="w-3.5 h-3.5" />
                    Print QR
                  </Link>
                </Button>
              )}
              {canAddDevice && (
                <Button asChild size="sm" className="h-8 gap-1 text-xs">
                  <Link href={addDeviceHref}>
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </Link>
                </Button>
              )}
            </div>
          </div>
        </SheetHeader>

        {/* Smart Filters (only shown when useful) */}
        {(brandOptions.length > 1 || issueCount > 0) && (
          <div className="px-5 py-3 border-b bg-muted/25 space-y-2 shrink-0">
            {brandOptions.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <button
                  type="button"
                  onClick={() => setBrandFilter('all')}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors',
                    brandFilter === 'all'
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-background border text-muted-foreground hover:text-foreground',
                  )}
                >
                  All Brands ({devices.length})
                </button>
                {brandOptions.map((brand) => (
                  <button
                    key={brand.key}
                    type="button"
                    onClick={() => setBrandFilter(brand.key)}
                    className={cn(
                      'px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors',
                      brandFilter === brand.key
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-background border text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {brand.name} ({brand.count})
                  </button>
                ))}
              </div>
            )}

            {issueCount > 0 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors',
                    statusFilter === 'all' ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground',
                  )}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('operational')}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors',
                    statusFilter === 'operational'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-muted text-muted-foreground',
                  )}
                >
                  Operational ({operationalCount})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('issues')}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors',
                    statusFilter === 'issues' ? 'bg-red-600 text-white' : 'bg-muted text-muted-foreground',
                  )}
                >
                  Down / Repair ({issueCount})
                </button>
              </div>
            )}
          </div>
        )}

        {/* Scrollable Individual Device Units List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {visibleDevices.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              No units match this filter.
            </div>
          ) : (
            visibleDevices.map((device) => {
              const modelLabel = getModelLabel(device);
              const locationLabel = getLocationLabel(device);
              return (
                <Link
                  key={device.id}
                  href={`/devices/${device.id}`}
                  onClick={() => onOpenChange(false)}
                  className="group block rounded-xl border bg-card p-3.5 hover:border-primary/40 hover:shadow-sm transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-primary group-hover:underline">
                      {device.assetNumber || device.internalCode}
                    </span>
                    <DeviceStatusBadge status={device.currentStatusCode} />
                  </div>

                  <div className="mt-1.5 space-y-0.5">
                    <p className="text-sm font-semibold text-foreground leading-snug">
                      {device.manufacturer?.name || 'Unknown Brand'}
                      {modelLabel ? ` • ${modelLabel}` : ''}
                    </p>
                    {device.serialNumber && (
                      <p className="text-[11px] font-mono text-muted-foreground">
                        S/N: {device.serialNumber}
                      </p>
                    )}
                  </div>

                  <div className="mt-2.5 pt-2 border-t flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1 min-w-0 truncate">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{locationLabel}</span>
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {device.criticalityLevel && (
                        <CriticalityBadge level={device.criticalityLevel} />
                      )}
                      <ChevronRight className="w-4 h-4 text-muted-foreground/60 group-hover:text-primary group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 rtl:rotate-180 transition-all" />
                    </div>
                  </div>
                </Link>
              );
            })
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
