'use client';

import { useState, useMemo } from 'react';
import Link from 'next/link';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DeviceStatusBadge, CriticalityBadge } from '@/components/devices/device-badges';
import { TicketStatusBadge, TicketPriorityBadge } from '@/components/tickets/ticket-badges';
import { LocationManager } from './location-manager';
import { DeviceTypeGroupDrawer } from './device-type-group-drawer';
import {
  Monitor,
  Ticket,
  MapPin,
  Search,
  Plus,
  QrCode,
  Edit,
  ArrowLeft,
  ChevronRight,
  User,
  Clock,
  BedDouble,
  Layers,
  LayoutGrid,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getDepartmentVisuals } from './department-visuals';

interface DepartmentDetailViewProps {
  department: {
    id: string;
    name: string;
    code: string;
    departmentType?: string | null;
    status?: string | null;
    hospitalId?: string;
    hospitalName?: string | null;
    managerName?: string | null;
    organizationId?: string;
  };
  devices: any[];
  tickets: any[];
  locations: any[];
  stats: {
    totalDevices: number;
    operationalDevices: number;
    outOfServiceDevices: number;
    activeTicketsCount: number;
    operationalRate: number;
  };
  isAdmin: boolean;
  canAddDevice?: boolean;
  canManageLocations?: boolean;
}

const ATTENTION_STATUSES = [
  'out_of_service',
  'under_repair',
  'under_maintenance',
  'waiting_for_parts',
  'awaiting_release',
];

function getDeviceModelLabel(device: any): string {
  return device?.deviceModel?.modelName || device?.modelNameFree || '';
}

function getDeviceLocationLabel(device: any): string {
  return device?.location?.name || device?.exactLocationDescription || 'Main Dept Area';
}

export function DepartmentDetailView({
  department,
  devices,
  tickets,
  locations,
  stats,
  isAdmin,
  canAddDevice = false,
  canManageLocations = false,
}: DepartmentDetailViewProps) {
  const visual = getDepartmentVisuals(department.name, department.code, department.departmentType);
  const DeptIcon = visual.icon;

  const [activeTab, setActiveTab] = useState<'devices' | 'tickets' | 'locations'>('devices');
  const [deviceViewMode, setDeviceViewMode] = useState<'all' | 'bed' | 'type' | 'model'>('type');
  const [deviceSearch, setDeviceSearch] = useState('');
  const [deviceStatusFilter, setDeviceStatusFilter] = useState<string>('all');
  const [deviceCategoryFilter, setDeviceCategoryFilter] = useState<string>('');
  const [locationFilterId, setLocationFilterId] = useState<string>('');
  const [ticketSearch, setTicketSearch] = useState('');
  const [openTypeKey, setOpenTypeKey] = useState<string | null>(null);

  const categoryOptions = useMemo(() => {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const d of devices) {
      const catId = d.deviceCategory?.id;
      const catName = d.deviceCategory?.name;
      if (!catId || !catName) continue;
      if (!counts.has(catId)) counts.set(catId, { id: catId, name: catName, count: 0 });
      counts.get(catId)!.count++;
    }
    return Array.from(counts.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [devices]);

  const filteredDevices = useMemo(() => {
    return devices.filter((device) => {
      if (deviceStatusFilter === 'operational' && device.currentStatusCode !== 'operational') {
        return false;
      }
      if (deviceStatusFilter === 'issues' && !ATTENTION_STATUSES.includes(device.currentStatusCode)) {
        return false;
      }
      if (deviceCategoryFilter && device.deviceCategory?.id !== deviceCategoryFilter) {
        return false;
      }
      if (locationFilterId === '__unassigned__' && device.locationId) {
        return false;
      }
      if (locationFilterId && locationFilterId !== '__unassigned__' && device.locationId !== locationFilterId) {
        return false;
      }

      if (deviceSearch.trim()) {
        const q = deviceSearch.toLowerCase().trim();
        const modelLabel = getDeviceModelLabel(device).toLowerCase();
        const locLabel = getDeviceLocationLabel(device).toLowerCase();
        return (
          device.name?.toLowerCase().includes(q) ||
          device.assetNumber?.toLowerCase().includes(q) ||
          device.internalCode?.toLowerCase().includes(q) ||
          device.serialNumber?.toLowerCase().includes(q) ||
          device.deviceCategory?.name?.toLowerCase().includes(q) ||
          device.manufacturer?.name?.toLowerCase().includes(q) ||
          modelLabel.includes(q) ||
          locLabel.includes(q)
        );
      }

      return true;
    });
  }, [devices, deviceSearch, deviceStatusFilter, deviceCategoryFilter, locationFilterId]);

  const devicesByType = useMemo(() => {
    const map = new Map<string, { name: string; items: any[] }>();
    for (const d of filteredDevices) {
      const catId = d.deviceCategory?.id || 'uncategorized';
      const catName = d.deviceCategory?.name || 'Uncategorized';
      if (!map.has(catId)) {
        map.set(catId, { name: catName, items: [] });
      }
      map.get(catId)!.items.push(d);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].items.length - a[1].items.length || a[1].name.localeCompare(b[1].name));
  }, [filteredDevices]);

  const devicesByLocation = useMemo(() => {
    const map = new Map<string, { label: string; isStructured: boolean; items: any[] }>();
    for (const d of filteredDevices) {
      const label = getDeviceLocationLabel(d);
      const key = d.locationId || `text:${label}`;
      if (!map.has(key)) {
        map.set(key, { label, isStructured: Boolean(d.locationId), items: [] });
      }
      map.get(key)!.items.push(d);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].label.localeCompare(b[1].label));
  }, [filteredDevices]);

  const devicesByModel = useMemo(() => {
    const map = new Map<string, { name: string; manufacturer: string; model: string; items: any[] }>();
    for (const d of filteredDevices) {
      const mfr = d.manufacturer?.name || 'Unknown Mfg';
      const model = getDeviceModelLabel(d);
      const key = d.deviceModelId || `${d.name}::${mfr}::${model}`;
      if (!map.has(key)) {
        map.set(key, { name: d.name, manufacturer: mfr, model, items: [] });
      }
      map.get(key)!.items.push(d);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].items.length - a[1].items.length || a[1].name.localeCompare(b[1].name));
  }, [filteredDevices]);

  const filteredTickets = useMemo(() => {
    return tickets.filter((ticket) => {
      if (!ticketSearch.trim()) return true;
      const q = ticketSearch.toLowerCase().trim();
      const matchesNum = ticket.ticketNumber?.toLowerCase().includes(q) || false;
      const matchesTitle = ticket.title?.toLowerCase().includes(q) || false;
      const matchesDevice = ticket.device?.name?.toLowerCase().includes(q) || false;
      const matchesAsset = ticket.device?.assetNumber?.toLowerCase().includes(q) || false;
      return matchesNum || matchesTitle || matchesDevice || matchesAsset;
    });
  }, [tickets, ticketSearch]);

  const activeLocationFilterLabel =
    locationFilterId === '__unassigned__'
      ? 'Unassigned / Floor Pool'
      : locations.find((l) => l.id === locationFilterId)?.name || '';

  const addDeviceHref = `/devices/new?${new URLSearchParams({
    ...(department.hospitalId ? { hospitalId: department.hospitalId } : {}),
    departmentId: department.id,
  }).toString()}`;

  const handleSelectLocationFromTab = (locId: string) => {
    setLocationFilterId(locId);
    setDeviceStatusFilter('all');
    setActiveTab('devices');
  };

  const renderDeviceCard = (device: any) => {
    const modelLabel = getDeviceModelLabel(device);
    const locationLabel = getDeviceLocationLabel(device);
    return (
      <Link
        key={device.id}
        href={`/devices/${device.id}`}
        className="group block focus:outline-none"
      >
        <Card className="h-full border transition-all duration-200 hover:shadow-md hover:border-primary/40 group-active:scale-[0.99] cursor-pointer">
          <CardContent className="p-4 space-y-3">
            {/* Top row: Asset Tag + Status Badge */}
            <div className="flex items-start justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-primary group-hover:underline">
                {device.assetNumber || device.internalCode}
              </span>
              <DeviceStatusBadge status={device.currentStatusCode} />
            </div>

            {/* Device Name, Manufacturer, Model & Serial */}
            <div className="space-y-0.5">
              <h4 className="font-semibold text-sm leading-snug group-hover:text-primary transition-colors line-clamp-1">
                {device.name}
              </h4>
              <p className="text-xs text-muted-foreground line-clamp-1">
                {device.manufacturer?.name || 'Unknown Mfg'}
                {modelLabel ? ` • ${modelLabel}` : ''}
              </p>
              {device.serialNumber && (
                <p className="text-[11px] font-mono text-muted-foreground/80 truncate">
                  S/N: {device.serialNumber}
                </p>
              )}
            </div>

            {/* Bottom row: Bed/Location + Criticality */}
            <div className="flex items-center justify-between text-xs pt-2 border-t text-muted-foreground gap-2">
              <span className="truncate flex items-center gap-1 min-w-0">
                <MapPin className="w-3 h-3 shrink-0" />
                <span className="truncate">{locationLabel}</span>
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {device.criticalityLevel && (
                  <CriticalityBadge level={device.criticalityLevel} />
                )}
                <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/60 group-hover:text-primary group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 rtl:rotate-180 transition-all" />
              </div>
            </div>
          </CardContent>
        </Card>
      </Link>
    );
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Breadcrumb & Navigation */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link
          href="/departments"
          className="inline-flex items-center gap-1 hover:text-foreground transition-colors min-h-[36px] py-1"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          <span>All Departments</span>
        </Link>
        <span>/</span>
        <span className="text-foreground font-medium truncate">{department.name}</span>
      </div>

      {/* Department Summary Header Card */}
      <Card className="border shadow-sm overflow-hidden">
        <CardContent className="p-5 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className={cn("p-3 rounded-2xl shrink-0 mt-0.5", visual.detailWrapperClass)}>
                <DeptIcon className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight">{department.name}</h1>
                  <Badge variant="outline" className="font-mono text-xs">
                    {department.code}
                  </Badge>
                  <Badge variant="outline" className={cn("text-xs font-medium", visual.badgeClass)}>
                    {department.departmentType || visual.badgeLabel}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-y-1 gap-x-3 text-xs sm:text-sm text-muted-foreground">
                  {department.hospitalName && (
                    <span className="flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5" />
                      {department.hospitalName}
                    </span>
                  )}
                  {department.managerName && (
                    <span className="flex items-center gap-1">
                      <User className="w-3.5 h-3.5" />
                      Manager: {department.managerName}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2 self-stretch sm:self-auto">
              <Button asChild size="sm" variant="outline" className="min-h-[40px] flex-1 sm:flex-none">
                <Link href="/scan">
                  <QrCode className="w-4 h-4 mr-1.5" />
                  Scan QR
                </Link>
              </Button>
              {canAddDevice && (
                <Button asChild size="sm" variant="outline" className="min-h-[40px] flex-1 sm:flex-none">
                  <Link href={addDeviceHref}>
                    <Plus className="w-4 h-4 mr-1.5" />
                    Add Device
                  </Link>
                </Button>
              )}
              <Button asChild size="sm" className="min-h-[40px] flex-1 sm:flex-none">
                <Link href="/tickets/create">
                  <Plus className="w-4 h-4 mr-1.5" />
                  Report Issue
                </Link>
              </Button>
              {isAdmin && (
                <Button asChild size="sm" variant="ghost" className="min-h-[40px]">
                  <Link href={`/admin/departments/${department.id}/edit`}>
                    <Edit className="w-4 h-4" />
                  </Link>
                </Button>
              )}
            </div>
          </div>

          {/* Operational Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t">
            <button
              type="button"
              onClick={() => { setDeviceStatusFilter('all'); setLocationFilterId(''); setActiveTab('devices'); }}
              className="text-start p-3 bg-muted/40 rounded-xl border hover:border-primary/40 transition-colors"
            >
              <div className="text-xs text-muted-foreground">Total Equipment</div>
              <div className="text-2xl font-bold mt-1 text-primary">{stats.totalDevices}</div>
            </button>
            <button
              type="button"
              onClick={() => { setDeviceStatusFilter('operational'); setLocationFilterId(''); setActiveTab('devices'); }}
              className="text-start p-3 bg-emerald-50/50 dark:bg-emerald-950/20 rounded-xl border border-emerald-100 dark:border-emerald-900/30 hover:border-emerald-400/60 transition-colors"
            >
              <div className="text-xs text-emerald-700 dark:text-emerald-400">Operational</div>
              <div className="text-2xl font-bold mt-1 text-emerald-600 dark:text-emerald-400">
                {stats.operationalDevices}
              </div>
            </button>
            <button
              type="button"
              onClick={() => { setDeviceStatusFilter('issues'); setLocationFilterId(''); setActiveTab('devices'); }}
              className={`text-start p-3 rounded-xl border transition-colors ${
                stats.outOfServiceDevices > 0
                  ? 'bg-red-50/50 dark:bg-red-950/20 border-red-100 dark:border-red-900/30 hover:border-red-400/60'
                  : 'bg-muted/40'
              }`}
            >
              <div className={`text-xs ${stats.outOfServiceDevices > 0 ? 'text-red-700 dark:text-red-400' : 'text-muted-foreground'}`}>
                Down / Repair
              </div>
              <div className={`text-2xl font-bold mt-1 ${stats.outOfServiceDevices > 0 ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`}>
                {stats.outOfServiceDevices}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tickets')}
              className={`text-start p-3 rounded-xl border transition-colors ${
                stats.activeTicketsCount > 0
                  ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-100 dark:border-amber-900/30 hover:border-amber-400/60'
                  : 'bg-muted/40'
              }`}
            >
              <div className={`text-xs ${stats.activeTicketsCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}>
                Active Tickets
              </div>
              <div className={`text-2xl font-bold mt-1 ${stats.activeTicketsCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'}`}>
                {stats.activeTicketsCount}
              </div>
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Segmented Tabs: Devices | Tickets | Rooms / Beds */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as any)} className="space-y-4">
        <TabsList className="grid w-full grid-cols-3 max-w-md h-11 p-1 bg-muted/70">
          <TabsTrigger value="devices" className="text-xs sm:text-sm gap-1.5">
            <Monitor className="w-4 h-4" />
            <span>Devices</span>
            <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-primary/10 text-primary font-medium">
              {devices.length}
            </span>
          </TabsTrigger>
          <TabsTrigger value="tickets" className="text-xs sm:text-sm gap-1.5">
            <Ticket className="w-4 h-4" />
            <span>Tickets</span>
            {tickets.length > 0 && (
              <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-amber-100 dark:bg-amber-900 text-amber-700 dark:text-amber-300 font-medium">
                {tickets.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="locations" className="text-xs sm:text-sm gap-1.5">
            <BedDouble className="w-4 h-4" />
            <span>Rooms / Beds</span>
            <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-muted font-medium">
              {locations.length}
            </span>
          </TabsTrigger>
        </TabsList>

        {/* ── Tab 1: Devices ── */}
        <TabsContent value="devices" className="space-y-4 focus:outline-none">
          {/* Controls: Search, Category, Status filters, View Switcher */}
          <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
            <div className="flex flex-col sm:flex-row gap-2 flex-1 max-w-xl">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search by name, brand, model, asset #, S/N, bed..."
                  value={deviceSearch}
                  onChange={(e) => setDeviceSearch(e.target.value)}
                  className="pl-9 bg-card"
                />
              </div>
              {categoryOptions.length > 0 && (
                <select
                  aria-label="Filter by device type"
                  value={deviceCategoryFilter}
                  onChange={(e) => setDeviceCategoryFilter(e.target.value)}
                  className="h-10 rounded-md border border-input bg-card px-3 text-xs sm:text-sm sm:max-w-[200px]"
                >
                  <option value="">All Types</option>
                  {categoryOptions.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name} ({cat.count})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 justify-between lg:justify-end">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
                <button
                  type="button"
                  onClick={() => setDeviceStatusFilter('all')}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors min-h-[34px] ${
                    deviceStatusFilter === 'all'
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'bg-muted text-muted-foreground hover:bg-muted/80'
                  }`}
                >
                  All ({devices.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceStatusFilter('operational')}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors min-h-[34px] ${
                    deviceStatusFilter === 'operational'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'bg-muted text-muted-foreground hover:bg-muted/80'
                  }`}
                >
                  Operational ({stats.operationalDevices})
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceStatusFilter('issues')}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors min-h-[34px] ${
                    deviceStatusFilter === 'issues'
                      ? 'bg-red-600 text-white shadow-sm'
                      : 'bg-muted text-muted-foreground hover:bg-muted/80'
                  }`}
                >
                  Down / Repair ({stats.outOfServiceDevices})
                </button>
              </div>

              {/* Simple 4-way View Switcher (By Type grouped cards is default) */}
              <div className="inline-flex items-center p-1 rounded-lg bg-muted/70 border text-xs shrink-0 overflow-x-auto max-w-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                <button
                  type="button"
                  onClick={() => setDeviceViewMode('type')}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors',
                    deviceViewMode === 'type' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>By Type</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceViewMode('all')}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors',
                    deviceViewMode === 'all' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>All</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceViewMode('bed')}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors',
                    deviceViewMode === 'bed' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <BedDouble className="w-3.5 h-3.5" />
                  <span>By Bed</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceViewMode('model')}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors',
                    deviceViewMode === 'model' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>By Model</span>
                </button>
              </div>
            </div>
          </div>

          {locationFilterId && (
            <div className="flex items-center gap-2 text-xs">
              <Badge variant="secondary" className="gap-1.5 py-1 px-2.5 font-medium">
                <MapPin className="w-3 h-3" />
                {activeLocationFilterLabel}
                <button
                  type="button"
                  onClick={() => setLocationFilterId('')}
                  className="hover:text-destructive"
                  aria-label="Clear location filter"
                >
                  <X className="w-3 h-3" />
                </button>
              </Badge>
            </div>
          )}

          {/* Devices Display */}
          {filteredDevices.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="py-12 text-center space-y-3">
                <Monitor className="w-10 h-10 mx-auto text-muted-foreground/50" />
                <p className="text-base font-medium">No equipment found</p>
                <p className="text-sm text-muted-foreground">
                  No devices match your search or filter in this department.
                </p>
              </CardContent>
            </Card>
          ) : deviceViewMode === 'all' ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredDevices.map(renderDeviceCard)}
            </div>
          ) : deviceViewMode === 'bed' ? (
            <div className="space-y-4">
              {devicesByLocation.map(([key, group]) => {
                const issues = group.items.filter((d) => ATTENTION_STATUSES.includes(d.currentStatusCode)).length;
                return (
                  <Card key={key} className="overflow-hidden">
                    <div className="px-4 py-2.5 bg-muted/40 border-b flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 font-semibold">
                        <BedDouble className="w-4 h-4 text-primary" />
                        <span>{group.label}</span>
                        {!group.isStructured && (
                          <Badge variant="outline" className="text-[10px] font-normal">text label</Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <span>{group.items.length} {group.items.length === 1 ? 'device' : 'devices'}</span>
                        {issues > 0 && (
                          <span className="text-amber-600 dark:text-amber-400 font-medium">{issues} attention</span>
                        )}
                      </div>
                    </div>
                    <CardContent className="p-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {group.items.map(renderDeviceCard)}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : deviceViewMode === 'type' ? (
            deviceSearch.trim() || deviceStatusFilter === 'issues' ? (
              // Auto-show matching individual units when searching or viewing broken devices
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredDevices.map(renderDeviceCard)}
              </div>
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {devicesByType.map(([key, group]) => {
                  // Single-unit categories stay as a direct 1-click device card
                  if (group.items.length === 1) {
                    return renderDeviceCard(group.items[0]);
                  }

                  const opCount = group.items.filter((d) => d.currentStatusCode === 'operational').length;
                  const issueCount = group.items.filter((d) => ATTENTION_STATUSES.includes(d.currentStatusCode)).length;
                  const brandNames = Array.from(
                    new Set(group.items.map((d) => d.manufacturer?.name).filter(Boolean) as string[]),
                  );
                  const modelNames = Array.from(
                    new Set(group.items.map((d) => getDeviceModelLabel(d)).filter(Boolean)),
                  );
                  const locationNames = Array.from(
                    new Set(group.items.map((d) => getDeviceLocationLabel(d)).filter(Boolean)),
                  );

                  const brandSummary =
                    brandNames.length > 1
                      ? `${brandNames.slice(0, 2).join(', ')}${brandNames.length > 2 ? ` +${brandNames.length - 2} more` : ''}`
                      : brandNames.length === 1 && modelNames.length === 1
                        ? `${brandNames[0]} • ${modelNames[0]}`
                        : brandNames.length === 1
                          ? `${brandNames[0]}${modelNames.length > 1 ? ` · ${modelNames.length} models` : ''}`
                          : 'Mixed units';

                  const locationSummary =
                    locationNames.length === 1
                      ? locationNames[0]
                      : `${locationNames.length} rooms / beds`;

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setOpenTypeKey(key)}
                      className="group relative w-full h-full text-start focus:outline-none pb-1.5"
                    >
                      {/* Subtle stacked card edge showing multiple units inside */}
                      <div
                        aria-hidden="true"
                        className="absolute inset-x-2.5 bottom-0 top-2.5 rounded-xl border bg-muted/40 transition-transform duration-200 group-hover:translate-y-0.5"
                      />
                      <Card className="relative h-full border transition-all duration-200 group-hover:shadow-md group-hover:border-primary/45 group-active:scale-[0.99] cursor-pointer">
                        <CardContent className="p-4 space-y-3">
                          {/* Top row: Total Units + Brand count + Status summary */}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="secondary" className="font-mono text-xs font-semibold text-primary">
                                {group.items.length} units
                              </Badge>
                              {brandNames.length > 1 && (
                                <Badge variant="outline" className="text-[11px] font-normal">
                                  {brandNames.length} brands
                                </Badge>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-medium">
                              {issueCount > 0 ? (
                                <Badge
                                  variant="outline"
                                  className="border-amber-500/50 text-amber-600 dark:text-amber-400 text-[11px]"
                                >
                                  {issueCount} Down
                                </Badge>
                              ) : (
                                <Badge
                                  variant="outline"
                                  className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400 text-[11px]"
                                >
                                  {opCount} OK
                                </Badge>
                              )}
                            </div>
                          </div>

                          {/* Category Name & Brand/Model Summary */}
                          <div className="space-y-0.5">
                            <h4 className="font-semibold text-sm leading-snug group-hover:text-primary transition-colors line-clamp-1">
                              {group.name}
                            </h4>
                            <p className="text-xs text-muted-foreground line-clamp-1">
                              {brandSummary}
                            </p>
                            {issueCount > 0 && (
                              <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                                {opCount} Operational · {issueCount} need attention
                              </p>
                            )}
                          </div>

                          {/* Bottom row: Location summary + View all hint */}
                          <div className="flex items-center justify-between text-xs pt-2 border-t text-muted-foreground gap-2">
                            <span className="truncate flex items-center gap-1 min-w-0">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="truncate">{locationSummary}</span>
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-primary font-medium shrink-0">
                              View {group.items.length}
                              <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 rtl:rotate-180 transition-transform" />
                            </span>
                          </div>
                        </CardContent>
                      </Card>
                    </button>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-4">
              {devicesByModel.map(([key, group]) => {
                const opCount = group.items.filter((d) => d.currentStatusCode === 'operational').length;
                const issueCount = group.items.filter((d) => ATTENTION_STATUSES.includes(d.currentStatusCode)).length;
                return (
                  <Card key={key} className="overflow-hidden">
                    <div className="px-4 py-2.5 bg-muted/40 border-b flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold text-sm">{group.name}</span>
                        <span className="text-muted-foreground ms-2">
                          {group.manufacturer}{group.model ? ` • ${group.model}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge variant="secondary" className="text-[11px]">
                          {group.items.length} {group.items.length === 1 ? 'unit' : 'units'}
                        </Badge>
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">{opCount} OK</span>
                        {issueCount > 0 && (
                          <span className="text-amber-600 dark:text-amber-400 font-medium">{issueCount} Down</span>
                        )}
                      </div>
                    </div>
                    <div className="divide-y">
                      {group.items.map((device) => (
                        <Link
                          key={device.id}
                          href={`/devices/${device.id}`}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 hover:bg-muted/40 transition-colors"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono font-semibold text-primary">
                                {device.assetNumber || device.internalCode}
                              </span>
                              <span className="text-muted-foreground flex items-center gap-1">
                                <MapPin className="w-3 h-3" />
                                {getDeviceLocationLabel(device)}
                              </span>
                              {device.serialNumber && (
                                <span className="font-mono text-muted-foreground/80">
                                  S/N: {device.serialNumber}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <DeviceStatusBadge status={device.currentStatusCode} />
                            <ChevronRight className="w-4 h-4 text-muted-foreground rtl:rotate-180" />
                          </div>
                        </Link>
                      ))}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ── Tab 2: Active Tickets ── */}
        <TabsContent value="tickets" className="space-y-4 focus:outline-none">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search tickets by number, title, device, asset #..."
              value={ticketSearch}
              onChange={(e) => setTicketSearch(e.target.value)}
              className="pl-9 bg-card"
            />
          </div>

          {filteredTickets.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="py-12 text-center space-y-3">
                <Ticket className="w-10 h-10 mx-auto text-muted-foreground/50" />
                <p className="text-base font-medium">No active tickets</p>
                <p className="text-sm text-muted-foreground">
                  All equipment in this department is free of open service tickets.
                </p>
                <Button asChild size="sm" className="mt-2">
                  <Link href="/tickets/create">Report an Issue</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {filteredTickets.map((ticket) => (
                <Link
                  key={ticket.id}
                  href={`/tickets/${ticket.id}`}
                  className="block group focus:outline-none"
                >
                  <Card className="border hover:shadow-sm hover:border-primary/40 transition-all p-4 group-active:scale-[0.99]">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-semibold text-primary">
                            {ticket.ticketNumber}
                          </span>
                          <TicketPriorityBadge priority={ticket.priorityCode} />
                          <TicketStatusBadge status={ticket.statusCode} />
                        </div>
                        <h4 className="font-medium text-sm text-foreground group-hover:text-primary transition-colors">
                          {ticket.title}
                        </h4>
                        {ticket.device && (
                          <p className="text-xs text-muted-foreground flex items-center gap-1">
                            <Monitor className="w-3 h-3" />
                            {ticket.device.name} ({ticket.device.assetNumber})
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-xs text-muted-foreground self-start sm:self-auto shrink-0">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{new Date(ticket.reportedAt).toLocaleDateString()}</span>
                        <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors ms-1 rtl:rotate-180" />
                      </div>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </TabsContent>

        {/* ── Tab 3: Locations / Rooms / Beds ── */}
        <TabsContent value="locations" className="space-y-4 focus:outline-none">
          <LocationManager
            organizationId={department.organizationId || ''}
            hospitalId={department.hospitalId || ''}
            departmentId={department.id}
            departmentName={department.name}
            departmentCode={department.code}
            locations={locations}
            devices={devices}
            canManage={canManageLocations && Boolean(department.organizationId && department.hospitalId)}
            onSelectLocationFilter={handleSelectLocationFromTab}
          />
        </TabsContent>
      </Tabs>

      {/* Slide-over Drawer for Stacked Category Cards */}
      {(() => {
        const selectedGroup = openTypeKey ? devicesByType.find(([k]) => k === openTypeKey) : null;
        return (
          <DeviceTypeGroupDrawer
            open={Boolean(selectedGroup)}
            onOpenChange={(next) => { if (!next) setOpenTypeKey(null); }}
            categoryKey={selectedGroup?.[0] || ''}
            categoryName={selectedGroup?.[1].name || ''}
            departmentName={department.name}
            devices={selectedGroup?.[1].items || []}
            canAddDevice={canAddDevice}
            addDeviceHref={addDeviceHref}
          />
        );
      })()}
    </div>
  );
}
